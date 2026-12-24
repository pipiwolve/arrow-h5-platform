// 标签消息 H5 演示版：基于官方新 H5 demo（brtc_agent.html）的最小改动。
// 相对官方 demo 只改 4 处：
//   1) onmessage 的 [E] 分支识别 [E]:[TAG_MSG]，先暂存标签；
//   2) [A] 显示前截掉 {"XCUSTOM"... 标签 JSON（中间帧与最终帧两处）；
//   3) 最终 [A] 到达后，对暂存的标签做「App 侧兜底」：action 必须在白名单（auto_lid / kick_sensor / night_light）内，且回答正文含询问句（要不要/需要帮/是否要），才弹确认卡片；
//   4) 卡片点「确认」后发送一条普通文字指令（[T]:把××关掉），走业务侧原有控制链路；「忽略」则关闭卡片。
// 用法: node patch-h5-tag.mjs <officialDir> <outDir>
import fs from 'node:fs';
import path from 'node:path';

const [, , inDir, outDir] = process.argv;
if (!inDir || !outDir) { console.error('usage: node patch-h5-tag.mjs <officialDir> <outDir>'); process.exit(1); }
fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });
for (const f of ['agent.js', 'agent.css']) fs.copyFileSync(path.join(inDir, f), path.join(outDir, f));
for (const f of fs.readdirSync(path.join(inDir, 'icons'))) fs.copyFileSync(path.join(inDir, 'icons', f), path.join(outDir, 'icons', f));

let html = fs.readFileSync(path.join(inDir, 'brtc_agent.html'), 'utf8').replace(/\r\n/g, '\n');

// 1) 样式 + 标签解析脚本注入到 </head> 前
const helper = `<style>
/* 标签消息确认卡片（演示用） */
#tag-cards{position:fixed;right:16px;top:80px;width:300px;z-index:9999;display:flex;flex-direction:column;gap:10px}
.tag-card{background:#fff;border:1px solid #d0d7de;border-left:4px solid #1a6fd4;border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.12);padding:12px 14px;font-size:13px;line-height:1.6;color:#1f2328}
.tag-card .tc-title{font-weight:700;margin-bottom:4px}
.tag-card .tc-json{font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#57606a;word-break:break-all;margin:6px 0}
.tag-card .tc-btns{display:flex;gap:8px;margin-top:8px}
.tag-card button{border:0;border-radius:4px;padding:5px 12px;font-size:12px;cursor:pointer}
.tag-card .tc-ok{background:#1a6fd4;color:#fff}
.tag-card .tc-no{background:#eef1f4;color:#1f2328}
</style>
<script>
// ===== 标签消息 [E]:[TAG_MSG] 解析（演示用） =====
var gTagPending = [];   // 已收到、等最终 [A] 到达后再决定是否弹卡片的标签
var gTagCards = [];     // 已弹出卡片的记录（调试/演示用）
var gLastFinalAnswer = null;   // 最近一条最终 [A] 的正文（已截掉标签 JSON）
var gFlushTimer = null;
var TAG_ALLOWED_ACTIONS = { auto_lid: '自动翻盖', kick_sensor: '脚触感应', night_light: '夜灯' };
function stripTagFromAnswer(text) {
    // 最终 [A] 文本帧里仍带着与 [E]:[TAG_MSG] 相同的 JSON：截掉从 {"XCUSTOM" 开始的部分
    if (!text) return text;
    var i = text.indexOf('{"XCUSTOM"');
    if (i < 0) i = text.indexOf('{ "XCUSTOM"');
    if (i < 0) return text;
    return text.slice(0, i).replace(/[\\s\\u00a0]+$/, '');
}
function handleTagMsg(data) {
    // data 形如：[E]:[TAG_MSG]:{"XCUSTOM": {...}}
    var prefix = '[E]:[TAG_MSG]:';
    var raw = data.indexOf(prefix) === 0 ? data.slice(prefix.length) : data.slice(data.indexOf('{'));
    var obj = null;
    try { obj = JSON.parse(raw); } catch (e) { console.warn('TAG_MSG JSON parse fail', e); }
    var info = obj && obj.XCUSTOM && obj.XCUSTOM.suggest_control ? obj.XCUSTOM.suggest_control : null;
    console.log('[TAG_MSG] raw=' + raw + ' parsed=' + JSON.stringify(info));
    gTagPending.push({ raw: raw, info: info });
    // 标签与最终 [A] 的到达顺序不固定：若最终 [A] 已先到，稍等片刻后合并判定
    if (gLastFinalAnswer !== null) scheduleTagFlush(150);
}
function scheduleTagFlush(delay) {
    if (gFlushTimer) clearTimeout(gFlushTimer);
    gFlushTimer = setTimeout(function () { gFlushTimer = null; flushTagCards(gLastFinalAnswer); }, delay);
}
// 最终 [A] 到达后调用（延迟一点，等可能晚到的 [E]:[TAG_MSG]）：对暂存标签做 App 侧兜底，再决定是否弹卡片
function onFinalAnswer(text) { gLastFinalAnswer = text; scheduleTagFlush(600); }
function flushTagCards(answerText) {
    if (!gTagPending.length) return;
    var pending = gTagPending; gTagPending = [];
    var ask = /要不要|需要帮|是否要|要我帮|需要我帮/.test(answerText || '');
    for (var i = 0; i < pending.length; i++) {
        var t = pending[i], info = t.info;
        // 兜底 1：action 必须在白名单内（模型偶尔会发明表外 action，一律不弹卡片）
        if (!info || !TAG_ALLOWED_ACTIONS[info.action]) { console.log('[TAG_MSG] ignored: action not allowed: ' + (info && info.action)); continue; }
        // 兜底 2：回答正文必须是询问语气（没有询问句就不像在问用户要不要，不弹卡片）
        if (!ask) { console.log('[TAG_MSG] ignored: answer has no confirmation question'); continue; }
        gTagCards.push(t);
        renderTagCard(t.raw, info);
    }
}
function renderTagCard(raw, info) {
    var box = document.getElementById('tag-cards');
    if (!box) { box = document.createElement('div'); box.id = 'tag-cards'; document.body.appendChild(box); }
    var card = document.createElement('div');
    card.className = 'tag-card';
    var title = document.createElement('div'); title.className = 'tc-title';
    var json = document.createElement('div'); json.className = 'tc-json'; json.textContent = raw;
    var btns = document.createElement('div'); btns.className = 'tc-btns';
    var label = TAG_ALLOWED_ACTIONS[info.action];
    title.textContent = '推测意图（标签消息，仅建议）：把' + label + (info.value === 'off' ? '关掉' : '打开') + '？';
    var ok = document.createElement('button'); ok.className = 'tc-ok'; ok.textContent = '确认，帮我关掉（演示）';
    var no = document.createElement('button'); no.className = 'tc-no'; no.textContent = '忽略';
    ok.onclick = function () {
        // 用户确认后：发送一条明确的文字指令，走业务侧原有的控制链路（本演示只发 [T]: 文本）
        var cmd = '把' + label + '关掉';
        Agent.sendMessageToUser('[T]:' + cmd);
        ok.disabled = true; no.disabled = true; ok.textContent = '已确认：' + cmd;
    };
    no.onclick = function () { card.remove(); };
    btns.appendChild(ok); btns.appendChild(no);
    card.appendChild(title); card.appendChild(json); card.appendChild(btns);
    box.appendChild(card);
}
</script>
</head>`;
if (!html.includes('</head>')) throw new Error('no </head>');
html = html.replace('</head>', helper);

// 2) onmessage 的 [E] 分支：识别 TAG_MSG
const eAnchor = "                if (msg.data.startsWith('[E]')) {\n                    // Event messages\n";
if (!html.includes(eAnchor)) throw new Error('E anchor not found');
html = html.replace(eAnchor, eAnchor + "                    if (msg.data.startsWith('[E]:[TAG_MSG]')) {\n                        handleTagMsg(msg.data);\n                        return;\n                    }\n");

// 3) [A] 显示前截掉标签 JSON：中间帧与最终帧两处；最终帧显示后 flushTagCards
const a1 = "                        showMsg = msg.data.replaceAll('[A]:[M]:', '')  + '...';";
if (!html.includes(a1)) throw new Error('A-M anchor not found');
html = html.replace(a1, a1.replace("msg.data.replaceAll('[A]:[M]:', '')", "stripTagFromAnswer(msg.data.replaceAll('[A]:[M]:', ''))"));
const a2 = "                        showMsg = msg.data.replaceAll('[A]:', '');";
if (!html.includes(a2)) throw new Error('A anchor not found');
html = html.replace(a2, "                        showMsg = stripTagFromAnswer(msg.data.replaceAll('[A]:', ''));\n                        onFinalAnswer(showMsg);");
// 新一轮提问 / 新的中间帧开始时清掉上一轮的最终回答与残留标签，避免标签早于最终 [A] 到达时拿上一轮回答做判定
const qReset = "                } else if (rawMsg.startsWith('[Q]:')) {\n                    gLastQuestionDOM = null;";
if (!html.includes(qReset)) throw new Error('Q reset anchor not found');
html = html.replace(qReset, "                } else if (rawMsg.startsWith('[Q]:')) {\n                    gLastQuestionDOM = null;\n                    gLastFinalAnswer = null; gTagPending = [];");
const mReset = "                    if (msg.data.startsWith('[A]:[M]')) {\n                        showMsg = stripTagFromAnswer(msg.data.replaceAll('[A]:[M]:', ''))  + '...';";
if (!html.includes(mReset)) throw new Error('A-M reset anchor not found');
html = html.replace(mReset, "                    if (msg.data.startsWith('[A]:[M]')) {\n                        gLastFinalAnswer = null;\n                        showMsg = stripTagFromAnswer(msg.data.replaceAll('[A]:[M]:', ''))  + '...';");

fs.writeFileSync(path.join(outDir, 'brtc_agent.html'), html, 'utf8');
console.log('patched H5 ->', outDir, 'bytes', Buffer.byteLength(html), '| handleTagMsg:', html.includes('handleTagMsg(msg.data)'), '| strip:', html.includes('stripTagFromAnswer(msg.data'), '| flush:', html.includes('onFinalAnswer(showMsg)'));
