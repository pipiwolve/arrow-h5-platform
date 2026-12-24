import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const cfg = {
  user_id: DEVID,
  audiocodec: 'opus',
  aoco: true,
  variables: { home_devices: '旧设备A(马桶/在线)' },
};
const url = `ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=appsj9ix04c8f57&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
const ws = new WebSocket(url);
let step = 0;

ws.on('message', (d, isBin) => {
  if (isBin) return;
  const s = d.toString('utf8');
  if (s.startsWith('[A]:[M]:')) return;
  console.log('<<<', s);
  if (s.startsWith('[E]:[LIC]:[MUST]')) {
    ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`);
  } else if (s.includes('[LIC]:[RES]:[PASS]')) {
    step = 1;
    console.log('>>> [T]:我家里接入了哪些设备？');
    ws.send('[T]:我家里接入了哪些设备？');
  } else if (s.includes('TTS_END_SPEAKING')) {
    if (step === 1) {
      step = 2;
      setTimeout(() => {
        const frame = '[SET]:[VARIABLES]:{"home_devices":"主卫智能马桶(马桶/在线)、客卫智能镜柜(镜柜/在线)"}';
        console.log('>>>', frame);
        ws.send(frame);
        setTimeout(() => {
          console.log('>>> [T]:现在我家里接入了哪些设备？');
          ws.send('[T]:现在我家里接入了哪些设备？');
        }, 2000);
      }, 1500);
    } else if (step === 2) {
      setTimeout(() => { ws.close(); process.exit(0); }, 500);
    }
  }
});
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 35000);
