// 实测回执的三种写法云端分别怎么播。马桶在线，所以「打开马桶夜灯」稳定会调函数；这里只回回执，不动设备。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');
const fs = await import('node:fs');

const here = path.dirname(fileURLToPath(import.meta.url));
const APPID = 'appsj9ix04c8f57';
const role = fs.readFileSync(path.join(here, 'cand', 'role-h5-v9.txt'), 'utf8');
const cfg = {
  user_id: DEVID, audiocodec: 'opus', aoco: true,
  variables: { home_devices: '11楼1325马桶(马桶/在线)、AQW11838-R-AM智能浴霸(浴霸/离线)、XL智能镜柜(镜柜/离线)' },
  functionTemplateId: 1147,
  sceneRoleCfg: { name: '箭牌智家顾问-候选', prompt: role, model: 'DEFAULT_PLUS', disableIntents: ['WEB_SEARCH', 'CONTENT', 'VISION'] },
};
const ws = new WebSocket(`ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`, { handshakeTimeout: 15000 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VARIANTS = [
  { label: 'A 失败回执 + post_function', result: 'error', message: '设备当前离线，这一次没有下发。', speak: true },
  { label: 'B 失败回执，只有 message', result: 'error', message: '设备当前离线，这一次没有下发。', speak: false },
  { label: 'C 成功回执，只有 message', result: 'ok', message: '指令已发送，平台已受理。', speak: false },
  { label: 'D 成功回执 + post_function', result: 'ok', message: '好的，马桶夜灯打开指令已发出。', speak: true },
];
const log = [];
let variant = null;
let t0 = 0;
const rec = (dir, raw) => { log.push({ label: variant.label, ms: Date.now() - t0, dir, raw: String(raw).replace(/\n/g, '⏎').slice(0, 260) }); };

ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const s = data.toString('utf8');
  if (s.startsWith('[E]:[LIC]:[MUST]')) { ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`); return; }
  if (s.includes('[LIC]:[RES]:[PASS]')) {
    (async () => {
      await wait(1500);
      for (const v of VARIANTS) {
        variant = v;
        t0 = Date.now();
        rec('端→云', '[T]:打开马桶夜灯');
        ws.send('[T]:打开马桶夜灯');
        await wait(9000);
      }
      for (const x of log) console.log(`${x.label} | ${String(x.ms).padStart(6)}ms ${x.dir} ${x.raw}`);
      ws.close();
      process.exit(0);
    })();
    return;
  }
  if (s.startsWith('[F]:')) {
    rec('云→端', s.slice(0, 200));
    const fn = JSON.parse(s.slice(4));
    const body = { session_id: fn.session_id, result: variant.result, message: variant.message };
    if (variant.speak) body.post_function = [{ type: 'text', content: variant.message }];
    rec('端→云', `[F]:${JSON.stringify(body)}`);
    ws.send(`[F]:${JSON.stringify(body)}`);
    return;
  }
  if (variant) rec('云→端', s);
});
ws.on('error', (err) => { console.error(String(err)); process.exit(1); });
