// 实测三条端侧控制指令的实际效果：端侧发起播报、打断、会话中途刷新动态变量。只读云端，不动设备。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const here = path.dirname(fileURLToPath(import.meta.url));
const APPID = 'appsj9ix04c8f57';
const role = fs.readFileSync(path.join(here, 'cand', 'role-h5-v9.txt'), 'utf8');
const cfg = {
  user_id: DEVID, audiocodec: 'opus', aoco: true,
  variables: { home_devices: '11楼1325马桶(马桶/在线)、AQW11838-R-AM智能浴霸(浴霸/离线)、XL智能镜柜(镜柜/离线)' },
  functionTemplateId: 1147,
  sceneRoleCfg: { name: '箭牌智家顾问-候选', prompt: role, model: 'DEFAULT_PLUS', disableIntents: ['WEB_SEARCH', 'CONTENT', 'VISION'] },
};
const url = `ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
const ws = new WebSocket(url, { handshakeTimeout: 15000 });
const log = [];
let t0 = 0;
let label = '';
const rec = (dir, raw) => { log.push({ label, ms: t0 ? Date.now() - t0 : null, dir, raw: String(raw).replace(/\n/g, '⏎').slice(0, 420) }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const SCRIPT = [
  { label: '1a 端侧发起播报 [E]:[CMD]:[TEXT]', run: async () => { ws.send('[E]:[CMD]:[TEXT]:这是一段由端侧发起的播报。'); await wait(8000); } },
  { label: '1b 端侧发起播报 [TTS]', run: async () => { ws.send('[TTS]:这是第二种写法的端侧播报。'); await wait(8000); } },
  { label: '2 打断', run: async () => { ws.send('[T]:给我详细介绍一下自动翻盖功能的使用方法和注意事项'); await wait(2500); rec('端→云', '[B]'); ws.send('[B]'); await wait(5000); } },
  { label: '4 失败回执', run: async () => { ws.send('[T]:打开浴霸暖风'); await wait(9000); } },
  { label: '3 中途刷新变量', run: async () => { ws.send('[SET]:[VARIABLES]:{"home_devices":"主卫智能马桶(马桶/在线)、客卫智能镜柜(镜柜/在线)"}'); await wait(2500); ws.send('[T]:我家里有哪些设备'); await wait(8000); } },
];

ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const s = data.toString('utf8');
  if (s.startsWith('[E]:[LIC]:[MUST]')) { ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`); return; }
  if (s.includes('[LIC]:[RES]:[PASS]')) { (async () => { await wait(1500); for (const step of SCRIPT) { label = step.label; t0 = Date.now(); await step.run(); } fs.writeFileSync(path.join(here, '..', 'out', 'frames-control.json'), JSON.stringify(log, null, 1), 'utf8'); for (const x of log) console.log(`${x.label} | ${String(x.ms).padStart(6)}ms ${x.dir} ${x.raw}`); ws.close(); process.exit(0); })(); return; }
  if (!label) return;
  if (s.startsWith('[F]:')) {
    rec('云→端', s);
    // 第 4 步回一个失败回执，看云端怎么播。
    const fn = JSON.parse(s.slice(4));
    const text = label.startsWith('4') ? '浴霸现在是离线的，开不了。请检查它是否通电、联网。' : '指令已发送，平台已受理。';
    const reply = `[F]:${JSON.stringify({ session_id: fn.session_id, result: label.startsWith('4') ? 'error' : 'ok', message: text, post_function: [{ type: 'text', content: text }] })}`;
    rec('端→云', reply);
    ws.send(reply);
    return;
  }
  rec('云→端', s);
});
ws.on('error', (err) => { console.error(String(err)); process.exit(1); });
