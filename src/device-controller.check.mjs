import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDeviceController } from './device-controller.mjs';
import { createGate } from './policy.mjs';
import { createTurn } from './turn.mjs';
import { actionFromCall, parseFunction } from './frames.mjs';
import { untruthfulClaim } from './truthful.mjs';

const scenario = JSON.parse(fs.readFileSync(new URL('../config/scenario.json', import.meta.url)));
const single = JSON.parse(fs.readFileSync(new URL('../config/fixtures/devices.validation-single.json', import.meta.url)));
const multi = JSON.parse(fs.readFileSync(new URL('../config/fixtures/devices.validation-multi.json', import.meta.url)));
const cases = [];

function setup(fixture = multi, options = {}) {
  const config = structuredClone(scenario);
  const devices = structuredClone(fixture.devices);
  let rows = structuredClone(devices);
  let clock = 1000;
  let liveOk = true;
  const controls = [];
  const scenes = [];
  const gate = createGate({ scenario: config, devices });
  const iot = { control: async (homeId, cmdList) => {
    controls.push({ homeId, cmdList });
    return { ok: !options.iotTransportFailure, httpStatus: options.iotTransportFailure ? 503 : 200, ms: 1, request: { body: { homeId, cmdList } }, response: options.iotFailure
      ? { success: false, code: 500, msg: '模拟平台拒绝' } : { success: true, code: 200, msg: 'OK' } };
  }, createScene: async (homeId, conditionList, actionList) => {
    scenes.push({ homeId, conditionList, actionList });
    return { ok: true, httpStatus: 200, ms: 1, request: { body: { homeId, conditionList, actionList } }, response: { success: true, code: 200, msg: 'OK' } };
  } };
  const liveDevices = async () => ({ ok: liveOk, homeId: config.iot.homeId, rows, error: liveOk ? null : '设备列表鉴权失败' });
  const turn = createTurn({ scenario: config, devices, gate, iot, audit: { append: async () => {} }, liveDevices });
  const controller = createDeviceController({ scenario: config, devices, gate, turn, liveDevices,
    singleMode: options.singleMode || 'auto', ttlMs: 100, now: () => clock });
  return { controller, controls, config, gate, turn, scenes, setRows: (value) => { rows = value; }, setLiveOk: (value) => { liveOk = value; }, advance: () => { clock += 101; } };
}

const semantic = () => ({ action: 'device.control', categoryCode: '02', feature: 'warm_air', operation: 'on', targets: [{}] });
const input = (action = semantic(), extra = {}) => ({ sessionId: 'session-a', userText: '打开浴霸暖风', action, ...extra });
const card = (out) => out.cards.find((item) => item.event === 'demo.choose');

let env = setup();
let out = await env.controller.prepare(input());
assert.equal(out.state, 'WAITING_SELECTION');
assert.equal(out.catalog.totalCount, 13);
assert.equal(out.catalog.categories.length, 4);
assert.equal(card(out).data.count, 2);
assert.ok(card(out).data.choices.every((row) => row.categoryCode === '02'));
assert.equal(env.controls.length, 0);
cases.push('按品类和功能筛选，两台浴霸，不下发');

const id = out.requestId;
out = await env.controller.choose({ sessionId: 'other', requestId: id, deviceName: 'MOCK_BATH_HEATER_1' });
assert.equal(out.status, 403);
out = await env.controller.choose({ sessionId: 'session-a', requestId: id, deviceName: 'foreign-device' });
assert.equal(out.status, 400);
assert.equal(env.controls.length, 0);
cases.push('跨会话与非候选设备拒绝');

out = await env.controller.choose({ sessionId: 'session-a', requestId: id, deviceName: 'MOCK_BATH_HEATER_1' });
assert.equal(out.state, 'SUCCEEDED');
assert.deepEqual(env.controls[0].cmdList, [{ deviceName: 'MOCK_BATH_HEATER_1', cmd: 'switch_warm_air', param: 'switch', value: 'on' }]);
assert.equal((await env.controller.choose({ sessionId: 'session-a', requestId: id, deviceName: 'MOCK_BATH_HEATER_1' })).status, 409);
assert.equal(env.controls.length, 1);
cases.push('点选保留原动作，重复点击只执行一次');

env = setup(single);
out = await env.controller.prepare(input());
assert.equal(out.state, 'SUCCEEDED');
assert.equal(card(out), undefined);
assert.equal(out.catalog.candidateCount, 1);
assert.equal(env.controls[0].cmdList[0].deviceName, single.devices[1].deviceName);
cases.push('单台浴霸自动匹配并下发');

env = setup(single, { singleMode: 'card' });
out = await env.controller.prepare(input());
assert.equal(card(out).data.count, 1);
assert.equal(env.controls.length, 0);
assert.equal((await env.controller.choose({ sessionId: 'session-a', requestId: out.requestId, deviceName: single.devices[1].deviceName })).state, 'SUCCEEDED');
cases.push('单选卡点击后下发');

env = setup();
const repeated = input(semantic(), { callId: 'same-call', turnGen: 1 });
const duplicate = await Promise.all([env.controller.prepare(repeated), env.controller.prepare(repeated)]);
assert.equal(duplicate[0].requestId, duplicate[1].requestId);
assert.equal(duplicate[1].replayed, true);
env = setup(single);
await Promise.all([env.controller.prepare(repeated), env.controller.prepare(repeated)]);
assert.equal(env.controls.length, 1);
await env.controller.prepare({ ...repeated, turnGen: 2 });
assert.equal(env.controls.length, 2);
cases.push('函数重放去重，新轮次可再次操作');

for (const action of [
  { ...semantic(), feature: 'unadapted' },
  { ...semantic(), categoryCode: '06' },
  { ...semantic(), homeId: 999 },
  { ...semantic(), targets: [{ cmd: 'switch_onoff' }] },
  { ...semantic(), targets: [{ value: 'off' }] },
]) {
  env = setup();
  out = await env.controller.prepare(input(action));
  assert.equal(out.state, 'REJECTED');
  assert.equal(card(out), undefined);
  assert.equal(env.controls.length, 0);
}
cases.push('缺功能、未知功能、品类冲突、跨家庭、指令或动作冲突均不出占位卡');

// 模型把问句、闲聊路由进了控制函数：不下发、不出卡、不播固定话术，把原因交还模型回答。
for (const [action, userText] of [
  [semantic(), '怎么打开浴霸暖风'], [semantic(), '请问怎么打开浴霸暖风'], [semantic(), '能介绍浴霸暖风耗电情况吗'],
  [semantic(), '浴霸暖风耗电吗'], [semantic(), '介绍一下浴霸的暖风功能'], [semantic(), '浴霸暖风现在开着吗'],
  [{ action: 'device.control', targets: [{}] }, '浴室有点冷'],
  [{ ...semantic(), operation: '' }, '那个开一下'],
]) {
  env = setup(single);
  out = await env.controller.prepare(input(action, { userText }));
  assert.equal(out.state, 'NOT_CONTROL');
  assert.equal(out.noop, true);
  assert.equal(card(out), undefined);
  assert.ok(out.spoken, '要有一句给用户的话');
  assert.doesNotMatch(out.spoken, /参数|字段|使用方法|询问/);
  assert.equal(env.controls.length, 0);
}
env = setup(single);
assert.match((await env.controller.prepare(input(semantic(), { userText: '怎么打开浴霸暖风' }))).spoken, /对我说“打开浴霸暖风”/);
assert.equal((await env.controller.prepare(input({ action: 'device.control', targets: [{}] }, { userText: '浴室有点冷' }))).spoken, '没听清你想让我做什么，可以再说一遍吗？');
env = setup(single);
assert.equal((await env.controller.prepare(input(semantic(), { userText: '能帮我打开浴霸暖风吗' }))).state, 'SUCCEEDED');
cases.push('云端误判知识或状态、或参数为空时不下发、不出卡，直接给一句得体的话；礼貌的立即控制允许');

env = setup(single, { singleMode: 'card' });
env.setRows(single.devices.map((row) => ({ ...row, onlineStatus: 0 })));
out = await env.controller.prepare(input());
assert.equal(out.state, 'REJECTED');
assert.equal(card(out), undefined);
assert.match(out.spoken, /离线/);
assert.match(out.spoken, /通电/);
assert.equal(env.controls.length, 0);
cases.push('离线设备在出卡前就说明离线，不让用户点了才知道');

env = setup(multi, { singleMode: 'card' });
env.setRows(multi.devices.map((row) => (row.deviceName === 'MOCK_BATH_HEATER_2' ? { ...row, onlineStatus: 0 } : row)));
out = await env.controller.prepare(input());
assert.equal(out.state, 'WAITING_SELECTION');
assert.equal(card(out).data.count, 1);
assert.equal(card(out).data.choices[0].deviceName, 'MOCK_BATH_HEATER_1');
cases.push('多台候选时离线设备不进选择卡');

env = setup(single);
out = await env.controller.prepare(input({ ...semantic(), room: '主卫' }, { userText: '打开主卫浴霸暖风' }));
assert.equal(out.state, 'SUCCEEDED');
assert.equal(env.controls[0].cmdList[0].deviceName, 'ARROW0217833154885800');
cases.push('设备位置未知（room 与备注名都没写位置）时不因位置排除，照常出候选/执行');

env = setup();
out = await env.controller.prepare(input({ ...semantic(), room: '主卫', deviceAlias: '模拟浴霸 A' }));
assert.equal(out.state, 'WAITING_SELECTION');
assert.equal(card(out).data.count, 2);
assert.equal(env.controls.length, 0);
cases.push('模型复制未被用户提及的房间和昵称，不缩成唯一设备或自动下发');

env = setup();
out = await env.controller.prepare(input({ ...semantic(), room: '客卫' }, { userText: '打开主卫浴霸暖风' }));
assert.equal(out.state, 'SUCCEEDED');
assert.equal(env.controls[0].cmdList[0].deviceName, 'MOCK_BATH_HEATER_1');
cases.push('用户明确位置优先于模型提供的冲突位置');

// 线上 IoT 设备列表不返回 room：设备位置只写在平台备注名里（主卫浴霸 / 主卫马桶 / XL智能镜柜）。
const liveNamed = structuredClone(single);
liveNamed.devices[0].deviceTagName = '主卫马桶';
liveNamed.devices[1].deviceTagName = '主卫浴霸';
env = setup(liveNamed);
out = await env.controller.prepare(input({ ...semantic() }, { userText: '打开主卫浴霸暖风' }));
assert.equal(out.state, 'SUCCEEDED');
assert.equal(env.controls[0].cmdList[0].deviceName, 'ARROW0217833154885800');
env = setup(liveNamed);
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '01', feature: 'big_flush', operation: 'on', targets: [{}] }, { userText: '把主卫马桶的大冲打开' }));
assert.equal(out.state, 'SUCCEEDED');
assert.equal(env.controls[0].cmdList[0].deviceName, 'ARROW0117866743127370');
env = setup(liveNamed, { singleMode: 'card' });
out = await env.controller.prepare(input({ ...semantic() }, { userText: '打开主卫的暖风' }));
assert.equal(out.state, 'WAITING_SELECTION');
assert.equal(card(out).data.count, 1);
assert.equal(card(out).data.choices[0].deviceName, 'ARROW0217833154885800');
env = setup(liveNamed);
out = await env.controller.prepare(input({ action: 'device.control', feature: 'night_light', operation: 'on', targets: [{}] }, { userText: '打开主卫的夜灯' }));
assert.equal(out.state, 'WAITING_SELECTION');
assert.equal(card(out).data.count, 2);
assert.deepEqual(card(out).data.choices.map((row) => row.deviceTagName).sort(), ['XL智能镜柜', '主卫马桶'].sort());
cases.push('接口不返回 room 时，按平台备注名（主卫浴霸/主卫马桶）匹配位置；备注名没写位置的（XL智能镜柜）不排除');
env = setup(liveNamed);
out = await env.controller.prepare(input({ ...semantic() }, { userText: '打开客卫的暖风' }));
assert.equal(out.state, 'REJECTED');
assert.equal(env.controls.length, 0);
cases.push('备注名明确写了别的位置（主卫浴霸 vs 客卫）时排除');
env = setup(liveNamed);
out = await env.controller.prepare(input({ action: 'device.control', feature: 'night_light', operation: 'on', targets: [{}] }, { userText: '打开夜灯' }));
assert.equal(out.state, 'WAITING_SELECTION');
assert.equal(card(out).data.count, 2);
cases.push('用户没提位置时不受备注名影响，仍按品类/功能出全部候选');

for (const categoryCode of ['01', '06']) {
  env = setup();
  out = await env.controller.prepare(input({ action: 'device.control', categoryCode,
    feature: 'night_light', operation: 'off', targets: [{}] }, { userText: '关闭夜灯' }));
  assert.equal(out.state, 'WAITING_SELECTION');
  assert.equal(card(out).data.count, 9);
  assert.deepEqual([...new Set(card(out).data.choices.map((row) => row.categoryCode))].sort(), ['01', '06']);
  assert.equal(env.controls.length, 0);
}
cases.push('共享功能未说品类时保留全部适配品类，模型猜测不缩小候选');

env = setup();
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '01',
  feature: 'night_light', operation: 'on', targets: [{}] }, { userText: '打开镜柜夜灯' }));
assert.equal(card(out).data.count, 3);
assert.ok(card(out).data.choices.every((row) => row.categoryCode === '06'));
assert.equal(env.controls.length, 0);
cases.push('共享功能按原话明确品类筛选，原话优先于模型猜测');

env = setup();
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '06',
  feature: 'night_light', operation: 'on', targets: [{}] }, { userText: '打开浴霸夜灯' }));
assert.equal(out.state, 'REJECTED');
assert.equal(card(out), undefined);
assert.equal(env.controls.length, 0);
cases.push('原话品类不支持功能时拒绝，不能转给其他品类');

env = setup();
out = await env.controller.prepare(input());
env.advance();
assert.equal((await env.controller.choose({ sessionId: 'session-a', requestId: out.requestId, deviceName: 'MOCK_BATH_HEATER_1' })).status, 410);
cases.push('过期选择请求拒绝');

env = setup();
out = await env.controller.prepare(input());
env.config.iot.homeId = 1000;
assert.equal((await env.controller.choose({ sessionId: 'session-a', requestId: out.requestId, deviceName: 'MOCK_BATH_HEATER_1' })).status, 409);
assert.equal(env.controls.length, 0);
cases.push('家庭切换后旧卡失效');

env = setup();
out = await env.controller.prepare(input());
env.setRows(multi.devices.filter((row) => row.deviceName !== 'MOCK_BATH_HEATER_1'));
assert.equal((await env.controller.choose({ sessionId: 'session-a', requestId: out.requestId, deviceName: 'MOCK_BATH_HEATER_1' })).state, 'REJECTED');
assert.equal(env.controls.length, 0);
cases.push('点击时重新查询目录，已移除设备拒绝');

env = setup(single);
env.setRows(single.devices.map((row) => ({ ...row, onlineStatus: 0 })));
out = await env.controller.prepare(input());
assert.equal(out.state, 'REJECTED');
assert.match(out.spoken, /离线/);
assert.equal(env.controls.length, 0);
cases.push('离线设备不下发');

env = setup(single, { iotFailure: true });
out = await env.controller.prepare(input());
assert.equal(out.state, 'FAILED');
assert.match(out.spoken, /模拟平台拒绝/);
cases.push('平台业务失败如实反馈');

env = setup(single, { iotTransportFailure: true });
out = await env.controller.prepare(input());
assert.equal(out.state, 'FAILED');
assert.match(out.spoken, /HTTP 503/);
assert.doesNotMatch(out.spoken, /已受理/);
cases.push('HTTP 失败时不信任响应体中的成功码');

env = setup();
env.setLiveOk(false);
out = await env.controller.prepare(input());
assert.equal(out.state, 'REJECTED');
assert.match(out.spoken, /鉴权失败/);
assert.equal(env.controls.length, 0);
cases.push('目录查询失败不回退旧演示名单');

env = setup(single);
env.setRows([{ deviceName: 'new-live-device', categoryCode: '02', deviceTagName: '新接入浴霸', onlineStatus: 1 }]);
out = await env.controller.prepare(input());
assert.equal(out.state, 'SUCCEEDED');
assert.equal(env.controls[0].cmdList[0].deviceName, 'new-live-device');
cases.push('动态设备按品类适配，不依赖写死的设备号');

env = setup(single);
out = await env.controller.prepare(input(semantic(), { isCurrent: () => false }));
assert.equal(out.state, 'SUPERSEDED');
assert.equal(env.controls.length, 0);
cases.push('已被下一句替代的准备请求不下发');

const frame = '[F]:' + JSON.stringify({ session_id: 'call-1', content: JSON.stringify({ function_name: 'control_device', parameter_list: [
  { categoryCode: '02' }, { feature: 'warm_air' }, { operation: 'on' },
] }) });
const action = actionFromCall(parseFunction(frame));
env = setup(single);
assert.equal((await env.controller.prepare(input(action))).state, 'SUCCEEDED');
cases.push('兼容既有 control_device 和拆分参数回调');
assert.equal(parseFunction('[F]:' + JSON.stringify({
  query: '打开浴霸暖风\\n【家庭设备】目录',
  content: { function_name: 'control_device', parameter_list: [] },
})).userText, '打开浴霸暖风');
cases.push('回调绑定云端原始 query，剔除目录上下文');

env = setup(single);
assert.equal((await env.controller.prepare(input(semantic(), { userText: '帮我来个小冲' }))).state, 'NOT_CONTROL');
out = await env.controller.prepare(input({ ...semantic(), feature: 'big_flush', operation: 'on' }, { userText: '帮我来个小冲' }));
assert.equal(out.state, 'NOT_CONTROL');
assert.equal(out.spoken, '小冲和大冲是不同功能，想小冲的话直接对我说“小冲”就行。');
out = await env.controller.prepare(input({ ...semantic(), feature: 'big_flush', operation: 'off' }, { userText: '不用冲水了' }));
assert.equal(out.state, 'NOT_CONTROL');
assert.equal(out.spoken, '好的，这次不冲水。');
assert.equal(env.controls.length, 0);
env = setup(single);
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '01', feature: 'small_flush', operation: 'on', targets: [{}] }, { userText: '帮我来个小冲', sessionId: 's-small' }));
assert.equal(out.state, 'SUCCEEDED');
assert.deepEqual(env.controls[0].cmdList[0], { deviceName: single.devices[0].deviceName, cmd: 'switch_watering_small', param: 'switch', value: 'on' });
cases.push('小冲独立走 switch_watering_small，不变成大冲；「不用冲水了」是取消');

// 19 动作新增：非开关参数（座温档位 gear / 清洗模式 mode / 浴霸温度 val）与翻盖/照明/除雾等语义 feature。
env = setup(single);
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '01', feature: 'seat_heat', targets: [{ value: '5' }] }, { userText: '把座温调到五档', sessionId: 's-seat' }));
assert.equal(out.state, 'SUCCEEDED', out.spoken);
assert.equal(env.controls[0].cmdList[0].cmd, 'gear_seat_temp');
assert.equal(env.controls[0].cmdList[0].param, 'gear');
assert.equal(env.controls[0].cmdList[0].value, '5');
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '02', feature: 'bath_temp', targets: [{ value: '30' }] }, { userText: '把浴霸温度调到30度', sessionId: 's-bath' }));
assert.equal(out.state, 'SUCCEEDED', out.spoken);
assert.equal(env.controls[1].cmdList[0].cmd, 'temp_set');
assert.equal(env.controls[1].cmdList[0].param, 'val');
assert.equal(env.controls[1].cmdList[0].value, '30');
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '01', feature: 'wash_mode', targets: [{ value: '2' }] }, { userText: '用妇洗模式', sessionId: 's-wash' }));
assert.equal(out.state, 'SUCCEEDED', out.spoken);
assert.equal(env.controls[2].cmdList[0].cmd, 'mode_cleaning');
assert.equal(env.controls[2].cmdList[0].param, 'mode');
assert.equal(env.controls[2].cmdList[0].value, '2');
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '01', feature: 'lid_flip', operation: 'on', targets: [{}] }, { userText: '把马桶翻盖打开', sessionId: 's-lid' }));
assert.equal(out.state, 'SUCCEEDED', out.spoken);
assert.equal(env.controls[3].cmdList[0].cmd, 'switch_plate');
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '02', feature: 'bath_light', operation: 'on', targets: [{}] }, { userText: '打开浴霸照明', sessionId: 's-light' }));
assert.equal(out.state, 'SUCCEEDED', out.spoken);
assert.equal(env.controls[4].cmdList[0].cmd, 'switch_lighting');
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '06', feature: 'vanity_light', operation: 'on', targets: [{}] }, { userText: '打开镜柜照明', sessionId: 's-vanity' }));
assert.equal(out.state, 'SUCCEEDED', out.spoken);
assert.equal(env.controls[5].cmdList[0].cmd, 'switch_light');
cases.push('新增动作：座温 gear / 浴霸温度 val / 清洗模式 mode / 翻盖 / 浴霸照明 / 镜柜照明');
// 温度越界被拦（浴霸 25-46 不接受 50），不会误下发。
env = setup(single);
out = await env.controller.prepare(input({ action: 'device.control', categoryCode: '02', feature: 'bath_temp', targets: [{ value: '50' }] }, { userText: '把浴霸温度调到50度', sessionId: 's-badtemp' }));
assert.equal(out.state, 'REJECTED');
assert.equal(env.controls.length, 0);
cases.push('温度越界不下发');

env = setup(single);
const toiletLight = { action: 'device.control', categoryCode: '01', feature: 'night_light', operation: 'on', targets: [{}] };
assert.equal((await env.controller.prepare(input(toiletLight, { userText: '打开马桶夜灯' }))).state, 'SUCCEEDED');
assert.equal((await env.controller.prepare(input({ action: 'device.control', feature: 'power', operation: 'off', targets: [{}] }, { userText: '把它关掉' }))).state, 'SUCCEEDED');
assert.equal(env.controls[1].cmdList[0].cmd, 'switch_night_light');
assert.equal(env.controls[1].cmdList[0].value, 'off');
// 云端按约定只填开/关、功能留空的裸指代句：沿用上一轮的功能。
assert.equal((await env.controller.prepare(input({ action: 'device.control', operation: 'on', targets: [{}] }, { userText: '再打开' }))).state, 'SUCCEEDED');
assert.equal(env.controls[2].cmdList[0].cmd, 'switch_night_light');
assert.equal(env.controls[2].cmdList[0].value, 'on');
// 功能留空、但这句话不是裸指代，也没有上一轮可沿用时，不能猜。
assert.equal((await env.controller.prepare(input({ action: 'device.control', operation: 'on', targets: [{}] }, { sessionId: 'session-fresh', userText: '打开' }))).state, 'NOT_CONTROL');
assert.equal((await env.controller.prepare(input({ action: 'device.control', categoryCode: '01', feature: 'power', operation: 'off', targets: [{}] }, { userText: '把马桶电源关掉' }))).state, 'SUCCEEDED');
assert.equal(env.controls[3].cmdList[0].cmd, 'switch_onoff');
cases.push('「把它关掉」沿用上一轮的功能而不是整机电源（模型填 power 或留空都一样）；明确说电源时才是电源');

env = setup(single);
const sceneAction = { deviceName: single.devices[1].deviceName, cmd: 'switch_warm_air', param: 'switch', value: 'on' };
assert.equal(env.gate.evaluate({ action: 'scene.create', conditionList: [{ time: '07:00' }], actionList: [sceneAction] }).decision, 'allow');
assert.equal(env.gate.evaluate({ action: 'scene.create', conditionList: [{ time: '早上' }], actionList: [sceneAction] }).decision, 'deny');
cases.push('定时场景的触发时间是时间不是设备指令：带时间放行，时间无效拒绝');

env = setup(single);
out = await env.turn.finish({ sessionId: 's', userText: '每天早上七点打开浴霸暖风', fill: 'on', action: {
  action: 'scene.create', conditionList: [{ time: '07:00' }], actionList: [{ feature: 'warm_air', operation: 'on', categoryCode: '02' }], say: '',
} });
assert.equal(env.scenes.length, 1, JSON.stringify(out.cards.map((c) => c.data)));
assert.deepEqual(env.scenes[0].conditionList, [{ time: '07:00' }]);
assert.deepEqual(env.scenes[0].actionList, [{ deviceName: single.devices[1].deviceName, cmd: 'switch_warm_air', param: 'switch', value: 'on' }]);
assert.equal(out.spoken, '好的，定时场景已经建好。');
cases.push('定时场景端到端：语义动作翻成指令、设备由后端收窄、触发条件原样下发');

env = setup(single);
out = await env.controller.prepare(input({ action: 'device.control', targets: [{}] }, { userText: '暖风太热了' }));
assert.equal(out.state, 'NOT_CONTROL');
assert.equal(out.spoken, '温度、亮度这类设置请在箭牌App里调节。');
assert.equal(env.controls.length, 0);
out = await env.controller.prepare(input({ action: 'device.control', feature: 'warm_air', operation: 'off', targets: [{}] }, { userText: '暖风太热了', sessionId: 'session-hot' }));
assert.equal(out.state, 'NOT_CONTROL');
out = await env.controller.prepare(input({ action: 'device.control', feature: 'night_light', operation: 'on', targets: [{}] }, { userText: '夜灯太亮了，晚上刺眼', sessionId: 'session-bright' }));
assert.equal(out.state, 'NOT_CONTROL');
assert.equal(env.controls.length, 0);
cases.push('温度/亮度等设置类抱怨即使被模型路由进 control_device 也不下发，直接提示去 App 设置');

{
  const cases2 = [
    ['好的，正在帮你打开浴霸暖风。', '这一步我还没有做。想开的话，直接对我说“打开浴霸暖风”就行。'],
    ['好的，正在帮您打开镜柜灯。不过镜柜目前离线。', '这一步我还没有做。想开的话，直接对我说“打开镜柜灯”就行。'],
    ['收到，正在帮您冲水。', '这一步我还没有做。想冲水的话，直接对我说“马桶冲一下水”。'],
    ['已为您开启浴室暖风。', '这一步我还没有做。想开的话，直接对我说“开启浴室暖风”就行。'],
    ['已为您执行小冲指令。', '这一步我还没有做。想小冲的话，直接对我说“马桶小冲一下”就行。'],
    ['好的，已为您提交报修申请。', '报修需要你在箭牌 App 的报修页填写设备和问题，我这边没有提交工单。'],
    ['冷的话，对我说“打开浴霸暖风”就行。', ''],
    ['自动润瓷功能可在每次冲水后形成保护层。', ''],
    ['打开浴霸暖风的方法是按下面板上的暖风键。', ''],
  ];
  for (const [text, expected] of cases2) assert.equal(untruthfulClaim(text), expected, text);
  cases.push('没调用函数却声称正在操作的回复被识别出来，并换成一句如实的话；正常回答不误伤');
}

console.log(JSON.stringify({ result: 'PASS', cases: cases.length, checks: cases }, null, 2));
