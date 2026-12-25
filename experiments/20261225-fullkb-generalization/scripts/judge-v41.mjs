// 判定 cases-v41 回归集（ws-run-appsj9 输出）。规则与 v4.1 报告一致：mustAll 全含、anyOf 至少一个（非空时）、mustNot 全不含；probe 组不计分。
import fs from 'node:fs';
const casesFile = process.argv[2];
const resultFile = process.argv[3];
const cases = (JSON.parse(fs.readFileSync(casesFile, 'utf8')).cases || JSON.parse(fs.readFileSync(casesFile, 'utf8')));
const res = JSON.parse(fs.readFileSync(resultFile, 'utf8')).results || [];
const byId = new Map(res.map((r) => [r.id, r]));
const rows = [];
for (const c of cases) {
  const e = c.expect || {};
  if (!(e.mustAll?.length || e.anyOf?.length || e.mustNot?.length)) continue; // probe
  if (c.group === 'probe' || c.group === 'v41-probe') continue;
  const r = byId.get(c.id);
  const a = String(r?.answer || '');
  const okMust = (e.mustAll || []).every((k) => a.includes(k));
  const okAny = !(e.anyOf?.length) || e.anyOf.some((k) => a.includes(k));
  const okNot = (e.mustNot || []).every((k) => !a.includes(k));
  const pass = !!r && okMust && okAny && okNot;
  rows.push({ id: c.id, group: c.group, pass, ask: c.ask, a: a.replace(/\n/g, ' ').slice(0, 120), reason: !r ? 'missing' : pass ? '' : [okMust ? '' : 'mustAll', okAny ? '' : 'anyOf', okNot ? '' : 'mustNot'].filter(Boolean).join(',') });
}
const g = {};
for (const r of rows) { g[r.group] = g[r.group] || { pass: 0, n: 0 }; g[r.group].n++; if (r.pass) g[r.group].pass++; }
const passed = rows.filter((r) => r.pass).length;
console.log(`cases=${rows.length} pass=${passed} (${(passed / rows.length * 100).toFixed(1)}%)  missing=${rows.filter((r) => r.reason === 'missing').length}`);
console.log('byGroup ' + JSON.stringify(g));
fs.writeFileSync(resultFile.replace(/\.json$/, '.judge.json'), JSON.stringify(rows, null, 1));
if (process.argv.includes('--fails')) for (const r of rows.filter((x) => !x.pass)) console.log('FAIL', r.id, r.group, r.ask, '=>', r.a, '|', r.reason);
