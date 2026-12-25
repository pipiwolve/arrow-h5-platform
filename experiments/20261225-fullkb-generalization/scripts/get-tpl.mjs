import crypto from 'node:crypto';
const { AK, SK } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');
const HOST = 'rtc-aiagent.baidubce.com';
function sign(method, p) { const ts = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'); const prefix = `bce-auth-v1/${AK}/${ts}/1800`; const key = crypto.createHmac('sha256', SK).update(prefix).digest('hex'); const sig = crypto.createHmac('sha256', key).update([method, p, '', `host:${HOST}`].join('\n')).digest('hex'); return { host: HOST, authorization: `${prefix}/host/${sig}`, accept: 'application/json' }; }
const id = process.argv[2];
const r = await fetch(`https://${HOST}/api/v1/function_templates/${id}`, { headers: sign('GET', `/api/v1/function_templates/${id}`) });
const t = await r.text();
console.log(r.status, t.length);
try { const j = JSON.parse(t); console.log(JSON.stringify({ id: j.id, name: j.name, protocol: j.protocol, callUrl: j.callUrl, url: j.url, fn: (j.functionList||j.functions||[]).map(f=>({name:f.name, protocol:f.protocol, url:f.url||f.callUrl})) }, null, 1).slice(0, 1200)); } catch { console.log(t.slice(0, 400)); }
