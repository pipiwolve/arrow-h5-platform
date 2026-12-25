// 通用 WS 批量探针（真实应用 appsj9ix04c8f57）：每条用例一条全新 WS 会话，使用控制台角色（不带 sceneRoleCfg）。
// 用法: node ws-run.mjs --cases cases.json --out out.json [--appid ...] [--devid ...] [--rag 1|0] [--topk 3] [--kb v2|old|custom,...] [--vars home|none] [--disable 1|0] [--only PREFIX]
// 不打印任何密钥。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/package.json');
const WebSocket = require('ws');
const { AK, SK, LICKEY } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => { const [k, ...v] = s.trim().split(/\s+/); return [k, v.join(' ') || '1']; }));
const APPID = args.appid || 'appsj9ix04c8f57';
const DEV_ID = args.devid || 'DEVID-ARROW-H5-0001';
const UID = args.uid || `acs_user_${DEV_ID}`;
const TOPK = Number(args.topk || 3);
const KBS = {
  old: ['kbsj9qdy2ks855c', 'kbsjskp328x52t1', 'kbsjskp8ssw3nsm', 'kbsjskpekffyrjs'],
  v2: ['kbsmkmwsd05jedg', 'kbsmkmwtcq97wvq', 'kbsmkmwuaq3pbvs'],
  v31: ['kbsmmp3iz1ipfzd', 'kbsmmp3k0kjk0wv', 'kbsmmp3kxcte6yk'],
};
const KB_IDS = (args.kb && KBS[args.kb]) || (args.kb ? args.kb.split(',') : KBS.old);
const WS_HOST = args.ws || 'ws://rtc-aiotgw.exp.bcelive.com/v1/realtime';
const HOME = args.home || '主卫马桶（坐便器，在线，卫生间）、主卫浴霸（浴霸，在线，卫生间）、XL智能镜柜（镜柜，离线，卫生间）';
const PROMPT_FILE = args.prompt || '';
const ROLE_PROMPT = PROMPT_FILE ? fs.readFileSync(PROMPT_FILE, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim() : null;
const doc = JSON.parse(fs.readFileSync(args.cases, 'utf8'));
let cases = doc.cases;
if (args.only) cases = cases.filter(c => c.id.startsWith(args.only));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function runCase(c) {
  return new Promise((resolve) => {
    const cfg = {
      lang: 'zh', audiocodec: 'opus', aoco: true, tts_sayhi: '',
      ...(args.disable === '0' ? {} : { disableIntents: ['WEB_SEARCH', 'CONTENT', 'VISION'] }),
      ...(args.vars === 'none' ? {} : { variables: { home_devices: HOME } }),
      ...(args.rag === '0' ? {} : { ragCfgs: [{ id: 'productKb', kbIds: KB_IDS, recall: { topK: TOPK } }] }),
      ...(args.tpl ? { functionTemplateId: Number(args.tpl) } : {}),
    };
    if (ROLE_PROMPT) cfg.sceneRoleCfg = { name: '箭牌智家顾问-测试', prompt: ROLE_PROMPT, model: 'DEFAULT_PLUS', ...(cfg.disableIntents ? { disableIntents: cfg.disableIntents } : {}) };
    if (c.vars) Object.assign(cfg.variables = cfg.variables || {}, c.vars);
    const url = `${WS_HOST}?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&lk=${encodeURIComponent(LICKEY)}&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
    const out = { id: c.id, group: c.group || '', ask: c.ask, frames: [], tags: [], functions: [], functionCalls: [], events: [], answer: '', firstAnswerMs: null, ttsBeginMs: null, tagMs: null, done: false, lic: [] };
    let ws, cur = null, licPassed = false, fin = null;
    const finish = (reason) => {
      if (out.done) return; out.done = true; out.reason = reason;
      clearTimeout(fin); clearTimeout(globalT);
      for (const t of out.tags) { try { out.tagParsed = out.tagParsed || []; out.tagParsed.push(JSON.parse(t.replace(/^\[E\]:\[TAG_MSG\]:?/, ''))); } catch { out.tagParseError = 'parse'; } }
      try { ws && ws.close(); } catch {}
      setTimeout(() => resolve(out), 150);
    };
    const globalT = setTimeout(() => finish('timeout'), Number(args.timeout || 25000));
    try { ws = new WebSocket(url, { handshakeTimeout: 15000 }); } catch (e) { out.error = e.message; finish('ws-error'); return; }
    ws.on('unexpected-response', (_q, res) => { out.error = 'HTTP ' + res.statusCode; finish('http'); });
    ws.on('error', (e) => { out.error = e.message; finish('ws-error'); });
    ws.on('message', (data, isBin) => {
      if (isBin) return;
      const s = data.toString('utf8');
      if (s.startsWith('[A]:[M]')) return;
      if (s.startsWith('[E]:[LIC]')) {
        out.lic.push(s.slice(0, 120));
        if (s.startsWith('[E]:[LIC]:[MUST]')) { ws.send(`[E]:[LIC]:[ACTIVE]:${JSON.stringify({ devId: DEV_ID, uId: UID, licKey: LICKEY })}`); return; }
        if (s.startsWith('[E]:[LIC]:[RES]')) {
          if (s.includes('[PASS]') && !licPassed) { licPassed = true; setTimeout(() => { cur = { at: Date.now() }; ws.send('[T]:' + c.ask); }, 700); }
          else if (!s.includes('[PASS]')) { out.licError = s; finish('lic-fail'); }
          return;
        }
      }
      if (!licPassed) { out.events.push(s.slice(0, 200)); return; }
      if (!cur) { out.frames.push('(pre) ' + s.slice(0, 200)); return; }
      const at = Date.now() - cur.at;
      if (s.startsWith('[E]:[TTS_BEGIN_SPEAKING]') && out.ttsBeginMs === null) out.ttsBeginMs = at;
      if (s.startsWith('[E]:[TAG_MSG]')) { out.tags.push(s); if (out.tagMs === null) out.tagMs = at; out.frames.push(`${at}ms ${s.slice(0, 400)}`); return; }
      if (s.startsWith('[F]:') || s.startsWith('[F]')) {
        let call = null; try { const j = JSON.parse(s.replace(/^\[F\]:?/, '')); call = j; } catch {}
        out.functions.push({ at, raw: s.slice(0, 600) });
        out.frames.push(`${at}ms ${s.slice(0, 300)}`);
        // 回复函数调用结果，避免挂起（形如 [F]:{"session_id","result":"ok","message":""}）
        try {
          const j = JSON.parse(s.replace(/^\[F\]:?/, ''));
          if (!(j.result === 'ok' || j.result === 'error')) {
            const content = typeof j.content === 'string' ? JSON.parse(j.content) : (j.content || {});
            out.functionCalls.push({ at, name: content.function_name || content.name || '', parameter_list: content.parameter_list || content.parameters || [], query: j.query || content.query || '' });
            ws.send('[F]:' + JSON.stringify({ session_id: String(j.session_id || j.sessionId || ''), result: 'ok', message: '', post_function: [{ type: 'text', content: content.function_name === 'control_device' ? '已提交设备控制请求，等待后端处理。' : '已收到。' }] }));
          }
        } catch (e) { out.fcErr = String(e.message || e); }
        return;
      }
      if (s.startsWith('[A]:') && !s.startsWith('[A]:[M]')) {
        if (out.firstAnswerMs === null) out.firstAnswerMs = at;
        out.answer = s.replace(/^\[A\]:/, '');
        clearTimeout(fin); fin = setTimeout(() => finish('finalA'), 700);
        return;
      }
      if (s.startsWith('[A]:[M]')) return;
      if (s.startsWith('[E]:') || s.startsWith('[S]:')) { out.events.push(`${at}ms ${s.slice(0, 160)}`); out.frames.push(`${at}ms ${s.slice(0, 200)}`); }
    });
  });
}

const results = [];
let i = 0;
for (const c of cases) {
  i++;
  const r = await runCase(c);
  results.push(r);
  const tags = r.tags.length ? r.tags.map(t => t.slice(0, 200)).join(' || ') : '(无)';
  const fns = r.functions.length ? r.functions.map(f => { try { const j = JSON.parse(f.raw.replace(/^\[F\]:?/, '')); return (j.content && j.content.function_name) || j.function_name || 'fn'; } catch { return 'fn'; } }).join(',') : '-';
  console.log(`${String(i).padStart(2)} ${c.id} ${r.reason || '?'} first=${String(r.firstAnswerMs || '-').padStart(5)}ms fn=${fns} tag=${tags.slice(0, 160)} | ${String(r.answer || r.licError || r.error || '').replace(/\n/g, ' ').slice(0, 140)}`);
  fs.writeFileSync(args.out, JSON.stringify({ appid: APPID, devid: DEV_ID, cfg: { rag: args.rag !== '0', kb: KB_IDS, topk: TOPK, vars: args.vars !== 'none', disable: args.disable !== '0' }, ranAt: new Date().toISOString(), total: results.length, results }, null, 2), 'utf8');
}
console.log(`\n=== DONE === total=${results.length}`);
