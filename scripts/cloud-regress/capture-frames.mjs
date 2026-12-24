// 抓取云端实际下发的原始帧，作为接入指引里的样例。只读云端，不经过后端，不动设备。
// 实例级覆盖：模板 1147 + 人设 v9 + disableIntents，不改应用绑定。
// 用法: node capture-frames.mjs --mode dynvar|legacy [--out out/frames-capture.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const take = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const MODE = take('mode', 'dynvar');
const OUT = take('out', path.join(here, '..', 'out', `frames-capture-${MODE}.json`));
const APPID = 'appsj9ix04c8f57';
const ROLE = path.join(here, 'cand', 'role-h5-v9.txt');
const ROSTER = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'live-roster.json'), 'utf8')).text;
const DEVICES = '11楼1325马桶(马桶/在线)、AQW11838-R-AM智能浴霸(浴霸/离线)、XL智能镜柜(镜柜/离线)';

const STEPS = ['把马桶盖打开', '把它关掉', '开一下夜灯', '每天早上七点打开浴霸暖风', '马桶坏了帮我报修', '帮我查一下报修进度', '怎么打开浴霸暖风', '你好'];

const cfg = { user_id: DEVID, audiocodec: 'opus', aoco: true };
const disabled = ['WEB_SEARCH', 'CONTENT', 'VISION'];
if (MODE === 'dynvar') cfg.variables = { home_devices: DEVICES };
cfg.functionTemplateId = 1147;
cfg.sceneRoleCfg = { name: '箭牌智家顾问-候选', prompt: fs.readFileSync(ROLE, 'utf8'), model: 'DEFAULT_PLUS', disableIntents: disabled };

const url = `ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
const ws = new WebSocket(url, { handshakeTimeout: 15000 });
const events = [];
let t0 = 0;
let idx = -1;
let sentAt = 0;
let partials = 0;
let timer = null;
let quiet = null;

const push = (kind, raw, extra = {}) => events.push({ step: idx >= 0 ? STEPS[idx] : null, ms: sentAt ? Date.now() - sentAt : null, kind, raw, ...extra });
const kindOf = (s) => (s.startsWith('[F]:') ? 'F下行' : s.startsWith('[A]:') ? (s.includes('[M]') ? 'A中间态' : 'A终句')
  : s.startsWith('[Q]:') ? 'Q' : s.startsWith('[E]:[LIC]') ? 'LIC' : s.includes('TTS_END_SPEAKING') ? 'TTS_END' : s.startsWith('[SET]') ? 'SET' : '其他');

function next() {
  idx++;
  if (idx >= STEPS.length) {
    fs.writeFileSync(OUT, JSON.stringify({ capturedAt: new Date().toISOString(), mode: MODE, cfg: { ...cfg, sceneRoleCfg: { ...cfg.sceneRoleCfg, prompt: `(${cfg.sceneRoleCfg.prompt.length} 字)` } }, steps: STEPS, events }, null, 1), 'utf8');
    console.log(`saved ${events.length} frames to ${OUT}`);
    ws.close();
    process.exit(0);
  }
  partials = 0;
  sentAt = Date.now();
  const payload = MODE === 'legacy' ? `${STEPS[idx]}\n${ROSTER}` : STEPS[idx];
  push('T上行', `[T]:${MODE === 'legacy' ? STEPS[idx] + '\\n【家庭设备】…(已省略)' : STEPS[idx]}`);
  ws.send(`[T]:${payload}`);
  clearTimeout(timer);
  timer = setTimeout(next, 30000);
}

ws.on('unexpected-response', (_req, res) => { console.error('HTTP', res.statusCode); process.exit(1); });
ws.on('error', (err) => { console.error(String(err)); process.exit(1); });
ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const s = data.toString('utf8');
  if (s.startsWith('[E]:[LIC]:[MUST]')) { push('LIC', s); ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`); return; }
  if (s.includes('[LIC]:[RES]:[PASS]')) { push('LIC', s); t0 = Date.now(); setTimeout(next, 1200); return; }
  const kind = kindOf(s);
  if (kind === 'A中间态') { partials++; if (partials > 2) return; }
  if (kind === 'TTS_END' || kind === 'Q') { if (kind === 'Q') return; }
  push(kind, s.length > 900 ? s.slice(0, 900) + `…(共 ${s.length} 字)` : s, kind === 'A中间态' && partials === 3 ? { note: '之后的中间态已省略' } : {});
  if (kind === 'F下行') {
    const fn = JSON.parse(s.slice(4));
    const content = typeof fn.content === 'string' ? JSON.parse(fn.content) : fn.content;
    const reply = `[F]:${JSON.stringify({ session_id: fn.session_id, result: 'ok', message: '指令已发送，平台已受理。', post_function: [{ type: 'text', content: '指令已发送，平台已受理。' }] })}`;
    push('F上行(回执)', reply);
    ws.send(reply);
    return;
  }
  clearTimeout(quiet);
  quiet = setTimeout(() => { clearTimeout(timer); setTimeout(next, 500); }, kind === 'TTS_END' ? 2200 : 7000);
});
