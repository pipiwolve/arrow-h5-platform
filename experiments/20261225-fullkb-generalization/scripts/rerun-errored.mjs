// 把 ws-run-appsj9 结果里 reason=ws-error / http / timeout / error 的用例抽出来，生成补跑用例文件，并合并补跑结果。
// 用法: node rerun-errored.mjs <full-result.json> <cases.json> <out-missing-cases.json>  → 打印补跑命令
//       node rerun-errored.mjs --merge <full-result.json> <rerun-result.json>
import fs from 'node:fs';
if (process.argv[2] === '--merge') {
  const full = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const part = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
  const map = new Map(part.results.map((r) => [r.id, r]));
  let replaced = 0;
  full.results = full.results.map((r) => { const nr = map.get(r.id); if (nr && nr.reason !== 'ws-error' && nr.reason !== 'http' && nr.reason !== 'timeout') { replaced++; return nr; } return r; });
  full.total = full.results.length;
  fs.writeFileSync(process.argv[3], JSON.stringify(full, null, 2), 'utf8');
  console.log('merged replaced', replaced, 'of', part.results.length);
  process.exit(0);
}
const full = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cases = (JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).cases || []);
const bad = new Set(full.results.filter((r) => ['ws-error', 'http', 'timeout'].includes(r.reason) || r.error).map((r) => r.id));
const missing = cases.filter((c) => bad.has(c.id));
fs.writeFileSync(process.argv[4], JSON.stringify({ cases: missing }, null, 1));
console.log('errored', bad.size, '→ subcases', missing.length);
