// 把 clean-v47-proto/箭牌 的 9 份文档写入测试库 kbsmprb3w408mka（原 QA清洗测试6_箭牌推介v41），用于隔离验证语料改写效果。
// 不动生产库。原文档清单备份到 out/test-kb-before-v47.json，可还原（clean-v41/箭牌）。
import fs from 'node:fs';
import path from 'node:path';
const { call } = await import('file:///C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/执行器与动态变量-20261216/qa-20261221/kb-api.mjs');
const KB = 'kbsmprb3w408mka';
const DIR = 'C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/全量知识库泛化-20261225/clean-v47-proto/箭牌';
const OUT = 'C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/全量知识库泛化-20261225/out';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function listDocs() {
  const r = await call('GET', `/api/v1/rag/knowledgeBase/${KB}/document/list`, 'pageNum=1&pageSize=100');
  if (r.status !== 200) throw new Error('listDocs HTTP ' + r.status + ' ' + r.text.slice(0, 200));
  return JSON.parse(r.text).list || [];
}
const before = await listDocs();
fs.writeFileSync(path.join(OUT, 'test-kb-before-v47.json'), JSON.stringify(before.map((d) => ({ docId: d.docId, name: d.name, chunkCount: d.chunkCount, status: d.status, fileSize: d.fileSize })), null, 1), 'utf8');
console.log('BEFORE', before.length, 'docs:', before.map((d) => `${d.name}(${d.chunkCount})`).join(', '));
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.md')).sort();
const docs = files.map((f) => ({ name: f, contentType: 'text', sourceType: 'string', content: fs.readFileSync(path.join(DIR, f), 'utf8') }));
for (const d of before) {
  let r; try { r = await call('DELETE', `/api/v1/rag/knowledgeBase/${KB}/document/${d.docId}`, '', null, ''); } catch (e) { r = { status: 'ERR ' + e.message }; }
  console.log('del', d.name, 'HTTP', r.status, (r.text || '').slice(0, 60));
}
let emptied = false;
for (let i = 0; i < 40; i++) {
  const cur = await listDocs();
  if (cur.length === 0) { emptied = true; break; }
  if (i === 8 || i === 16) for (const d of cur) { try { await call('DELETE', `/api/v1/rag/knowledgeBase/${KB}/document/${d.docId}`, '', null, ''); } catch (e) {} }
  await sleep(3000);
}
if (!emptied) { console.error('DELETE INCOMPLETE'); process.exit(1); }
const raw = JSON.stringify({ documents: docs });
const t0 = Date.now();
const r = await call('POST', `/api/v1/rag/knowledgeBase/${KB}/document`, '', null, raw);
console.log('POST docs', docs.length, raw.length, 'bytes → HTTP', r.status, `(${((Date.now() - t0) / 1000).toFixed(1)}s)`, r.text.slice(0, 200));
if (r.status !== 200) { console.error('UPLOAD FAILED', r.text.slice(0, 400)); process.exit(1); }
const info = await call('GET', `/api/v1/rag/knowledgeBase/${KB}`);
let kbName = 'QA清洗测试6_箭牌推介v41_20261224';
try { kbName = JSON.parse(info.text).name || kbName; } catch {}
const up = await call('PUT', `/api/v1/rag/knowledgeBase/${KB}`, '', { name: kbName, description: '泛化实验 v47 原型（2026-12-25）：箭牌说明书 QA 8 份 + 产品推介清洗（档案卡/卖点卡补口语问法、去掉「介绍是什么」字样）；实验库，可还原 clean-v41' });
console.log('PUT desc HTTP', up.status, up.text.slice(0, 120));
for (let i = 0; i < 90; i++) {
  const cur = await listDocs();
  const ready = cur.filter((d) => d.status === 'READY').length;
  const chunks = cur.reduce((a, d) => a + (+d.chunkCount || 0), 0);
  console.log(`[${i * 8}s] ready ${ready}/${cur.length} chunks=${chunks}`);
  if (cur.length === files.length && ready === files.length) { fs.writeFileSync(path.join(OUT, 'test-kb-v47-ready.json'), JSON.stringify({ at: new Date().toISOString(), kbId: KB, docs: cur.map((d) => ({ docId: d.docId, name: d.name, status: d.status, chunkCount: d.chunkCount, fileSize: d.fileSize })) }, null, 1), 'utf8'); console.log('READY'); break; }
  await sleep(8000);
}
