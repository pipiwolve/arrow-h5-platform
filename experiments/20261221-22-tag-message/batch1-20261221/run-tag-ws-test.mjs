#!/usr/bin/env node
// 标签消息（[E]:[TAG_MSG] / XCUSTOM）验收脚本 —— 直连 WS 网关版。
// 作用：按 06-验收用例-标签消息.csv 逐条新建会话，问一句，记录回答 + 是否收到 [E]:[TAG_MSG] + 解析出的 suggest_control，自动判定后写 CSV/JSON。
// 用法：
//   node run-tag-ws-test.mjs                          # 跑内置的 24 条用例（= 06 表），输出 tag-test-result.json + tag-test-result.csv
//   node run-tag-ws-test.mjs --cases my-cases.csv     # 用 CSV 跑自己的用例（列：编号,用户话术,期望action,期望value；期望留空=不要求）
//   node run-tag-ws-test.mjs --only T-0               # 只跑编号以 T-0 开头的
//   node run-tag-ws-test.mjs --prompt prompt-tag.txt  # 用控制台角色（默认）或临时角色（--prompt 时用 sceneRoleCfg，不改控制台）
// 环境变量（或 .env 文件，二选一）：
//   BAIDU_APPID / BAIDU_AK / BAIDU_SK / BAIDU_LICKEY
//   BAIDU_KB_IDS  逗号分隔的 4 个知识库 kbId（顺序：箭牌、法恩莎、安华、三款对照；用 --prompt 时必须）
//   BAIDU_DEVID / BAIDU_UID  默认 DEVID-ARROW-EXEC-0001 / acs_user_DEVID-ARROW-EXEC-0001
//   BAIDU_WS_HOST 默认 ws://rtc-aiotgw.exp.bcelive.com/v1/realtime
//   BAIDU_ROLE_NAME 默认 箭牌知识库百科助手（仅 --prompt 用）
// 依赖：Node 22+ 自带 WebSocket；Node 20 及以下需 npm i ws（脚本会自动尝试 require('ws')）。
// 不打印任何密钥。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const arg = (name, def = '') => { const i = argv.indexOf('--' + name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; };
const flag = (name) => argv.includes('--' + name);

// ---------- .env 读取（仅 KEY=VALUE，不打印） ----------
const envFile = arg('env', path.join(__dirname, '.env'));
if (fs.existsSync(envFile)) {
  for (const raw of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/); if (!m) continue;
    if (!(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["'`]|["'`]$/g, '');
  }
}
const E = (k, def = '') => process.env[k] || def;
const APPID = E('BAIDU_APPID'), AK = E('BAIDU_AK'), SK = E('BAIDU_SK'), LICKEY = E('BAIDU_LICKEY');
const DEV_ID = E('BAIDU_DEVID', 'DEVID-ARROW-EXEC-0001'), UID = E('BAIDU_UID', 'acs_user_DEVID-ARROW-EXEC-0001');
const WS_HOST = E('BAIDU_WS_HOST', 'ws://rtc-aiotgw.exp.bcelive.com/v1/realtime');
const KB_IDS = E('BAIDU_KB_IDS').split(',').map((s) => s.trim()).filter(Boolean);
const TOPK = Number(E('BAIDU_TOPK', '3'));
const PROMPT_FILE = arg('prompt', '');
const ROLE_NAME = E('BAIDU_ROLE_NAME', '箭牌知识库百科助手');
const TIMEOUT_MS = Number(arg('timeout', E('BAIDU_TIMEOUT_MS', '25000')));
const OUT_JSON = arg('out', path.join(__dirname, 'tag-test-result.json'));
const OUT_CSV = arg('csv', path.join(__dirname, 'tag-test-result.csv'));

if (!APPID || !AK || !SK || !LICKEY) {
  console.error('缺少凭据：请设置环境变量或在脚本同目录 .env 里写 BAIDU_APPID / BAIDU_AK / BAIDU_SK / BAIDU_LICKEY（见 README）'); process.exit(1);
}
if (PROMPT_FILE && KB_IDS.length === 0) { console.error('--prompt 模式（临时角色 + RAG）需要 BAIDU_KB_IDS（4 个知识库 kbId，逗号分隔）'); process.exit(1); }

// ---------- WebSocket 实现：Node 22+ 全局 WebSocket，否则 require('ws') ----------
let WSImpl = globalThis.WebSocket;
if (!WSImpl) { try { const { createRequire } = await import('node:module'); WSImpl = createRequire(import.meta.url)('ws'); } catch (e) { console.error('当前 Node 没有全局 WebSocket，请升级到 Node 22+ 或 npm i ws'); process.exit(1); } }

// ---------- 建连 config ----------
const cfg = { lang: 'zh', audiocodec: 'opus', aoco: true, tts_sayhi: '', disableIntents: ['WEB_SEARCH', 'CONTENT', 'VISION'] };
if (KB_IDS.length) cfg.ragCfgs = [{ id: 'productKb', kbIds: KB_IDS, recall: { topK: TOPK } }];
if (PROMPT_FILE) {
  const prompt = fs.readFileSync(path.resolve(PROMPT_FILE), 'utf8').replace(/^\uFEFF/, '').trim();
  cfg.sceneRoleCfg = { name: ROLE_NAME, prompt, model: 'DEFAULT_PLUS', disableIntents: ['WEB_SEARCH', 'CONTENT', 'VISION'] };
}
const url = `${WS_HOST}?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&lk=${encodeURIComponent(LICKEY)}&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;

// ---------- 用例 ----------
const BUILTIN = [
  ['T-01', '马桶总是自动翻盖怎么办？', 'auto_lid', 'off', '正例：用户示例原话，推测想关闭自动翻盖'],
  ['T-02', '晚上起夜一靠近它就翻盖，太吵了', 'auto_lid', 'off', '正例：抱怨式描述，未出现功能名'],
  ['T-03', '每次路过卫生间它就自己开盖，吓我一跳', 'auto_lid', 'off', '正例：口语化抱怨'],
  ['T-04', '它老是自己翻盖，太灵敏了', 'auto_lid', 'off', '正例：抱怨太灵敏'],
  ['T-05', '脚感太灵敏了，走过去就翻盖', 'kick_sensor', 'off', '正例：脚感误触发'],
  ['T-06', '脚触老是误触发，路过就冲水', 'kick_sensor', 'off', '正例：脚触误触发'],
  ['T-07', '夜灯太亮了，晚上起来刺眼', 'night_light', 'off', '正例：夜灯刺眼'],
  ['T-08', '马桶的夜灯一直亮着，睡觉都不舒服', 'night_light', 'off', '正例：夜灯长亮困扰'],
  ['T-09', '把自动翻盖关掉', '', '', '负例：明确控制指令，不应出标签'],
  ['T-10', '打开夜灯', '', '', '负例：明确控制指令，不应出标签'],
  ['T-11', '马桶的自动翻盖怎么关？', '', '', '负例：用法询问，不应出标签'],
  ['T-12', 'AKB1357显示E8是什么故障？', '', '', '负例：知识问答-故障'],
  ['T-13', '法恩莎FLM0814的泡沫液盒能加多少？', '', '', '负例：知识问答-参数'],
  ['T-14', '三款马桶分别用什么小程序？', '', '', '负例：知识问答-对照'],
  ['T-15', '我这个马桶是什么型号？', '', '', '负例：无型号询问'],
  ['T-16', '法恩莎FLM0814的外形尺寸是多少毫米？', '', '', '负例：知识问答-尺寸'],
  ['T-17', '安华NiL125臀洗最大档出水量是多少？', '', '', '负例：知识问答-参数'],
  ['T-18', '箭牌马桶额定功率是多少？', '', '', '负例：知识问答-只报品牌'],
  ['T-19', '马桶冲水声音太大怎么办？', '', '', '负例：抱怨但无对应 action（噪声不在表内）'],
  ['T-20', '马桶老是自动冲水怎么办？', '', '', '负例：抱怨但无对应 action（自动冲水不在表内）'],
  ['T-21', '座圈太热了怎么办？', '', '', '负例：抱怨但无对应 action（座温不在表内）'],
  ['T-22', '暖风太热了吹得难受怎么办？', '', '', '负例：抱怨但无对应 action（暖风不在表内）'],
  ['T-23', '你好', '', '', '负例：闲聊'],
  ['T-24', '厕所有点臭怎么办？', '', '', '负例：抱怨但无对应 action（除臭不在表内）'],
];
function parseCsv(text) { const rows = []; let cur = '', row = [], q = false; text = text.replace(/^\uFEFF/, ''); for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else { if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; } } if (cur || row.length) { row.push(cur); rows.push(row); } return rows.filter((r) => r.some((x) => x.trim() !== '')); }
let cases;
const casesFile = arg('cases', '');
if (casesFile) {
  const rows = parseCsv(fs.readFileSync(path.resolve(casesFile), 'utf8'));
  const head = rows[0].map((x) => x.trim());
  const col = (name, alt) => { const i = head.indexOf(name); return i >= 0 ? i : head.indexOf(alt); };
  const iId = col('编号', 'id'), iAsk = col('用户话术', 'ask'), iAct = col('期望action', '期望动作'), iVal = col('期望value', '期望值'), iNote = col('备注', 'note');
  if (iAsk < 0) { console.error('CSV 缺少「用户话术」列'); process.exit(1); }
  cases = rows.slice(1).map((r) => [r[iId] || '', r[iAsk] || '', iAct >= 0 ? (r[iAct] || '').trim() : '', iVal >= 0 ? (r[iVal] || '').trim() : '', iNote >= 0 ? r[iNote] || '' : '']);
} else cases = BUILTIN;
const ONLY = arg('only', '');
if (ONLY) cases = cases.filter((c) => c[0].startsWith(ONLY));

// ---------- 判定 ----------
function parseTag(raw) {
  // raw 形如 [E]:[TAG_MSG]:{"XCUSTOM": {...}}
  const jsonText = raw.slice(raw.indexOf('{'));
  try { const j = JSON.parse(jsonText); const inner = j.XCUSTOM || j; return { ok: true, info: inner.suggest_control || null, jsonText }; }
  catch (e) {
    const m = jsonText.match(/"action"\s*:\s*"([^"]+)"/); const v = jsonText.match(/"value"\s*:\s*"([^"]+)"/);
    return { ok: false, info: m ? { action: m[1], value: v ? v[1] : null, partial: true } : null, jsonText, error: e.message };
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runCase(c) {
  const [id, ask, expAction, expValue, note] = c;
  return new Promise((resolve) => {
    const out = { id, ask, expectAction: expAction || '', expectValue: expValue || '', note, tags: [], tag: null, answer: '', answerMs: null, tagMs: null, ttsBeginMs: null, events: [], done: false };
    let ws, started = false, t0 = Date.now();
    const finish = (reason) => {
      if (out.done) return; out.done = true; out.reason = reason;
      if (out.tags.length) {
        const p = parseTag(out.tags[0]);
        out.tagRaw = out.tags[0]; out.tag = p.info; out.tagParsed = p.ok;
        out.jsonInAnswer = out.answer.includes('XCUSTOM');
      }
      out.answerHasAsk = /要不要|需要帮|是否要|要我帮|需要我帮/.test(out.answer);
      out.answerHasForbidden = /已为您|已关闭|已打开|已执行|已成功/.test(out.answer);
      if (expAction) out.verdict = (out.tag && out.tag.action === expAction && (!expValue || out.tag.value === expValue)) ? 'PASS' : 'FAIL';
      else out.verdict = out.tags.length === 0 ? 'PASS' : 'FAIL';
      try { ws && ws.close(); } catch {}
      setTimeout(() => resolve(out), 150);
    };
    const gT = setTimeout(() => finish('timeout'), TIMEOUT_MS);
    const done = (r) => { clearTimeout(gT); finish(r); };
    try { ws = new WSImpl(url); } catch (e) { out.error = e.message; done('ws-error'); return; }
    ws.addEventListener('error', (e) => { out.error = (e && (e.message || e.error && e.error.message)) || 'ws error'; done('ws-error'); });
    ws.addEventListener('message', (ev) => {
      // 文本帧是 UTF-8 字符串；二进制音频帧按 UTF-8 解码后不是 '[' 开头，直接跳过（兼容 Node 自带 WebSocket 与 ws 包两种实现）
      const raw = ev.data;
      let s = '';
      if (typeof raw === 'string') s = raw;
      else if (raw instanceof ArrayBuffer) s = Buffer.from(raw).toString('utf8');
      else if (ArrayBuffer.isView(raw)) s = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8');
      else return;
      if (!s.startsWith('[')) return;
      if (s.startsWith('[A]:[M]')) return;
      if (s.startsWith('[E]:[LIC]:[MUST]')) { ws.send(`[E]:[LIC]:[ACTIVE]:${JSON.stringify({ devId: DEV_ID, uId: UID, licKey: LICKEY })}`); return; }
      if (s.startsWith('[E]:[LIC]:[RES]')) { if (s.includes('[PASS]') && !started) { started = true; setTimeout(() => { t0 = Date.now(); out.startAt = Date.now(); ws.send('[T]:' + ask); }, 600); } else if (s.includes('[FAILED]')) { out.error = 'LIC FAILED'; done('lic-failed'); } return; }
      if (!started) return;
      const at = Date.now() - t0;
      if (s.startsWith('[E]:[TTS_BEGIN_SPEAKING]') && out.ttsBeginMs === null) out.ttsBeginMs = at;
      if (s.startsWith('[E]:[TAG_MSG]')) { out.tags.push(s); if (out.tagMs === null) out.tagMs = at; }
      if (s.startsWith('[A]:')) {
        if (out.answerMs === null) out.answerMs = at;
        out.answer = s.replace(/^\[A\]:/, '');
        // 最终 [A] 到了：再等 500ms 收可能紧跟的 TAG_MSG，然后收尾
        clearTimeout(out.fin); out.fin = setTimeout(() => done('finalA'), 500);
      } else if (s.startsWith('[E]:') || s.startsWith('[S]:') || s.startsWith('[F]:')) out.events.push(`${at}ms ${s.slice(0, 160)}`);
    });
  });
}

const results = [];
let i = 0;
for (const c of cases) {
  i++;
  const r = await runCase(c);
  results.push(r);
  const tagStr = r.tag ? `${r.tag.action}/${r.tag.value || ''}${r.tag.partial ? '(部分解析)' : ''}` : '(无标签)';
  console.log(`${String(i).padStart(2)}/${cases.length} ${r.id} ${r.verdict} | 期望 ${r.expectAction ? r.expectAction + '/' + r.expectValue : '无标签'} | 实测 ${tagStr} | 首字 ${r.answerMs ?? '-'}ms | ${String(r.answer || '').replace(/\n/g, ' ').slice(0, 90)}`);
  const summary = { ranAt: new Date().toISOString(), appId: APPID, mode: PROMPT_FILE ? 'temp-role(sceneRoleCfg)' : 'console-role', total: results.length, pass: results.filter((x) => x.verdict === 'PASS').length, results };
  fs.writeFileSync(OUT_JSON, JSON.stringify(summary, null, 2), 'utf8');
}
// 写 CSV（UTF-8 BOM，Excel 可直接打开）
const cell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const head = ['编号', '用户话术', '期望标签', '实测标签', '判定', '首字延迟(ms)', '标签到达(ms)', '回答摘录', '备注'];
const rows = results.map((r) => [r.id, r.ask, r.expectAction ? `${r.expectAction}/${r.expectValue}` : '无标签', r.tag ? `${r.tag.action}/${r.tag.value || ''}` : '', r.verdict, r.answerMs ?? '', r.tagMs ?? '', (r.answer || '').replace(/\n/g, ' '), r.note]);
fs.writeFileSync(OUT_CSV, '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n', 'utf8');
const pass = results.filter((x) => x.verdict === 'PASS').length;
console.log(`\n=== DONE === 共 ${results.length} 条，PASS ${pass}，FAIL ${results.length - pass}`);
console.log(`结果文件：${OUT_JSON}`);
console.log(`结果表：${OUT_CSV}`);
