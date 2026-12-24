// 不连 BRTC、不连真实 IoT 的模块自测。验闸门、字幕摘动作、授权帧拼接。
import assert from 'node:assert/strict';
import fs from 'node:fs';
// 自测固定使用仓库内置的多设备夹具，不依赖 .env 的 IOT_FIXTURE_FILE 或仓库外目录。
const readJson = (rel) => JSON.parse(fs.readFileSync(new URL(rel, import.meta.url), 'utf8'));
const SCENARIO = readJson('../config/scenario.json');
const DEVICES = readJson('../config/fixtures/devices.validation-multi.json');
import { createGate } from './policy.mjs';
import { actionFromCall, asrUtterance, extractAction, classifyFrame, functionResultFrame, parseFunction, visibleAgent } from './frames.mjs';
import { topicImage, topicModel, topicView } from './topic.mjs';
import { buildRole, userEcho, visibleReply } from './roster.mjs';
import { completeItem, commandFromText, fillTargets, narrowDevices, retiredCommandReason, trustedName, valueFromText } from './resolve.mjs';
import { redact } from './audit.mjs';
import { agentConfig, licActiveFrame } from './aiagent.mjs';
import { createTurn } from './turn.mjs';

const gate = createGate({ scenario: SCENARIO, devices: DEVICES.devices });

const night = gate.evaluate({
  action: 'device.control',
  targets: [{ deviceName: 'ARROW0617696743520408', cmd: 'switch_night_light', param: 'switch', value: 'on' }],
});
assert.equal(night.decision, 'allow');
assert.equal(night.level, 'M');

const valve = gate.evaluate({
  action: 'device.control',
  targets: [{ deviceName: 'ARROW0417663939524510', cmd: 'switch_water_in', param: 'switch', value: 'on' }],
}, { dryRun: true });
assert.equal(valve.decision, 'confirm');
assert.equal(valve.level, 'H');

const unknown = gate.evaluate({ action: 'device.delete', targets: [] });
assert.equal(unknown.decision, 'deny');

const sample = '好，准备打开夜灯。\n```iot\n{"action":"device.control","targets":[{"deviceName":"ARROW0617696743520408","cmd":"switch_night_light","param":"switch","value":"on"}],"say":"打开夜灯"}\n```';
const picked = extractAction(sample);
assert.equal(picked.action.action, 'device.control');
assert.equal(picked.clean.includes('iot'), false);

const bare = extractAction('请确认。\n{"action":"device.control","targets":[{"deviceName":"ARROW01179421020631","cmd":"switch_watering","param":"switch","value":"on"}],"say":"准备冲水"}');
assert.equal(bare.action.targets[0].deviceName, 'ARROW01179421020631');
assert.equal(bare.clean.includes('action'), false);
assert.equal(bare.clean, '请确认。');

assert.equal(classifyFrame('[E]:[LIC]:[MUST]:x').kind, 'lic-must');
assert.equal(classifyFrame('[A]:[M]:你好').partial, true);
assert.equal(classifyFrame('[A]:你好').kind, 'agent');
assert.equal(asrUtterance('我没有听清，请再说一遍'), '');
assert.equal(asrUtterance('没听清'), '');
assert.equal(asrUtterance('把主卫镜柜的夜灯打开'), '把主卫镜柜的夜灯打开');
assert.equal(topicModel('这个月调用了多少次'), 'iot_calls');
assert.equal(topicModel('帮我生成检修报告'), 'iot_calls');
assert.equal(topicModel('哪台用得最久'), 'usage_duration');
assert.equal(topicModel('把主卫镜柜的夜灯打开'), '');
const view = topicView('检修报告已生成。\n```html\n<!doctype html><html><body>30</body></html>\n```');
assert.equal(view.say, '检修报告已生成。');
assert.equal(view.html.includes('<html>'), true);
assert.equal(topicView('只有一句结论').html, '');
assert.equal(topicImage('图片已生成。'), true);
assert.equal(topicImage('检修报告已生成。'), false);
assert.equal(visibleAgent('请提供卫浴设备名称（deviceName）和执行动作（cmd）'), '');
assert.equal(visibleAgent('请提供设备名称和具体操作（如大冲、小冲、夜灯开关等）；其余参数可选。'), '');
assert.equal(visibleAgent('请提供设备名称和具体指令（如大冲、小冲、夜灯开关等）；其他参数可选提供。'), '');
assert.equal(visibleAgent('请提供 device ID、name 以及 CMD 操作指令'), '');
assert.equal(visibleAgent('请提供deviceId、name以及CMD'), '');
assert.equal(visibleAgent('准备打开夜灯。'), '准备打开夜灯。');
assert.equal(visibleAgent('夜灯已经为你打开。'), '夜灯已经为你打开。');
assert.equal(visibleAgent('请告诉我是哪一间卫生间。'), '请告诉我是哪一间卫生间。');

const frame = licActiveFrame({ devId: 'DEVID-ARROW-H5-0001', licKey: 'LIC-TEST', uid: '42' });
assert.equal(frame.startsWith('[E]:[LIC]:[ACTIVE]:'), true);
const body = JSON.parse(frame.slice('[E]:[LIC]:[ACTIVE]:'.length));
assert.equal(body.devId, 'DEVID-ARROW-H5-0001');
assert.equal(body.licKey, 'LIC-TEST');
assert.equal(body.uId, '42');

const calls = [];
const turn = createTurn({
  scenario: SCENARIO,
  devices: DEVICES.devices,
  gate,
  iot: { control: async (_home, cmdList) => { calls.push(cmdList); return { ok: true, httpStatus: 200, ms: 3, request: { body: cmdList }, response: { code: 200, success: true } }; } },
  audit: { append: async () => {} },
});
const done = await turn.finish({
  sessionId: 'hs_test',
  action: picked.action,
  userText: '把主卫的镜柜夜灯打开',
});
assert.equal(done.cards[0].event, 'demo.gate');
assert.equal(done.cards[1].event, 'demo.result');
assert.equal(calls.length, 1);
assert.equal(calls[0][0].cmd, 'switch_night_light');

// 原话没点名房间或型号时，模型填的那台不算数，先收窄。
const unnamedTurn = await turn.finish({
  sessionId: 'hs_test',
  action: picked.action,
  userText: '关掉夜灯',
});
assert.equal(unnamedTurn.cards[0].event, 'demo.choose');
assert.equal(calls.length, 1);

const role = buildRole({
  scenario: SCENARIO,
  devices: DEVICES.devices,
  live: { ok: true, rows: [{ deviceName: 'ARROW0617696743520408', deviceTagName: 'QN-PRO智能镜柜', categoryCode: '06', onlineStatus: 1 }] },
});
assert.equal(role.includes('ARROW0617696743520408'), true);
assert.equal(role.includes('主卫'), true);
assert.equal(role.includes('switch_night_light'), true);
assert.equal(role.includes('【家庭设备】'), true);
assert.equal(role.includes('不要复述这段目录'), true);
assert.equal(role.includes('未点名设备时不要自行选第一台'), true);
assert.equal(role.includes('知识问答直接回答'), true);
const echoed = '把主卫的浴缸进水打开\n【家庭设备】deviceName、cmd、param、value 必须逐字使用。\n- 客卫 马桶 离线\nswitch_watering,switch_night_light';
assert.equal(visibleReply(echoed, '把主卫的浴缸进水打开'), '');
assert.equal(visibleReply('把主卫的浴缸进水打开 【家庭', '把主卫的浴缸进水打开'), '把主卫的浴缸进水打开 【家庭');
assert.equal(
  visibleReply('主卫没有在线的浴缸，这一次没有下发。\n【家庭设备】后面是清单', '把主卫的浴缸进水打开'),
  '主卫没有在线的浴缸，这一次没有下发。',
);
assert.equal(visibleReply('好，准备打开夜灯。', '把夜灯打开'), '好，准备打开夜灯。');

const replay = '把主卫的浴缸进水打开\n【家庭设备】下面是本轮设备事实。\n- 客卫 马桶 ARROWToilet17332949200780 离线\nswitch_watering,switch_night_light';
const matched = userEcho(replay, '把主卫的浴缸进水打开');
assert.equal(matched.echo, true);
assert.equal(matched.text, '把主卫的浴缸进水打开');
assert.equal(matched.text.includes('ARROWToilet'), false);
assert.equal(userEcho('把灯打开', '把主卫的浴缸进水打开').echo, false);
assert.equal(userEcho('用户：把主卫的浴缸进水打开', '把主卫的浴缸进水打开').echo, true);
assert.equal(userEcho('把主卫的浴', '把主卫的浴缸进水打开').echo, true);
assert.equal(userEcho('把主卫的夜灯打开', '夜灯打开').echo, false);
assert.equal(userEcho(replay, '').text, '把主卫的浴缸进水打开');
const blind = buildRole({ scenario: SCENARIO, devices: DEVICES.devices, live: { ok: false, error: '鉴权失败' } });
assert.equal(blind.includes('不要编造设备'), true);

const toilets = narrowDevices({
  devices: DEVICES.devices,
  live: { rows: DEVICES.devices },
  userText: '把主卫坐便器的大冲打开',
  cmd: 'switch_watering',
});
assert.equal(toilets.length, 2);
assert.equal(toilets.every((d) => d.room === '主卫'), true);
const tub = narrowDevices({
  devices: DEVICES.devices,
  live: { rows: DEVICES.devices },
  userText: '把主卫的浴缸进水打开',
  cmd: 'switch_water_in',
});
assert.equal(tub.length, 1);
assert.equal(tub[0].deviceName, 'ARROW0417663939524510');
// 线上 IoT 不返回 room：位置只写在平台备注名里时，narrowDevices 也按备注名匹配。
const liveNamed = [
  { deviceName: 'ARROW0117866743127370', deviceTagName: '主卫马桶', categoryCode: '01', onlineStatus: 1, capability: ['switch_watering', 'switch_night_light'] },
  { deviceName: 'ARROW0217833154885800', deviceTagName: '主卫浴霸', categoryCode: '02', onlineStatus: 1, capability: ['switch_warm_air'] },
  { deviceName: 'ARROW0617979959783440', deviceTagName: 'XL智能镜柜', categoryCode: '06', onlineStatus: 1, capability: ['switch_night_light'] },
];
const namedHeater = narrowDevices({ devices: [], live: { rows: liveNamed }, userText: '打开主卫浴霸暖风', cmd: 'switch_warm_air' });
assert.equal(namedHeater.length, 1);
assert.equal(namedHeater[0].deviceName, 'ARROW0217833154885800');
const namedLight = narrowDevices({ devices: [], live: { rows: liveNamed }, userText: '打开主卫的夜灯', cmd: 'switch_night_light' });
assert.equal(namedLight.length, 2);
assert.deepEqual(namedLight.map((d) => d.deviceName).sort(), ['ARROW0117866743127370', 'ARROW0617979959783440'].sort());
assert.equal(narrowDevices({ devices: [], live: { rows: liveNamed }, userText: '打开客卫的暖风', cmd: 'switch_warm_air' }).length, 0);
const filled = completeItem(
  { deviceName: '', cmd: '', param: '', value: '' },
  '把主卫的浴缸进水打开',
  SCENARIO.commands,
);
assert.equal(filled.cmd, 'switch_water_in');
assert.equal(filled.param, 'switch');
assert.equal(filled.value, 'on');
const vague = completeItem({ cmd: '', value: '' }, '把设备打开', SCENARIO.commands);
assert.equal(vague.cmd, 'switch_onoff');
assert.equal(commandFromText('把主卫马桶关掉', SCENARIO.commands), 'switch_onoff');
assert.equal(commandFromText('把自动翻盖关掉', SCENARIO.commands), 'switch_auto_closing');
assert.equal(commandFromText('关掉马桶的夜灯', SCENARIO.commands), 'switch_night_light');
assert.equal(commandFromText('帮我小冲', SCENARIO.commands), 'switch_watering_small');
assert.equal(valueFromText('关一下镜柜'), 'off');
assert.equal(valueFromText('不要关夜灯'), 'on');
assert.equal(valueFromText('别关'), 'on');
assert.equal(valueFromText('不要打开'), 'off');
assert.equal(valueFromText('别夜灯了'), 'off');
assert.equal(SCENARIO.commands.some((c) => c.cmd === 'switch_watering_small'), true);
assert.equal(SCENARIO.commands.length, 19);
assert.equal(commandFromText('把座温调到五档', SCENARIO.commands), 'gear_seat_temp');
assert.equal(commandFromText('切换到妇洗模式', SCENARIO.commands), 'mode_cleaning');
assert.equal(commandFromText('打开镜柜除雾', SCENARIO.commands), 'switch_defogging');
assert.equal(commandFromText('打开浴霸照明', SCENARIO.commands), 'switch_lighting');
assert.equal(retiredCommandReason({ action: 'device.control', targets: [{ cmd: '' }] }, '帮我小冲'), '');
const dirty = redact({
  cards: [{
    data: {
      iotRequest: { headers: { Authorization: 'bearer test-token' } },
      msg: 'bearer test-token',
    },
  }],
});
assert.equal(dirty.cards[0].data.iotRequest.headers.Authorization, '***');
assert.equal(dirty.cards[0].data.msg, 'bearer ***');

const cfg = agentConfig(SCENARIO);
assert.equal(cfg.role, undefined);
assert.equal(cfg.sceneRoleCfg, undefined);
assert.equal(cfg.asr_long_audio_mode, true);
assert.equal(cfg.hotwords.split(',').includes('大冲'), true);
assert.equal(cfg.hotwords.split(',').includes('小冲'), true);
assert.equal(cfg.hotwords.includes('，'), false);
assert.equal(cfg.asr, undefined);
assert.equal(role.includes('你是箭牌'), false);
// RAG 执行器：默认带 productKb / 4 个知识库 / topK=3；kbIds 为空时不传 ragCfgs
assert.equal(Array.isArray(cfg.ragCfgs), true);
assert.equal(cfg.ragCfgs.length, 1);
assert.equal(cfg.ragCfgs[0].id, 'productKb');
assert.deepEqual(cfg.ragCfgs[0].kbIds, ['kbsj9qdy2ks855c', 'kbsjskp328x52t1', 'kbsjskp8ssw3nsm', 'kbsjskpekffyrjs']);
assert.deepEqual(cfg.ragCfgs[0].recall, { topK: 3 });
assert.equal(agentConfig({ ...SCENARIO, rag: { id: 'productKb', kbIds: [], topK: 3 } }).ragCfgs, undefined);

const f = '[F]:' + JSON.stringify({
  session_id: '1754555833139',
  content: JSON.stringify({
    function_name: 'control_device',
    parameter_list: [{
      deviceName: 'ARROW0617696743520408',
      cmd: 'switch_night_light',
      param: 'switch',
      value: 'on',
    }],
  }),
});
const call = parseFunction(f);
assert.equal(classifyFrame(f).kind, 'function');
assert.equal(actionFromCall(call).targets[0].cmd, 'switch_night_light');
const split = parseFunction('[F]:' + JSON.stringify({
  content: JSON.stringify({
    function_name: 'control_device',
    parameter_list: [
      { param: 'switch' },
      { cmd: 'switch_water_in' },
      { deviceName: 'ARROW0417663939524510' },
      { value: 'on' },
      { say: '准备进水' },
    ],
  }),
}));
const splitAction = actionFromCall(split);
assert.equal(splitAction.targets[0].cmd, 'switch_water_in');
assert.equal(splitAction.targets[0].deviceName, 'ARROW0417663939524510');
assert.equal(splitAction.targets[0].value, 'on');
assert.equal(splitAction.say, '准备进水');
const echo = functionResultFrame({ sessionId: call.sessionId, result: 'ok', message: '平台已受理。', speak: '平台已受理。' });
assert.equal(parseFunction(echo), null);
assert.equal(echo.includes('"post_function"'), true);

const offline = await turn.finish({
  sessionId: 'hs_offline',
  userText: '把主卫的镜柜夜灯打开',
  action: {
    action: 'device.control',
    targets: [{ deviceName: 'ARROW0617696743520408', cmd: 'switch_night_light', param: 'switch', value: 'on' }],
  },
});
assert.equal(offline.cards.at(-1).data.result, 'SUCCEEDED');

const failing = createTurn({
  scenario: SCENARIO,
  devices: DEVICES.devices,
  gate,
  iot: {
    control: async () => ({
      ok: true, httpStatus: 200, ms: 1,
      request: {}, response: { success: false, code: 500, msg: '设备离线' },
    }),
  },
  audit: { append: async () => {} },
});
const rejected = await failing.finish({
  sessionId: 'hs_offline',
  userText: '把主卫的镜柜夜灯打开',
  action: picked.action,
});
assert.equal(rejected.cards.at(-1).data.result, 'FAILED');
assert.equal(rejected.receipt.includes('离线'), true);

const progress = await turn.finish({
  sessionId: 'hs_progress',
  action: { action: 'repair.open', kind: 'progress' },
});
assert.equal(progress.cards[0].data.deeplink, 'arrowhome://repair/list?from=ai_assistant');
assert.equal(progress.cards[0].data.kind, 'progress');
assert.equal(progress.receipt, '已准备好进度入口。');
const report = await turn.finish({
  sessionId: 'hs_report',
  action: { action: 'repair.open', kind: 'report' },
});
assert.equal(report.cards[0].data.deeplink, 'arrowhome://repair/create?from=ai_assistant');
assert.equal(report.cards[0].data.kind, 'report');

assert.equal(trustedName('不存在的设备', DEVICES.devices), '');
assert.equal(trustedName('ARROWToilet17419421020631', DEVICES.devices), 'ARROWToilet17419421020631');
const pickedToilet = await turn.finish({
  sessionId: 'hs_pick',
  userText: '把主卫坐便器的大冲打开',
  action: {
    action: 'device.control',
    targets: [{ deviceName: '', cmd: 'switch_watering', param: 'switch', value: 'on' }],
  },
});
assert.equal(pickedToilet.cards[0].event, 'demo.choose');
assert.equal(pickedToilet.cards[0].data.choices.length, 2);
assert.equal(pickedToilet.cards[0].data.choices.every((d) => d.room === '主卫'), true);
const unknownName = await turn.finish({
  sessionId: 'hs_unknown',
  userText: '把主卫坐便器的大冲打开',
  action: {
    action: 'device.control',
    targets: [{ deviceName: '请填写设备名称', cmd: 'switch_watering', param: 'switch', value: 'on' }],
  },
});
assert.equal(unknownName.cards[0].event, 'demo.choose');
const filledName = fillTargets(
  [{ deviceName: '不存在', cmd: 'switch_watering', param: 'switch', value: 'on' }],
  'ARROWToilet17419421020631',
  DEVICES.devices,
);
assert.equal(filledName[0].deviceName, 'ARROWToilet17419421020631');
const flushOnly = await turn.finish({
  sessionId: 'hs_flush',
  userText: '冲水',
  action: { action: 'device.control', targets: [{ deviceName: '', cmd: '', param: '', value: '' }] },
});
assert.equal(flushOnly.cards[0].event, 'demo.choose');
const afterPick = await turn.finish({
  sessionId: 'hs_flush_pick',
  userText: '客卫冲一下',
  action: {
    action: 'device.control',
    targets: [{ deviceName: 'ARROWToilet17419421020631', cmd: '', param: '', value: '' }],
  },
});
assert.equal(afterPick.cards.some((c) => c.event === 'demo.result' || c.data?.decision === 'allow'), true);
assert.equal(afterPick.cards.some((c) => /缺少 value/.test(JSON.stringify(c))), false);
// 原话没点名房间时，模型填的设备号也不直接执行，先收窄。
const unnamedPick = await turn.finish({
  sessionId: 'hs_flush_pick',
  userText: '冲一下',
  action: {
    action: 'device.control',
    targets: [{ deviceName: 'ARROWToilet17419421020631', cmd: 'switch_watering', param: 'switch', value: 'on' }],
  },
});
assert.equal(unnamedPick.cards[0].event, 'demo.choose');

const hungList = createTurn({
  scenario: SCENARIO,
  devices: DEVICES.devices,
  gate,
  iot: { control: async () => ({ ok: true, httpStatus: 200, ms: 1, response: { code: 200, success: true } }) },
  audit: { append: async () => {} },
  liveDevices: () => new Promise(() => {}),
});
const toiletLight = await Promise.race([
  hungList.finish({
    sessionId: 'hs_hang',
    userText: '关掉马桶的夜灯。',
    action: { action: 'device.control', targets: [{ deviceName: '', cmd: '', param: '', value: '' }] },
  }),
  new Promise((_, reject) => setTimeout(() => reject(new Error('设备列表挂起后没有回退')), 9000)),
]);
assert.equal(toiletLight.cards[0].event, 'demo.choose');
assert.equal(toiletLight.spoken, '有多台设备符合，选一台再下发。');
assert.equal(toiletLight.cards[0].data.choices.every((d) => d.category === '马桶'), true);
assert.equal(toiletLight.cards[0].data.action.targets[0].cmd, 'switch_night_light');
assert.equal(toiletLight.cards[0].data.action.targets[0].value, 'off');

console.log('selfcheck ok');
