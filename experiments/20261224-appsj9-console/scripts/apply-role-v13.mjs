import crypto from 'node:crypto';
import fs from 'node:fs';
const { AK, SK } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');
const HOST = 'rtc-aiagent.baidubce.com';
const APP = 'appsj9ix04c8f57';
const ROLE_ID = 3663;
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
async function call(method, p, query = '', obj = null) {
  const body = obj ? JSON.stringify(obj) : '';
  const res = await fetch(`https://${HOST}${p}${query ? '?' + query : ''}`, { method, headers: sign(method, p, query, body), body: body || undefined });
  return { status: res.status, text: await res.text() };
}
const before = JSON.parse((await call('GET', `/api/v1/apps/${APP}`)).text);
const role = before.llm.roles.find(r => r.id === ROLE_ID);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
fs.writeFileSync(`backup-app-v13-${stamp}.json`, JSON.stringify(before, null, 2), 'utf8');
const prompt = fs.readFileSync('人设20261224-v13.txt', 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
fs.writeFileSync('role-3663-prompt-applied-v13.txt', prompt, 'utf8');
const next = { ...role, prompt, temperature: 0.8, top_p: 0.8 };
const r = await call('PUT', `/api/v1/apps/${APP}/llm`, '', { type: 'SYSTEM', role: { updateItems: [next] } });
console.log('PUT:', r.status, r.text.slice(0, 300));
const after = JSON.parse((await call('GET', `/api/v1/apps/${APP}`)).text);
const now = after.llm.roles.find(x => x.id === ROLE_ID);
console.log('VERIFY:', JSON.stringify({ promptChars: now.prompt.length, equals: now.prompt === prompt, temperature: now.temperature, top_p: now.top_p, max_context_turns: now.max_context_turns, functionTemplateId: after.llm.functionTemplateId, ragIntentTemplateId: after.llm.ragIntentTemplateId, topicTemplateId: after.llm.topicTemplateId }));
fs.writeFileSync(`app-after-role-v13-${stamp}.json`, JSON.stringify(after, null, 2), 'utf8');
