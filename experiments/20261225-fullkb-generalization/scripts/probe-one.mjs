import crypto from 'node:crypto';
const { AK, SK } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');
const HOST = 'rtc-aiagent.baidubce.com';
function sign(method, p, query, body) {
  const ts = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const prefix = `bce-auth-v1/${AK}/${ts}/1800`;
  const key = crypto.createHmac('sha256', SK).update(prefix).digest('hex');
  const headers = { host: HOST };
  if (body) headers['content-type'] = 'application/json';
  const canonical = [method, p, query, `host:${HOST}`].join('\n');
  const sig = crypto.createHmac('sha256', key).update(canonical).digest('hex');
  return { ...headers, authorization: `${prefix}/host/${sig}`, accept: 'application/json' };
}
const app = process.argv[2];
const p = `/api/v1/apps/${app}`;
const res = await fetch(`https://${HOST}${p}`, { headers: sign('GET', p) });
const t = await res.text();
console.log(res.status, t.length, JSON.stringify(t.slice(0, 500)));
