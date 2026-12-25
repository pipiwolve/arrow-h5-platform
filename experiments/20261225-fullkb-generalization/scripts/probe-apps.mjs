import fs from 'node:fs';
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
async function call(method, p, query = '', obj = null) {
  const body = obj ? JSON.stringify(obj) : '';
  const res = await fetch(`https://${HOST}${p}${query ? '?' + query : ''}`, { method, headers: sign(method, p, query, body), body: body || undefined });
  return { status: res.status, text: await res.text() };
}
const outDir = 'C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/全量知识库泛化-20261225/out';
for (const app of process.argv.slice(2)) {
  const r = await call('GET', `/api/v1/apps/${app}`);
  console.log('==', app, r.status);
  if (r.status !== 200) { console.log(r.text.slice(0, 300)); continue; }
  const j = JSON.parse(r.text);
  fs.writeFileSync(`${outDir}/app-${app}-snapshot.json`, JSON.stringify(j, null, 1));
  console.log(j.name, 'fnTpl', j.llm?.functionTemplateId, 'roles:', (j.llm?.roles || []).map(x => `${x.id}:${x.name}:${(x.prompt||'').length}字:rag=${/\{\{\s*sys_rag/.test(x.prompt||'')}:T=${x.temperature}/${x.top_p}`).join(' | '));
  for (const x of (j.llm?.roles || [])) fs.writeFileSync(`${outDir}/prompt-${app}-role${x.id}.txt`, x.prompt || '');
}
