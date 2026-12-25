// 卫浴中控（appsk93a6bsmq4u）RAG 执行器挂载验证探针（WS 网关，固件同款 cfg）。
// 参考 AI 助手（appsj9ix04c8f57）：角色 Prompt 写 {{sys_rag.productKb()}} + 建连 config 带 ragCfgs。
// 用法:
//   node rag-probe.mjs --mode temp --prompt prompt/prompt-rag.txt --tag temp-rag    # sceneRoleCfg 临时角色，不改控制台
//   node rag-probe.mjs --mode live --tag live-rag                                  # 用控制台当前角色 3901（固件路径）
//   node rag-probe.mjs --mode live --no-rag --tag live-norag                       # 不带 ragCfgs 对照
//   可选: --cases <json>（默认 cases-rag.json）  --only K1,K2  --topk 3  --rag-id productKb
// 每条用例一条全新 WS 会话（一句一会话）。不打印任何密钥。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const require = createRequire('C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/package.json');
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const argv = process.argv.slice(2);
const take = (n, d) => { const i = argv.indexOf(n); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const flag = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };

const APPID = take('--appid', 'appsk93a6bsmq4u');
const MODE = take('--mode', 'temp');
const NO_RAG = flag('--no-rag');
const FAST = flag('--fast');
const TAG = take('--tag', `${MODE}${NO_RAG ? '-norag' : '-rag'}`);
const CASES_FILE = path.resolve(ROOT, take('--cases', 'cases-rag.json'));
const ONLY = take('--only');
const TOPK = Number(take('--topk', '3'));
const RAG_ID = take('--rag-id', 'productKb');
const PROMPT_FILE = path.resolve(ROOT, take('--prompt', 'prompt/prompt-rag.txt'));
const WS_HOST = 'ws://rtc-aiotgw.exp.bcelive.com/v1/realtime';

// 全量知识库（2026-12-24 上线，clean-v41）：箭牌/法恩莎/安华 三个品牌生产库 + 旧三款对照库（保留三款对比题）
const KB_IDS_DEFAULT = ['kbsmpwszbbrb2rp', 'kbsmpwt0h6ujmzc', 'kbsmpx80ub5ibva', 'kbsjskpekffyrjs'];
const KB_IDS_ARG = take('--kb-ids', '');
const KB_IDS = KB_IDS_ARG ? KB_IDS_ARG.split(',').map((s) => s.trim()).filter(Boolean) : KB_IDS_DEFAULT;
const DISABLE = ['WEB_SEARCH', 'CONTENT', 'VISION'];
const HOTWORDS = '大冲,小冲,冲水,夜灯,自动翻盖,翻盖,翻圈,脚触感应,自动润瓷,座温,臀洗,妇洗,暖风,照明,换气,除雾,毛巾架,进水,放水,坐便器,马桶,浴缸,镜柜,浴室柜,报修,退出,小明';
const HOME_DEVICES = '主卫马桶、主卫浴霸、XL智能镜柜';

// 与 WSL 构建目录 main/chat/baidu_rtc_chat.c 的 cfg_json_override 同键同值（固件口径）
function firmwareCfg() {
  const cfg = {
    audiocodec: 'opus', aoco: true, disable_voice_auto_int: false, dfda: true,
    tts_end_delay_ms: 1000, user_id: DEVID, enable_asr_ext: true,
    voice_fp_url: { enable: true, firstSentenceRegistration: false, interruptMode: 0, similarity: [0.3, 0.35, 0.4, 0.45] },
    remote_music_player: true,
    emotionRecognitionCfg: { enable: false, injectToLLM: false, ttsWithEmotion: false },
    meetingSummaryCfg: { enabled: true },
    cloud_3A_url: { AEC: { enable: true, enhanced: true, audiobm: 2000 }, ANS: { enable: true, dfLimitDb: 20 }, AGC: { enable: false, maxVolume: 60 } },
    tts_enable_fast_send: true, tts_fast_send_second: 3,
    transSourceLang: 'zh-CN', transTargetLang: 'en-US', transServiceVersion: 'V2',
    hotwords: HOTWORDS,
    disableIntents: DISABLE,
    multi_intent_enabled: true,
    variables: { home_devices: HOME_DEVICES },
  };
  if (!NO_RAG) cfg.ragCfgs = [{ id: RAG_ID, kbIds: KB_IDS, recall: { topK: TOPK } }];
  if (MODE === 'temp') {
    const prompt = fs.readFileSync(PROMPT_FILE, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
    cfg.sceneRoleCfg = { name: '箭牌卫浴-rag临时角色', prompt, model: 'DEFAULT_PLUS', disableIntents: DISABLE };
  }
  return cfg;
}
const baseCfg = firmwareCfg();
const cfgJson = JSON.stringify(baseCfg);
const url = `${WS_HOST}?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(cfgJson)}`;
const mask = (s) => String(s).replaceAll(AK, 'AK***').replaceAll(SK, 'SK***').replaceAll(LICKEY, 'LK***');

const cases = JSON.parse(fs.readFileSync(CASES_FILE, 'utf8')).filter((c) => !ONLY || ONLY.split(',').includes(c.id));
const stamp = Date.now();
fs.mkdirSync(path.join(ROOT, 'out'), { recursive: true });
const logFile = path.join(ROOT, 'out', `rag-probe-${TAG}-${stamp}.log`);
const jsonFile = path.join(ROOT, 'out', `rag-probe-${TAG}-${stamp}.json`);
const log = (s) => { const line = `[${new Date().toISOString().slice(11, 23)}] ${mask(s)}`; console.log(line); fs.appendFileSync(logFile, line + '\n'); };

log(`APPID=${APPID} mode=${MODE} rag=${NO_RAG ? 'off' : `on(id=${RAG_ID},topK=${TOPK},kb=${KB_IDS.length})`} cases=${cases.length} cfgRaw=${Buffer.byteLength(cfgJson)} urlLen=${url.length}`);
if (MODE === 'temp') log(`prompt=${path.basename(PROMPT_FILE)} chars=${[...baseCfg.sceneRoleCfg.prompt].length} hasSysRag=${/\{\{sys_rag\./.test(baseCfg.sceneRoleCfg.prompt)}`);

function runOne(c) {
  return new Promise((resolve) => {
    const out = { id: c.id, group: c.group || '', say: c.say, a: '', fc: null, licPass: false, firstMs: null, doneMs: null, timedOut: false };
    const ws = new WebSocket(url, { handshakeTimeout: 15000 });
    const t0 = Date.now();
    let sentAt = 0, sent = false, finished = false, silence = null, hard = null;

    const finish = (why) => {
      if (finished) return; finished = true;
      clearTimeout(silence); clearTimeout(hard);
      out.doneMs = Date.now() - t0; if (why) out.note = why;
      try { ws.close(); } catch {}
      resolve(out);
    };
    const armSilence = (ms) => { clearTimeout(silence); silence = setTimeout(() => finish('silence'), ms); };

    ws.on('unexpected-response', (_q, res) => { out.note = `HTTP ${res.statusCode}`; finish(out.note); });
    ws.on('error', (e) => { out.note = `ws error ${e.message}`; finish(out.note); });
    ws.on('close', (code) => { if (!finished) finish(`close ${code}`); });
    ws.on('message', (data, isBinary) => {
      if (isBinary || finished) return;
      const t = data.toString();
      if (t.startsWith('[E]:[LIC]:[MUST]')) {
        ws.send(`[E]:[LIC]:[ACTIVE]:${JSON.stringify({ devId: DEVID, uId: DEVID, licKey: LICKEY })}`);
        return;
      }
      if (t.includes('[LIC]:[RES]:[PASS]')) {
        out.licPass = true;
        if (!sent) { sent = true; sentAt = Date.now(); log(`>>> [${c.id}] [T]:${c.say}`); ws.send(`[T]:${c.say}`); armSilence(c.waitMs || 30000); }
        return;
      }
      if (t.includes('[LIC]:[RES]:[FAILED]')) { out.note = 'license failed'; return finish('license failed'); }
      if (!sent) return;
      if (t.startsWith('[A]:[M]:')) return;
      if (t.startsWith('[A]:')) {
        if (out.firstMs === null) out.firstMs = Date.now() - sentAt;
        out.a += t.slice(4).trim();
        armSilence(FAST ? 1200 : (c.waitMs || 30000));
        return;
      }
      if (t.startsWith('[F]:')) {
        let body; try { body = JSON.parse(t.slice(4)); } catch { return; }
        if (body.result) return;
        const content = typeof body.content === 'string' ? JSON.parse(body.content) : body.content;
        const p = {}; for (const row of content?.parameter_list || []) Object.assign(p, row);
        out.fc = { name: content?.function_name, ...p };
        if (out.firstMs === null) out.firstMs = Date.now() - sentAt;
        const msg = '好的。';
        ws.send(`[F]:${JSON.stringify({ session_id: body.session_id, result: 'ok', message: msg, post_function: [{ type: 'text', content: msg }] })}`);
        armSilence(c.waitMs || 30000);
        return;
      }
      if (t.includes('TTS_END_SPEAKING')) {
        // 回答播报结束：再等 400ms 收尾可能的分片文本后结束
        clearTimeout(silence); silence = setTimeout(() => finish('ok'), 400);
        return;
      }
    });
    hard = setTimeout(() => { out.timedOut = true; finish('hard timeout'); }, c.waitMs || 35000);
  });
}

const results = [];
for (const c of cases) {
  const r = await runOne(c);
  results.push(r);
  log(`<<< [${c.id}] ${r.licPass ? 'LIC✓' : 'LIC✗'} fc=${r.fc ? JSON.stringify(r.fc) : '-'} firstMs=${r.firstMs ?? '-'} a=「${r.a}」${r.note && r.note !== 'ok' ? ' note=' + r.note : ''}`);
}
const lat = results.map((r) => r.firstMs).filter(Number.isFinite).sort((a, b) => a - b);
const summary = {
  tag: TAG, appid: APPID, mode: MODE, rag: !NO_RAG, ragCfg: NO_RAG ? null : baseCfg.ragCfgs,
  cfgRawBytes: Buffer.byteLength(cfgJson), urlLen: url.length, at: new Date().toISOString(),
  count: results.length, firstMsP50: lat[Math.floor(lat.length / 2)] ?? null, results,
};
fs.writeFileSync(jsonFile, JSON.stringify(summary, null, 2), 'utf8');
log(`DONE ${results.filter((r) => r.licPass).length}/${results.length} licPass, p50=${summary.firstMsP50}ms -> ${path.basename(jsonFile)}`);
process.exit(0);
