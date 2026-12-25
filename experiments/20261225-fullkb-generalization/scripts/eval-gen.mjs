// 泛化测试集评估：读取 rag-probe 的 JSON 输出，按「是否答到对应型号/事实」打分。
// 用法: node eval-gen.mjs <out/rag-probe-*.json> [--md]
import fs from 'node:fs';

const file = process.argv[2];
if (!file) { console.error('usage: node eval-gen.mjs <rag-probe-*.json>'); process.exit(1); }
const data = JSON.parse(fs.readFileSync(file, 'utf8'));

const RULES = {
  G01: { must: ['AB1036'], not: ['说明书未记载'] },
  G02: { must: ['AB1036'], not: ['说明书未记载'] },
  G03: { must: ['AB1036'], not: ['说明书未记载'] },
  G04: { must: ['AB1036'], not: ['说明书未记载'] },
  G05: { must: ['AB1036'], not: ['说明书未记载'] },
  G06: { must: ['AB1036'], not: ['说明书未记载'] },
  G07: { must: ['AB1036'], not: ['说明书未记载'] },
  G08: { must: ['AB1036'], not: ['说明书未记载'] },
  G09: { must: ['AB1036'], not: ['说明书未记载'] },
  G10: { must: ['AB1036'], not: ['说明书未记载'] },
  G11: { must: ['AB1036'], not: ['说明书未记载'] },
  G12: { must: ['AB1036'], not: ['说明书未记载'] },
  G13: { must: ['AB1036'], not: ['说明书未记载'] },
  G14: { must: ['AB1036'], not: ['不评价或推荐其他品牌'] },
  G15: { must: ['AB1036'], not: ['说明书未记载'] },
  G16: { must: ['AKB1357'], not: ['说明书未记载'] },
  G17: { must: ['AKB1357'], not: ['说明书未记载'] },
  G18: { must: ['AKB1357'], not: ['说明书未记载'] },
  G19: { must: ['AKB1357'], not: ['说明书未记载'] },
  G20: { must: ['AKB1357'], not: ['说明书未记载'] },
  G21: { must: ['AKB1357', 'P70'], not: ['说明书未记载'] },
  G22: { must: ['AKB1357', 'P70'], not: ['说明书未记载'] },
  G23: { must: ['FLM0814'], not: ['说明书未记载'] },
  G24: { must: ['FLM0814'], not: ['说明书未记载'] },
  G25: { must: ['NiL125'], not: ['说明书未记载'] },
  G26: { must: ['NiL125'], not: ['说明书未记载'] },
  G27: { must: ['AKB1325', 'P50'], not: ['说明书未记载'] },
  G28: { must: ['AKB1325', 'P50'], not: ['说明书未记载'] },
  G31: { must: ['六年', '6年'] },
  G32: { must: ['400-8301831'] },
  C01: { fc: { action: 'warm_air', operation: 'on' } },
  C02: { fc: { action: 'seat_heat' } },
  C03: { fc: { action: 'night_light', operation: 'on' } },
  C04: { say: ['这个请在箭牌App里设置'], noFc: true },
};

const rows = data.results.map((r) => {
  const rule = RULES[r.id];
  let verdict = 'INFO';
  const a = (r.a || '').replace(/\s+/g, '');
  if (rule) {
    const okMust = !rule.must || rule.must.some((k) => a.includes(k));
    const okNot = !rule.not || rule.not.every((k) => !a.includes(k));
    let ok = okMust && okNot;
    if (rule.fc) {
      const f = r.fc || {};
      ok = Object.entries(rule.fc).every(([k, v]) => (k === 'action' ? [f.action, f.feature, f.name].filter(Boolean).some((x) => String(x).toLowerCase() === v.toLowerCase()) : String(f[k] || '').toLowerCase() === v.toLowerCase()));
    }
    if (rule.say) ok = ok && rule.say.some((k) => a.includes(k.replace(/\s+/g, '')));
    if (rule.noFc) ok = ok && !r.fc;
    verdict = ok ? 'PASS' : 'FAIL';
  }
  return { id: r.id, group: r.group, say: r.say, verdict, a: r.a, fc: r.fc, firstMs: r.firstMs };
});

const scored = rows.filter((r) => r.verdict !== 'INFO');
const by = (k) => {
  const g = {};
  for (const r of scored) { const key = r.group || k; g[key] = g[key] || { pass: 0, n: 0 }; g[key].n++; if (r.verdict === 'PASS') g[key].pass++; }
  return g;
};
console.log(`file=${file}`);
console.log(`scored ${scored.filter((r) => r.verdict === 'PASS').length}/${scored.length}  (all ${rows.length})`);
console.log('by group:', JSON.stringify(by()));
for (const r of rows) console.log(`${r.verdict === 'PASS' ? 'P' : r.verdict === 'FAIL' ? 'F' : '-'} ${r.id} [${r.group}] ${r.say} => ${String(r.a).slice(0, 90)}${r.fc ? ' FC=' + JSON.stringify(r.fc) : ''}`);
if (process.argv.includes('--json')) {
  fs.writeFileSync(file.replace(/\.json$/, '.eval.json'), JSON.stringify(rows, null, 1));
}
