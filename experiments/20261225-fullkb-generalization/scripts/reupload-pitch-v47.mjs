import fs from 'node:fs';
const { call } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/执行器与动态变量-20261216/qa-20261221/kb-api.mjs');
const KB = 'kbsmprb3w408mka';
const DOC = 'docsmqmn2fd9uycww9';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const list = async () => JSON.parse((await call('GET', `/api/v1/rag/knowledgeBase/${KB}/document/list`, 'pageNum=1&pageSize=100')).text).list || [];
let r = await call('DELETE', `/api/v1/rag/knowledgeBase/${KB}/document/${DOC}`, '', null, '');
console.log('delete HTTP', r.status, r.text.slice(0, 120));
for (let i = 0; i < 20; i++) { const cur = await list(); if (!cur.some((d) => d.name === '箭牌-产品推介-清洗.md')) { console.log('deleted after', i * 3, 's'); break; } await sleep(3000); }
const content = fs.readFileSync('C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/全量知识库泛化-20261225/clean-v47-proto/箭牌/箭牌-产品推介-清洗.md', 'utf8');
const raw = JSON.stringify({ documents: [{ name: '箭牌-产品推介-清洗.md', contentType: 'text', sourceType: 'string', content }] });
const t0 = Date.now();
r = await call('POST', `/api/v1/rag/knowledgeBase/${KB}/document`, '', null, raw);
console.log('POST HTTP', r.status, `(${((Date.now() - t0) / 1000).toFixed(1)}s)`, r.text.slice(0, 200));
const t1 = Date.now();
for (let i = 0; i < 75; i++) {
  await sleep(8000);
  const cur = await list();
  const d = cur.find((x) => x.name === '箭牌-产品推介-清洗.md');
  const ready = cur.filter((x) => x.status === 'READY').length;
  console.log(`[${((Date.now() - t1) / 1000).toFixed(0)}s] ready ${ready}/${cur.length} pitch=${d ? d.status + ' chunks=' + d.chunkCount : 'missing'}`);
  if (d && d.status === 'READY') { console.log('READY'); break; }
}
