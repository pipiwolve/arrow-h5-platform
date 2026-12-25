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
const apps = ['appsk93a6bsmq4u', 'appsj9ix04c8f57'];
const summary = {};
for (const app of apps) {
  const r = await call('GET', `/api/v1/apps/${app}`);
  fs.writeFileSync(`${outDir}/app-${app}-snapshot.json`, r.text);
  if (r.status === 200) {
    const j = JSON.parse(r.text);
    summary[app] = {
      name: j.name,
      functionTemplateId: j.llm?.functionTemplateId,
      topicTemplateId: j.llm?.topicTemplateId,
      ragIntentTemplateId: j.llm?.ragIntentTemplateId,
      roles: (j.llm?.roles || []).map((x) => ({ id: x.id, name: x.name, promptChars: [...(x.prompt || '')].length, hasSysRag: /\{\{\s*sys_rag\./.test(x.prompt || ''), model: x.model, temperature: x.temperature, top_p: x.top_p, max_context_turns: x.max_context_turns })),
    };
    for (const x of (j.llm?.roles || [])) {
      fs.writeFileSync(`${outDir}/prompt-${app}-role${x.id}.txt`, x.prompt || '');
    }
  } else summary[app] = { status: r.status, text: r.text.slice(0, 200) };
}
console.log(JSON.stringify(summary, null, 1));
