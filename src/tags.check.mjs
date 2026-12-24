// 验证标签消息（XCUSTOM / TAG_MSG）的解析、兜底与卡片生成，以及标签帧分类。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyFrame } from './frames.mjs';
import { commandForFeature, normalizeParamValue } from './device-catalog.mjs';
import {
  cardsFromTag, decideRepair, decideSuggest, normalizeTag, parseTag, parseTagText, stripTagJson,
} from './tags.mjs';

const scenario = JSON.parse(fs.readFileSync(new URL('../config/scenario.json', import.meta.url), 'utf8'));

// 1) 帧分类：标签帧不再落入普通 event。
const tagFrame = '[E]:[TAG_MSG]:{"XCUSTOM":{"type":"deviceRepair","message":"马桶不冲水了可能坏了。"}}';
const cls = classifyFrame(tagFrame);
assert.equal(cls.kind, 'tag');
assert.equal(JSON.parse(cls.text).XCUSTOM.type, 'deviceRepair');

// 2) 解析新格式与旧版 suggest_control 别名（统一映射到 control_device 语义 feature）。
const suggestRaw = '{"XCUSTOM":{"type":"suggestControl","message":"可能是自动翻盖感应太灵敏了，要不要帮你把自动翻盖关掉？","reason":"用户嫌翻盖太频繁","control":{"categoryCode":"01","device":"坐便器","cmd":"auto_lid","param":"switch","value":"off","functionName":"自动翻盖","successMsg":"已为您关闭自动翻盖"}}}';
const suggest = parseTag(suggestRaw);
assert.equal(suggest.type, 'suggestControl');
assert.equal(suggest.control.cmd, 'auto_closing');
assert.equal(suggest.control.rawCmd, 'auto_lid');
assert.equal(suggest.control.value, 'off');
assert.equal(suggest.control.feature, 'auto_closing');
const legacy = normalizeTag({ XCUSTOM: { suggest_control: { device: '坐便器', action: 'kick_sensor', value: 'off', reason: '太灵敏' } } });
assert.equal(legacy.type, 'suggestControl');
assert.equal(legacy.control.cmd, 'kicking');
assert.equal(legacy.control.feature, 'kicking');
assert.equal(normalizeTag({ XCUSTOM: { type: 'suggestControl', control: { cmd: 'auto_glaze', value: 'off' } } }).control.cmd, 'auto_oiling_porcelain');
assert.equal(normalizeTag({ XCUSTOM: { type: 'suggestControl', control: { cmd: 'power', value: 'off' } } }).control.cmd, 'onoff');
assert.equal(normalizeTag({ XCUSTOM: { type: 'suggestControl', control: { cmd: 'big_flush', value: 'on' } } }).control.cmd, 'watering');
assert.equal(parseTag('not json'), null);
assert.equal(parseTag('{"XCUSTOM":{"type":"unknown"}}').type, 'unknown');

// 3) 正文里的标签 JSON 摘除与提取。
const withTag = '马桶不冲水了可能是故障，建议检查进水阀。\n{"XCUSTOM":{"type":"deviceRepair","message":"马桶不冲水了可能是故障，建议检查进水阀。"}}';
assert.equal(stripTagJson(withTag), '马桶不冲水了可能是故障，建议检查进水阀。');
const parsedText = parseTagText(withTag);
assert.equal(parsedText.tag.type, 'deviceRepair');
assert.equal(parsedText.clean, '马桶不冲水了可能是故障，建议检查进水阀。');
assert.equal(stripTagJson('普通回答，不含标签'), '普通回答，不含标签');
assert.equal(stripTagJson('马桶不冲水了，先检查供水。\n{"XCUSTOM":{"type":"deviceRepair","message":"马桶不冲水了，先检查供水。"}} }'), '马桶不冲水了，先检查供水。');

// 4) suggestControl 兜底：白名单来自 scenario.commands（覆盖控制模板/H5 指令表全部功能）+ 合法取值 + 功能一致 + 非方法问句 + 确实在询问 + 没有声称已完成。
const ds = (tag, opts = {}) => decideSuggest(tag, { scenario, ...opts });
const mkSuggest = (cmd, value, message, extra = {}) => parseTag(JSON.stringify({ XCUSTOM: { type: 'suggestControl', message, control: { cmd, value, ...extra } } }));
const s1 = ds(suggest, { userText: '马桶总是自动翻盖怎么办' });
assert.equal(s1.accept, true);
assert.equal(s1.feature, 'auto_closing');
assert.equal(s1.confirmText, '把自动翻盖关掉');
assert.equal(ds(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"脚感太灵敏容易误触发，要不要帮你把脚触功能关掉？","control":{"cmd":"kick_sensor","value":"off","functionName":"脚触感应"}}}'), { userText: '脚一靠近就乱触发' }).accept, true);
assert.equal(ds(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"夜灯太亮确实刺眼，要不要帮你把夜灯关掉？","control":{"cmd":"night_light","value":"off","functionName":"夜灯"}}}'), { userText: '晚上那灯亮得晃眼' }).feature, 'night_light');
// 全功能通用：指令表支持的功能都能被建议（不再只限三个）
const generalized = [
  ['warm_air', 'off', '浴霸暖风一直开着太费电了，要不要帮你把浴霸暖风关掉？', '浴霸暖风一直开着太费电', '把浴霸暖风关掉'],
  ['auto_oiling_porcelain', 'off', '自动润瓷老是自己启动太浪费，要不要帮你把自动润瓷关掉？', '润瓷老是自己启动太浪费', '把自动润瓷关掉'],
  ['watering', 'on', '马桶冲水没冲干净，要不要帮你大冲一下？', '马桶冲水没冲干净', '大冲一下'],
  ['onoff', 'off', '马桶一直通电太费电，要不要帮你把电源关掉？', '马桶一直通电太费电', '把电源关掉'],
  ['water_in', 'off', '浴缸进水一直开着太浪费水，要不要帮你把浴缸进水关掉？', '浴缸进水一直开着太浪费水', '把浴缸进水关掉'],
  ['auto_closing', 'on', '晚上起夜不方便，要不要帮你把自动翻盖打开？', '晚上起夜不方便', '把自动翻盖打开'],
  ['small_flush', 'on', '冲不干净也可以小冲一下，要不要帮你小冲？', '马桶有点脏想小冲', '小冲一下'],
  ['lid_flip', 'off', '用完记得把马桶盖合上，要不要帮你把翻盖关掉？', '马桶盖子总是开着', '把翻盖关掉'],
  ['ring_flip', 'on', '要不要帮你把翻圈打开？', '翻圈没打开', '把翻圈打开'],
  ['vanity_light', 'off', '镜柜照明一直开着费电，要不要帮你把镜柜照明关掉？', '镜柜照明一直开着太费电', '把镜柜照明关掉'],
  ['defog', 'off', '镜柜除雾一直开着费电，要不要帮你把镜柜除雾关掉？', '镜柜除雾一直开着太费电', '把镜柜除雾关掉'],
  ['bath_light', 'off', '浴霸照明太亮刺眼，要不要帮你把浴霸照明关掉？', '浴霸照明太亮了', '把浴霸照明关掉'],
  ['bath_temp', '30', '浴霸温度太高了，要不要帮你把浴霸温度调到30度？', '浴霸温度太高了', '把浴霸温度调到30度'],
  ['seat_heat', '5', '座温太高了，要不要帮你把座温调到5档？', '座温太高了', '把座温调到5档'],
  ['wash_mode', '2', '要不要帮你切换到妇洗模式？', '想换妇洗', '用妇洗模式'],
];
for (const [cmd, value, msg, userText, confirm] of generalized) {
  const v = ds(mkSuggest(cmd, value, msg), { userText });
  assert.equal(v.accept, true, cmd + '/' + value + ' 应接受: ' + v.reason);
  assert.equal(v.feature, cmd);
  assert.equal(v.confirmText, confirm);
}
assert.equal(ds(mkSuggest('auto_flush', 'off', '要不要帮你把离座智感冲水关掉？'), { userText: '自动冲水太频繁了怎么办' }).reason, 'cmd-not-allowed');
assert.equal(ds(mkSuggest('watering', 'off', '要不要帮你把大冲关掉？'), { userText: '马桶冲水太慢了' }).reason, 'value-not-allowed');
assert.equal(ds(mkSuggest('auto_lid', 'toggle', '要不要帮你把自动翻盖切换一下？'), { userText: '自动翻盖太灵敏' }).reason, 'value-not-allowed');
assert.equal(ds(mkSuggest('auto_lid', 'off', '要不要帮你把暖风关掉？'), { userText: '暖风太热了' }).reason, 'function-mismatch');
assert.equal(ds(mkSuggest('auto_lid', 'off', '要不要帮你把自动翻盖关掉？'), { userText: '暖风太热了' }).reason, 'feature-user-mismatch');
assert.equal(ds(mkSuggest('auto_lid', 'off', '说明书未记载其他调整方法。要不要帮你把自动翻盖关掉？'), { userText: '自动冲水太频繁了怎么办' }).reason, 'unsupported-target');
// “定时提醒/定时”作为建议里的附带提醒语，不应把正确的进水建议卡拦掉；真正抱怨定时功能仍要拦。
assert.equal(ds(mkSuggest('water_in', 'off', '建议检查是否开启了自动补水或设置定时提醒。要不要帮你把浴缸进水关掉？'), { userText: '浴缸进水老是忘关，水都溢出来了' }).accept, true);
assert.equal(ds(mkSuggest('warm_air', 'off', '要不要帮你把暖风关掉？'), { userText: '每天定时开暖风太费电了' }).reason, 'unsupported-target');
// “暖风温度”里不含“风温”表外对象；暖风太热的正确建议不能被误拦。
assert.equal(ds(mkSuggest('warm_air', 'off', '暖风温度确实有点高，要不要帮你把暖风关掉？'), { userText: '暖风太热了' }).accept, true);
assert.equal(ds(mkSuggest('warm_air', 'off', '风温太高了，要不要帮你把暖风关掉？'), { userText: '风温太高了' }).reason, 'unsupported-target');
// 冲水取值同义词（large_flush/大冲/小冲等）归一成 on；问句推荐小冲但指令是大冲要拒绝。
assert.equal(ds(mkSuggest('watering', 'large_flush', '小冲效果有限，要不要帮你把冲水模式改成大冲？'), { userText: '小冲每次都冲不干净' }).accept, true);
assert.equal(ds(mkSuggest('watering', 'on', '建议调大冲力试试，要不要帮你把座便器调到小冲？'), { userText: '马桶大冲老冲不干净' }).reason, 'feature-user-mismatch');
assert.equal(ds(mkSuggest('small_flush', 'on', '要不要帮你把座便器调成大冲？'), { userText: '马桶有点脏想小冲' }).reason, 'function-mismatch');
assert.equal(ds(mkSuggest('night_light', 'off', '要不要帮你把夜灯关掉？'), { userText: '座温不太热怎么办' }).reason, 'feature-user-mismatch');
assert.equal(ds(mkSuggest('night_light', 'off', '要不要帮你把夜灯关掉？'), { userText: '除臭一直开着太费电' }).reason, 'unsupported-target');
assert.equal(ds(mkSuggest('night_light', 'off', '要不要帮你把夜灯关掉？'), { userText: '夜灯亮度怎么调' }).reason, 'unsupported-target');
assert.equal(ds(mkSuggest('auto_lid', 'off', '是不是离座感应太灵敏了？要不要帮你把自动翻盖关掉？'), { userText: '马桶总是自动翻盖怎么办？' }).accept, true);
assert.equal(ds(mkSuggest('auto_lid', 'off', '要不要帮你把自动翻盖或者脚触感应关掉？'), { userText: '自动冲水太频繁了怎么办' }).reason, 'ambiguous');
assert.equal(ds(mkSuggest('night_light', 'off', '要把夜灯关掉吗？这样就不会影响您睡觉了。'), { userText: '马桶夜灯一直亮着，睡觉都不舒服' }).accept, true);
assert.equal(ds(suggest, { userText: '自动翻盖怎么关闭' }).reason, 'method-question');
assert.equal(ds(mkSuggest('auto_lid', 'off', '在箭牌App里设置自动翻盖功能。'), { userText: '自动翻盖怎么关' }).reason, 'method-question');
assert.equal(ds(mkSuggest('auto_lid', 'off', '在箭牌App里设置自动翻盖功能。'), { userText: '自动翻盖老是自己开' }).reason, 'no-question');
assert.equal(ds(mkSuggest('auto_lid', 'off', '已为您关闭自动翻盖，要不要帮你再检查？'), { userText: '自动翻盖太灵敏了' }).reason, 'claimed-done');
assert.equal(ds(mkSuggest('auto_lid', 'off', '翻盖动静太大影响睡眠。'), { userText: '翻盖动静太大', answerText: '翻盖动静太大影响睡眠，要不要帮你把自动翻盖关掉？' }).accept, true);
// 原话同时出现“脚”和“翻盖”时，建议脚触感应不能被当成张冠李戴；建议自动翻盖也不能无视脚部动作。
assert.equal(ds(mkSuggest('kicking', 'off', '脚触感应太灵敏了，要不要帮你把脚触感应关掉？'), { userText: '脚还没碰到呢就自己翻盖，太灵敏了' }).accept, true);
assert.equal(ds(mkSuggest('kicking', 'off', '脚触感应太灵敏了，要不要帮你把脚触感应关掉？'), { userText: '用脚扫一下就乱翻盖，老误触发' }).accept, true);
assert.equal(ds(mkSuggest('auto_closing', 'off', '自动翻盖太灵敏了，要不要帮你把自动翻盖关掉？'), { userText: '脚感太灵敏了，走过去就翻盖' }).reason, 'feature-user-mismatch');
// tag.message 误写成用户原话时，正文里的问句仍然可以承担建议卡话术；大冲/小冲可互为替代建议。
const smallFlushComplaint = mkSuggest('watering', 'on', '小冲每次都冲不干净，真麻烦', {});
const sf = ds(smallFlushComplaint, { userText: '小冲每次都冲不干净，真麻烦', answerText: '小冲力度可能不够，要不要帮你把马桶调成大冲试试？' });
assert.equal(sf.accept, true);
assert.equal(sf.feature, 'watering');
assert.equal(sf.question, '小冲力度可能不够，要不要帮你把马桶调成大冲试试？');

// 5) deviceRepair 兜底：用户在说自家设备故障/要报修；问故障代号、型号、说明书知识时不弹卡。
for (const text of ['马桶不冲水了', '座圈不加热了', '马桶操作没反应了', '马桶坏了', '我要报修', '帮我报修', '马桶冲不了水了', '座圈一直不热，是不是坏了', '按了按钮没任何反应', '马桶好像出故障了', '夜灯不亮了', '马桶一直滴滴报警响个不停']) {
  assert.equal(decideRepair(parsedText.tag, { userText: text }).accept, true, '应接受报修：' + text);
}
for (const text of ['AKB1357显示E8是什么故障', 'E8故障代码代表什么', 'AKB1357显示E8是什么意思', '法恩莎FLM0814夜灯不亮先查哪里', '自动翻盖怎么关', 'E8是什么', '怎么报修', '箭牌马桶保修期几年']) {
  assert.equal(decideRepair(parsedText.tag, { userText: text }).accept, false, '不应弹报修卡：' + text);
}
assert.equal(decideRepair(parsedText.tag, { userText: '怎么报修' }).reason, 'method-question');
assert.equal(decideRepair(parsedText.tag, { userText: '马桶坏了，帮我报修一下' }).accept, true);
assert.equal(decideRepair({ type: 'suggestControl', message: 'x' }, { userText: '马桶坏了' }).accept, false);
// 负数不能被抽成正数档位（模型把“十一档”误填 -1 时应按越界拒绝，而不是当成 1 档执行）。
const seatSpec = commandForFeature('seat_heat', scenario.commands);
assert.equal(normalizeParamValue(seatSpec, 'gear', '-1', '把座温调到十一档'), '-1');
assert.notEqual(normalizeParamValue(seatSpec, 'gear', '-1', '把座温调到十一档'), '1');
assert.equal(normalizeParamValue(seatSpec, 'gear', '十一档', ''), '十一档');
assert.equal(normalizeParamValue(seatSpec, 'gear', '五档', ''), '5');

// 6) 卡片生成：建议卡（全功能）/维修服务卡；未过兜底的不出卡。
const suggestCard = cardsFromTag(suggestRaw, { scenario, userText: '马桶总是自动翻盖怎么办' });
assert.equal(suggestCard.cards.length, 1);
assert.equal(suggestCard.cards[0].event, 'demo.suggest');
assert.equal(suggestCard.cards[0].data.confirmText, '把自动翻盖关掉');
assert.equal(suggestCard.cards[0].data.feature, 'auto_closing');
assert.equal(suggestCard.cards[0].data.title, '要不要帮你关掉？');
assert.equal(suggestCard.audit.decision, 'ALLOW');
const warmCard = cardsFromTag(mkSuggest('warm_air', 'off', '浴霸暖风一直开着太费电，要不要帮你把浴霸暖风关掉？'), { scenario, userText: '浴霸暖风一直开着太费电' });
assert.equal(warmCard.cards[0].event, 'demo.suggest');
assert.equal(warmCard.cards[0].data.confirmText, '把浴霸暖风关掉');
const waterCard = cardsFromTag(mkSuggest('watering', 'on', '马桶冲水没冲干净，要不要帮你大冲一下？'), { scenario, userText: '马桶冲水没冲干净' });
assert.equal(waterCard.cards[0].data.title, '要不要帮你冲一下？');
assert.equal(waterCard.cards[0].data.confirmText, '大冲一下');
const repairCard = cardsFromTag(parsedText.tag, { scenario, userText: '马桶不冲水了' });
assert.equal(repairCard.cards.length, 1);
assert.equal(repairCard.cards[0].event, 'demo.repair');
assert.equal(repairCard.cards[0].data.title, '维修服务');
assert.equal(repairCard.cards[0].data.deeplink, scenario.repair.deeplink.report);
// 卡片话术用配置里的标准句，不沿用模型 tag.message（模型常写成「好的，已为您提交报修申请。」）。
assert.equal(repairCard.cards[0].data.say, scenario.repair.report.say);
assert.equal(repairCard.cards[0].data.message, scenario.repair.report.say);
const claimedRepair = cardsFromTag('{"XCUSTOM":{"type":"deviceRepair","message":"好的，已为您提交报修申请。"}}', { scenario, userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
assert.equal(claimedRepair.cards.length, 1);
assert.equal(claimedRepair.cards[0].data.say, scenario.repair.report.say);
assert.equal(/已为您提交|已提交/.test(claimedRepair.cards[0].data.say), false);
const rejected = cardsFromTag(parsedText.tag, { scenario, userText: 'AKB1357显示E8是什么故障' });
assert.equal(rejected.cards.length, 0);
assert.equal(rejected.audit.decision, 'IGNORED');
assert.equal(rejected.audit.reason, 'knowledge-question');
assert.equal(cardsFromTag('not json', { scenario, userText: '马桶坏了' }).cards.length, 0);

console.log(JSON.stringify({
  result: 'PASS',
  checks: [
    'TAG_MSG 帧分类为 tag',
    '新格式与旧版 suggest_control 别名解析并统一映射为语义 feature',
    '正文内嵌标签 JSON 可摘除并提取',
    'suggestControl 白名单=指令表全部功能（含暖风/润瓷/冲水/电源/进水/开关值 on）',
    'suggestControl 取值/功能一致/张冠李戴/表外对象/方法问句/询问句/已完成话术兜底',
    'deviceRepair 正例接受、E8 与型号知识问句拒绝',
    '卡片生成：demo.suggest（全功能）/ demo.repair（维修服务）',
    '兜底拒绝时不出卡',
  ],
}, null, 2));

// 7) HTTP 层：/api/config 暴露 rag/tags 状态；/api/tag 出卡与去重；/api/frame 摘掉正文里的标签 JSON 并兜底出卡。
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const httpCases = [];
async function freePort() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
const port = await freePort();
const iotPort = await freePort();
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'arrow-tags-http-'));
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  env: {
    ...process.env, PORT: String(port), IOT_PORT: String(iotPort), IOT_MODE: 'mock',
    IOT_TOKEN: 'local-validation-token', DEVICE_ROUTE: 'cloud', DEVICE_SINGLE: 'auto',
    IOT_FIXTURE_FILE: 'config/fixtures/devices.validation-multi.json', STATE_DIR: temp,
    ARROW_ALLOW_NO_ENV: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let childOut = '';
child.stdout.on('data', (d) => { childOut += d; });
const deadline = Date.now() + 8000;
while (!childOut.includes('[arrow-h5]')) {
  if (Date.now() > deadline || child.exitCode !== null) throw new Error(`服务启动失败：${childOut}`);
  await new Promise((r) => setTimeout(r, 30));
}
try {
  const base = `http://127.0.0.1:${port}`;
  const get = async (route) => (await fetch(base + route)).json();
  const post = async (route, body) => {
    const res = await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const cfg = await get('/api/config');
  assert.equal(cfg.rag?.enabled, true);
  assert.equal(cfg.rag?.id, 'productKb');
  assert.equal(cfg.rag?.kbCount, 4);
  assert.equal(cfg.rag?.topK, 3);
  assert.equal(cfg.tags, true);

  const t1 = await post('/api/tag', { sessionId: 's-suggest', frame: `[E]:[TAG_MSG]:${suggestRaw}`, userText: '马桶总是自动翻盖怎么办' });
  assert.equal(t1.status, 200);
  assert.equal(t1.body.accepted, true);
  assert.equal(t1.body.cards[0].event, 'demo.suggest');
  assert.equal(t1.body.cards[0].data.confirmText, '把自动翻盖关掉');
  // 同一轮 [TAG_MSG] 与 [A] 内嵌标签的 message 可能存在空白差异，应按 会话+类型+cmd 去重
  const suggestVariant = suggestRaw.replace('太灵敏了，要不要', '太灵敏了， 要不要');
  const t1dup = await post('/api/tag', { sessionId: 's-suggest', frame: `[E]:[TAG_MSG]:${suggestVariant}`, userText: '马桶总是自动翻盖怎么办' });
  assert.equal(t1dup.body.duplicate, true);
  assert.equal(t1dup.body.cards.length, 0);

  const t2 = await post('/api/tag', { sessionId: 's-repair', tag: parsedText.tag, userText: '马桶不冲水了' });
  assert.equal(t2.body.accepted, true);
  assert.equal(t2.body.cards[0].event, 'demo.repair');
  assert.equal(t2.body.cards[0].data.title, '维修服务');
  assert.equal(t2.body.cards[0].data.say, scenario.repair.report.say);

  const t3 = await post('/api/tag', { sessionId: 's-e8', tag: parsedText.tag, userText: 'AKB1357显示E8是什么故障' });
  assert.equal(t3.body.accepted, false);
  assert.equal(t3.body.reason, 'knowledge-question');
  assert.equal(t3.body.cards.length, 0);

  // 报修卡 + 模型正文声称「已为您提交报修申请」：不走「这一步我还没有做」，改成卡片标准话术，只播这一句。
  const repairClaimTag = `[E]:[TAG_MSG]:${JSON.stringify({ XCUSTOM: { type: 'deviceRepair', message: '好的，已为您提交报修申请。', reason: '' } })}`;
  const r1 = await post('/api/tag', { sessionId: 's-repair-claim', frame: repairClaimTag, userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
  assert.equal(r1.body.accepted, true);
  assert.equal(r1.body.cards[0].data.say, scenario.repair.report.say);
  const r1a = await post('/api/frame', { sessionId: 's-repair-claim', frame: '[A]:好的，已为您提交报修申请。', finalText: '好的，已为您提交报修申请。', userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
  assert.equal(r1a.body.corrected, true);
  assert.equal(r1a.body.untruthful, undefined);
  assert.equal(r1a.body.say, scenario.repair.report.say);
  assert.equal(r1a.body.parsed.text, scenario.repair.report.say);
  // 同一轮内嵌标签 + 声称已完成：卡片不能丢，正文同样以卡片话术为准。
  const inlineRepair = '好的，已为您提交报修申请。\n{"XCUSTOM":{"type":"deviceRepair","message":"好的，已为您提交报修申请。"}}';
  const r2 = await post('/api/frame', { sessionId: 's-repair-inline', frame: `[A]:${inlineRepair}`, finalText: inlineRepair, userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
  assert.equal(r2.body.corrected, true);
  assert.equal(r2.body.say, scenario.repair.report.say);
  assert.equal(r2.body.cards.length, 1);
  assert.equal(r2.body.cards[0].event, 'demo.repair');
  assert.equal(r2.body.cards[0].data.say, scenario.repair.report.say);
  // 标签帧晚于 [A] 最终帧到达：不等满 1.5 秒，卡片一到就按卡片话术返回。
  const slowStart = Date.now();
  const waiting = post('/api/frame', { sessionId: 's-repair-race', frame: '[A]:好的，已为您提交报修申请。', finalText: '好的，已为您提交报修申请。', userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
  await new Promise((resolve) => setTimeout(resolve, 120));
  await post('/api/tag', { sessionId: 's-repair-race', frame: repairClaimTag, userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
  const r3 = await waiting;
  assert.equal(r3.body.corrected, true);
  assert.equal(r3.body.say, scenario.repair.report.say);
  assert.ok(Date.now() - slowStart < 1200, '卡片到达后应立即返回，不白等 1.5 秒');

  // 没有任何卡片、也没调函数却声称已完成：仍走真实性兜底，小冲/报修给专用话术。
  const u1 = await post('/api/frame', { sessionId: 's-untruthful-xiaochong', frame: '[A]:已为您执行小冲指令。', finalText: '已为您执行小冲指令。', userText: '帮我打开马桶小冲。' });
  assert.equal(u1.body.untruthful, true);
  assert.equal(u1.body.say, '这一步我还没有做。想小冲的话，直接对我说“马桶小冲一下”就行。');
  const u2 = await post('/api/frame', { sessionId: 's-untruthful-repair', frame: '[A]:好的，已为您提交报修申请。', finalText: '好的，已为您提交报修申请。', userText: '马桶好像有点坏了，你可以帮我报修一下吗？' });
  assert.equal(u2.body.untruthful, true);
  assert.equal(u2.body.say, '报修需要你在箭牌 App 的报修页填写设备和问题，我这边没有提交工单。');

  // [A] 正文内嵌标签：正文只留给人看的文本，卡片走兜底（没有单独 TAG_MSG 帧时也能出卡）。
  // 建议卡的问题与正文逐字一致时，正文留空，只显示卡片，不再画重复气泡。
  const inlineAnswer = '自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？\n{"XCUSTOM":{"type":"suggestControl","message":"自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}';
  const a1 = await post('/api/frame', { sessionId: 's-inline', frame: `[A]:${inlineAnswer}`, finalText: inlineAnswer, userText: '翻盖老是自己开，好烦' });
  assert.equal(a1.body.parsed.text, '');
  assert.equal(a1.body.cards.length, 1);
  assert.equal(a1.body.cards[0].event, 'demo.suggest');
  assert.equal(a1.body.cards[0].data.message, '自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？');
  // 同一轮 [A] 之后又来了同一条 TAG_MSG 帧：去重，不再弹第二张卡。
  const a2 = await post('/api/tag', { sessionId: 's-inline', frame: `[E]:[TAG_MSG]:{"XCUSTOM":{"type":"suggestControl","message":"自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}`, userText: '翻盖老是自己开，好烦' });
  assert.equal(a2.body.duplicate, true);
  assert.equal(a2.body.cards.length, 0);
  // 单独的 TAG_MSG 帧先出卡，随后 [A] 正文复述同一句问题：正文留空，避免卡片 + 气泡重复。
  const s1 = await post('/api/tag', { sessionId: 's-suggest-text', frame: `[E]:[TAG_MSG]:${suggestRaw}`, userText: '马桶总是自动翻盖怎么办' });
  assert.equal(s1.body.accepted, true);
  const s1a = await post('/api/frame', { sessionId: 's-suggest-text', frame: '[A]:可能是自动翻盖感应太灵敏了，要不要帮你把自动翻盖关掉？', finalText: '可能是自动翻盖感应太灵敏了，要不要帮你把自动翻盖关掉？', userText: '马桶总是自动翻盖怎么办' });
  assert.equal(s1a.body.parsed.text, '');
  httpCases.push(
    'HTTP /api/config 暴露 rag/tags 状态',
    'HTTP /api/tag 出卡、去重、兜底拒绝；报修卡话术不沿用模型声称已提交的 message',
    'HTTP /api/frame 摘除正文标签 JSON 并兜底出卡；建议卡与正文同句时正文留空不重复渲染',
    'HTTP 报修轮：正文声称已完成改为卡片标准话术（corrected），内嵌标签不丢卡，标签晚到立即唤醒',
    'HTTP 无卡片无函数却声称已完成仍走 untruthful，小冲/报修给专用话术',
  );
} finally {
  child.kill('SIGTERM');
  await once(child, 'exit').catch(() => {});
}

console.log(JSON.stringify({ result: 'PASS', httpCases }, null, 2));
