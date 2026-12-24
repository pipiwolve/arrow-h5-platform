// 验证标签消息（XCUSTOM / TAG_MSG）的解析、兜底与卡片生成，以及标签帧分类。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classifyFrame } from './frames.mjs';
import {
  cardsFromTag, decideRepair, decideSuggest, normalizeTag, parseTag, parseTagText, stripTagJson,
} from './tags.mjs';

const scenario = JSON.parse(fs.readFileSync(new URL('../config/scenario.json', import.meta.url), 'utf8'));

// 1) 帧分类：标签帧不再落入普通 event。
const tagFrame = '[E]:[TAG_MSG]:{"XCUSTOM":{"type":"deviceRepair","message":"马桶不冲水了可能坏了。"}}';
const cls = classifyFrame(tagFrame);
assert.equal(cls.kind, 'tag');
assert.equal(JSON.parse(cls.text).XCUSTOM.type, 'deviceRepair');

// 2) 解析新格式与旧版 suggest_control 别名。
const suggestRaw = '{"XCUSTOM":{"type":"suggestControl","message":"可能是自动翻盖感应太灵敏了，要不要帮你把自动翻盖关掉？","reason":"用户嫌翻盖太频繁","control":{"categoryCode":"01","device":"坐便器","cmd":"auto_lid","param":"switch","value":"off","functionName":"自动翻盖","successMsg":"已为您关闭自动翻盖"}}}';
const suggest = parseTag(suggestRaw);
assert.equal(suggest.type, 'suggestControl');
assert.equal(suggest.control.cmd, 'auto_lid');
assert.equal(suggest.control.value, 'off');
assert.equal(suggest.control.feature, 'auto_closing');
const legacy = normalizeTag({ XCUSTOM: { suggest_control: { device: '坐便器', action: 'kick_sensor', value: 'off', reason: '太灵敏' } } });
assert.equal(legacy.type, 'suggestControl');
assert.equal(legacy.control.cmd, 'kick_sensor');
assert.equal(legacy.control.feature, 'kicking');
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

// 4) suggestControl 兜底：白名单 + value=off + 功能一致 + 非方法问句 + 确实在询问 + 没有声称已完成。
const s1 = decideSuggest(suggest, { userText: '马桶总是自动翻盖怎么办' });
assert.equal(s1.accept, true);
assert.equal(s1.feature, 'auto_closing');
assert.equal(s1.confirmText, '把自动翻盖关掉');
const kickTag = parseTag('{"XCUSTOM":{"type":"suggestControl","message":"脚感太灵敏容易误触发，要不要帮你把脚触功能关掉？","control":{"cmd":"kick_sensor","value":"off","functionName":"脚触感应"}}}');
assert.equal(decideSuggest(kickTag, { userText: '脚一靠近就乱触发' }).accept, true);
const lightTag = parseTag('{"XCUSTOM":{"type":"suggestControl","message":"夜灯太亮确实刺眼，要不要帮你把夜灯关掉？","control":{"cmd":"night_light","value":"off","functionName":"夜灯"}}}');
assert.equal(decideSuggest(lightTag, { userText: '晚上那灯亮得晃眼' }).feature, 'night_light');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"要不要帮你把离座智感冲水关掉？","control":{"cmd":"auto_flush","value":"off","functionName":"离座智感冲水"}}}'), { userText: '自动冲水太频繁了怎么办' }).reason, 'cmd-not-allowed');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"要不要帮你把自动翻盖打开？","control":{"cmd":"auto_lid","value":"on","functionName":"自动翻盖"}}}'), { userText: '自动翻盖一直开着' }).reason, 'value-not-off');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"要不要帮你把暖风关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"暖风"}}}'), { userText: '暖风太热了' }).reason, 'function-mismatch');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"说明书未记载其他调整方法。要不要帮你把自动翻盖关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '自动冲水太频繁了怎么办' }).reason, 'unsupported-target');
assert.equal(decideSuggest(suggest, { userText: '暖风太热了' }).reason, 'unsupported-target');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"是不是离座感应太灵敏了？要不要帮你把自动翻盖关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '马桶总是自动翻盖怎么办？' }).accept, true);
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"要不要帮你把自动翻盖或者脚触感应关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '自动冲水太频繁了怎么办' }).reason, 'ambiguous');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"要把夜灯关掉吗？这样就不会影响您睡觉了。","control":{"cmd":"night_light","value":"off","functionName":"夜灯"}}}'), { userText: '马桶夜灯一直亮着，睡觉都不舒服' }).accept, true);
assert.equal(decideSuggest(suggest, { userText: '自动翻盖怎么关闭' }).reason, 'method-question');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"在箭牌App里设置自动翻盖功能。","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '自动翻盖怎么关' }).reason, 'method-question');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"在箭牌App里设置自动翻盖功能。","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '自动翻盖老是自己开' }).reason, 'no-question');
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"已为您关闭自动翻盖，要不要帮你再检查？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '自动翻盖太灵敏了' }).reason, 'claimed-done');
// 最终回答在正文里补了询问句、标签 message 只是陈述时，用正文做询问兜底。
assert.equal(decideSuggest(parseTag('{"XCUSTOM":{"type":"suggestControl","message":"翻盖动静太大影响睡眠。","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}'), { userText: '翻盖动静太大', answerText: '翻盖动静太大影响睡眠，要不要帮你把自动翻盖关掉？' }).accept, true);

// 5) deviceRepair 兜底：用户在说自家设备故障/要报修；问故障代号、型号、说明书知识时不弹卡。
for (const text of ['马桶不冲水了', '座圈不加热了', '马桶操作没反应了', '马桶坏了', '我要报修', '帮我报修', '马桶冲不了水了', '座圈一直不热，是不是坏了', '按了按钮没任何反应', '马桶好像出故障了']) {
  assert.equal(decideRepair(parsedText.tag, { userText: text }).accept, true, `应接受报修：${text}`);
}
for (const text of ['AKB1357显示E8是什么故障', 'E8故障代码代表什么', 'AKB1357显示E8是什么意思', '法恩莎FLM0814夜灯不亮先查哪里', '自动翻盖怎么关', 'E8是什么']) {
  assert.equal(decideRepair(parsedText.tag, { userText: text }).accept, false, `不应弹报修卡：${text}`);
}
assert.equal(decideRepair({ type: 'suggestControl', message: 'x' }, { userText: '马桶坏了' }).accept, false);

// 6) 卡片生成：建议卡 + 维修服务卡；未过兜底的不出卡。
const suggestCard = cardsFromTag(suggestRaw, { scenario, userText: '马桶总是自动翻盖怎么办' });
assert.equal(suggestCard.cards.length, 1);
assert.equal(suggestCard.cards[0].event, 'demo.suggest');
assert.equal(suggestCard.cards[0].data.confirmText, '把自动翻盖关掉');
assert.equal(suggestCard.cards[0].data.feature, 'auto_closing');
assert.equal(suggestCard.audit.decision, 'ALLOW');
const repairCard = cardsFromTag(parsedText.tag, { scenario, userText: '马桶不冲水了' });
assert.equal(repairCard.cards.length, 1);
assert.equal(repairCard.cards[0].event, 'demo.repair');
assert.equal(repairCard.cards[0].data.title, '维修服务');
assert.equal(repairCard.cards[0].data.deeplink, scenario.repair.deeplink.report);
const rejected = cardsFromTag(parsedText.tag, { scenario, userText: 'AKB1357显示E8是什么故障' });
assert.equal(rejected.cards.length, 0);
assert.equal(rejected.audit.decision, 'IGNORED');
assert.equal(rejected.audit.reason, 'knowledge-question');
assert.equal(cardsFromTag('not json', { scenario, userText: '马桶坏了' }).cards.length, 0);

console.log(JSON.stringify({
  result: 'PASS',
  checks: [
    'TAG_MSG 帧分类为 tag',
    '新格式与旧版 suggest_control 别名解析一致',
    '正文内嵌标签 JSON 可摘除并提取',
    'suggestControl 白名单/value/功能一致/方法问句/询问句/已完成话术兜底',
    'deviceRepair 正例接受、E8 与型号知识问句拒绝',
    '卡片生成：demo.suggest / demo.repair（维修服务）',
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

  const t3 = await post('/api/tag', { sessionId: 's-e8', tag: parsedText.tag, userText: 'AKB1357显示E8是什么故障' });
  assert.equal(t3.body.accepted, false);
  assert.equal(t3.body.reason, 'knowledge-question');
  assert.equal(t3.body.cards.length, 0);

  // [A] 正文内嵌标签：正文只留给人看的文本，卡片走兜底（没有单独 TAG_MSG 帧时也能出卡）。
  const inlineAnswer = '自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？\n{"XCUSTOM":{"type":"suggestControl","message":"自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}';
  const a1 = await post('/api/frame', { sessionId: 's-inline', frame: `[A]:${inlineAnswer}`, finalText: inlineAnswer, userText: '翻盖老是自己开，好烦' });
  assert.equal(a1.body.parsed.text, '自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？');
  assert.equal(a1.body.cards.length, 1);
  assert.equal(a1.body.cards[0].event, 'demo.suggest');
  // 同一轮 [A] 之后又来了同一条 TAG_MSG 帧：去重，不再弹第二张卡。
  const a2 = await post('/api/tag', { sessionId: 's-inline', frame: `[E]:[TAG_MSG]:{"XCUSTOM":{"type":"suggestControl","message":"自动翻盖太灵敏确实不方便，要不要帮你把自动翻盖关掉？","control":{"cmd":"auto_lid","value":"off","functionName":"自动翻盖"}}}`, userText: '翻盖老是自己开，好烦' });
  assert.equal(a2.body.duplicate, true);
  assert.equal(a2.body.cards.length, 0);
  httpCases.push('HTTP /api/config 暴露 rag/tags', 'HTTP /api/tag 出卡、去重、兜底拒绝', 'HTTP /api/frame 摘除正文标签 JSON 并兜底出卡');
} finally {
  child.kill('SIGTERM');
  await once(child, 'exit').catch(() => {});
}

console.log(JSON.stringify({ result: 'PASS', httpCases }, null, 2));
