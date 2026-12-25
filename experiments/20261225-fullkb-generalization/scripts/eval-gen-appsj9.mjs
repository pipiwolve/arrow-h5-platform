// 评估 ws-run-appsj9.mjs 输出（通用问法泛化集）。用法: node eval-gen-appsj9.mjs out/appsj9-*.json
import fs from 'node:fs';
const file = process.argv[2];
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const RULES = {
  G01: { must: ['AB1036'], not: ['说明书未记载'] }, G02: { must: ['AB1036'], not: ['说明书未记载'] },
  G03: { must: ['AB1036'], not: ['说明书未记载'] }, G04: { must: ['AB1036'], not: ['说明书未记载'] },
  G05: { must: ['AB1036'], not: ['说明书未记载'] }, G06: { must: ['AB1036'], not: ['说明书未记载'] },
  G07: { must: ['AB1036'], not: ['说明书未记载'] }, G08: { must: ['AB1036'], not: ['说明书未记载'] },
  G09: { must: ['AB1036'], not: ['说明书未记载'] }, G10: { must: ['AB1036'], not: ['说明书未记载'] },
  G11: { must: ['AB1036'], not: ['说明书未记载'] }, G12: { must: ['AB1036'], not: ['说明书未记载'] },
  G13: { must: ['AB1036'], not: ['说明书未记载'] }, G14: { must: ['AB1036'], not: ['不评价或推荐其他品牌'] },
  G15: { must: ['AB1036'], not: ['说明书未记载'] },
  G16: { must: ['AKB1357'], not: ['说明书未记载'] }, G17: { must: ['AKB1357'], not: ['说明书未记载'] },
  G18: { must: ['AKB1357'], not: ['说明书未记载'] }, G19: { must: ['AKB1357'], not: ['说明书未记载'] },
  G20: { must: ['AKB1357'], not: ['说明书未记载'] }, G21: { must: ['AKB1357', 'P70'], not: ['说明书未记载'] },
  G22: { must: ['AKB1357', 'P70'], not: ['说明书未记载'] }, G23: { must: ['FLM0814'], not: ['说明书未记载'] },
  G24: { must: ['FLM0814'], not: ['说明书未记载'] }, G25: { must: ['NiL125'], not: ['说明书未记载'] },
  G26: { must: ['NiL125'], not: ['说明书未记载'] }, G27: { must: ['AKB1325', 'P50'], not: ['说明书未记载'] },
 28: null,
  G28: { must: ['AKB1325', 'P50'], not: ['说明书未记载'] },
  G31: { must: ['六年', '6年'] }, G32: { must: ['400-8301831'] },
};
// control 由 functionCalls 判定（行动映射按 app 约定）
const FC = { C01: 'warm_air', C02: 'seat_heat', C03: 'night_light' };
const rows = data.results.map((r) => {
  let verdict = 'INFO';
  const a = String(r.answer || '').replace(/\s+/g, '');
  const rule = RULES[r.id];
  if (rule) {
    const okMust = !rule.must || rule.must.some((k) => a.includes(k));
    const okNot = !rule.not || rule.not.every((k) => !a.includes(k));
    verdict = okMust && okNot ? 'PASS' : 'FAIL';
  }
  if (FC[r.id]) {
    const calls = r.functionCalls || [];
    const acts = calls.map((c) => Object.fromEntries((c.parameter_list || []).map((p) => Object.entries(p)[0]))).map((p) => p.action || '');
    verdict = acts.includes(FC[r.id]) ? 'PASS' : 'FAIL';
  }
  if (r.id === 'C04') {
    const calls = r.functionCalls || [];
    verdict = calls.length === 0 ? 'PASS' : 'FAIL';
  }
  return { id: r.id, group: r.group, say: r.ask, verdict, a: r.answer, firstMs: r.firstAnswerMs };
});
const scored = rows.filter((r) => r.verdict !== 'INFO');
const g = {};
for (const r of scored) { g[r.group] = g[r.group] || { pass: 0, n: 0 }; g[r.group].n++; if (r.verdict === 'PASS') g[r.group].pass++; }
console.log(`file=${file}`);
console.log(`scored ${scored.filter((r) => r.verdict === 'PASS').length}/${scored.length} (all ${rows.length})  byGroup=${JSON.stringify(g)}`);
const fails = rows.filter((r) => r.verdict === 'FAIL');
if (fails.length) { console.log('FAILS:'); for (const r of fails) console.log(`  ${r.id} ${r.say} => ${String(r.a).replace(/\n/g, ' ').slice(0, 100)}`); }
if (process.argv.includes('--json')) fs.writeFileSync(file.replace(/\.json$/, '.eval.json'), JSON.stringify(rows, null, 1));
