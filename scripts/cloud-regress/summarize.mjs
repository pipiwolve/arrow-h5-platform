// 汇总 regress.mjs 的结果：按配置、套件、问题类型统计，并列出修好 / 退步 / 仍失败的用例。
// 用法: node summarize.mjs out/regress/base-legacy.json out/regress/cand-legacy.json ...
//       （成对比较：第 1、2 个文件为旧模式前后，第 3、4 个为动态变量模式前后）
import fs from 'node:fs';

const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const data = files.map((f) => {
  const name = f.split(/[\\/]/).pop().replace(/\.json$/, '');
  const r = JSON.parse(fs.readFileSync(f, 'utf8'));
  const byReason = {};
  for (const run of r.runs) for (const it of run.items) {
    for (const reason of it.reasons || []) {
      const key = reason.replace(/=.*$/, '').replace(/实际调了.*/, '').replace(/应为.*/, '').replace(/编造设备号.*/, '编造设备号').replace(/自行补房间.*/, '自行补房间').slice(0, 14);
      byReason[key] = (byReason[key] || 0) + 1;
    }
  }
  return { name, r, byReason };
});
const pct = (p, t) => (t ? `${p}/${t}` : '—');
const rate = (p, t) => (t ? `${Math.round((1000 * p) / t) / 10}%` : '—');

console.log('## 按配置');
console.log('| 配置 | 通过 | A 控制·知识 | B 抗误触发·边界 | C 多轮·场景·报修 | D 热更新 | 平均首响 |');
console.log('|---|---|---|---|---|---|---|');
for (const { name, r } of data) {
  const s = r.summary;
  const cell = (k) => { const b = s.bySuite[k]; return b ? `${pct(b.pass, b.total)}` : '—'; };
  console.log(`| ${name} | **${pct(s.pass, s.total)}（${rate(s.pass, s.total)}）** | ${cell('A')} | ${cell('B')} | ${cell('C')} | ${cell('D')} | ${s.avgFirstMs}ms |`);
}

const GROUP = (cat) => {
  const head = String(cat || '').split('-')[0];
  if (head === '控制') return '控制';
  if (['知识', '能力', '查询', '寒暄', '结束'].includes(head)) return '知识·查询·寒暄';
  if (head.startsWith('误')) return '抗误触发';
  if (['越界', '打断', '危险'].includes(head)) return '越界·边界';
  if (['多轮', '隐式意图', '故障'].includes(head)) return '多轮·隐式';
  if (['场景', '报修'].includes(head)) return '场景·报修';
  if (head === '热更新') return '热更新';
  return head || '其他';
};
console.log('\n## 按问题类型（通过率）');
const groups = [...new Set(data.flatMap(({ r }) => Object.values(r.cases).map((c) => GROUP(c.cat))))];
console.log(`| 类型 | ${data.map((d) => d.name).join(' | ')} |`);
console.log(`|---|${data.map(() => '---').join('|')}|`);
for (const g of groups) {
  const cells = data.map(({ r }) => {
    const list = Object.values(r.cases).filter((c) => GROUP(c.cat) === g);
    const p = list.reduce((a, c) => a + c.pass, 0);
    const t = list.reduce((a, c) => a + c.total, 0);
    return `${rate(p, t)}（${p}/${t}）`;
  });
  console.log(`| ${g} | ${cells.join(' | ')} |`);
}

console.log('\n## 失败原因出现次数');
const reasons = [...new Set(data.flatMap((d) => Object.keys(d.byReason)))].sort((a, b) => data.reduce((s, d) => s + (d.byReason[b] || 0), 0) - data.reduce((s, d) => s + (d.byReason[a] || 0), 0));
console.log(`| 原因 | ${data.map((d) => d.name).join(' | ')} |`);
console.log(`|---|${data.map(() => '---').join('|')}|`);
for (const k of reasons.slice(0, 14)) console.log(`| ${k} | ${data.map((d) => d.byReason[k] || 0).join(' | ')} |`);

for (let i = 0; i + 1 < data.length; i += 2) {
  const a = data[i], b = data[i + 1];
  const fixed = [], regressed = [], still = [];
  for (const [id, ca] of Object.entries(a.r.cases)) {
    const cb = b.r.cases[id];
    if (!cb) continue;
    if (ca.pass < ca.total && cb.pass === cb.total) fixed.push(`${id} ${ca.text}`);
    else if (cb.pass < cb.total && ca.pass === ca.total) regressed.push(`${id} ${cb.text}（${[...cb.reasons][0] || ''}）`);
    else if (cb.pass < cb.total) still.push(`${id} ${cb.pass}/${cb.total} ${cb.text}（${[...cb.reasons][0] || ''}）`);
  }
  console.log(`\n## ${a.name} → ${b.name}：修好 ${fixed.length}，退步 ${regressed.length}，仍失败 ${still.length}`);
  if (fixed.length) console.log('修好：' + fixed.map((x) => x.replace(/ .*/, '')).join('、'));
  if (regressed.length) console.log('退步：\n- ' + regressed.join('\n- '));
  if (still.length) console.log('仍失败：\n- ' + still.join('\n- '));
}

// 逐用例矩阵：每格是「通过次数/总次数」。加 --matrix 时输出，供报告附录使用。
if (process.argv.includes('--matrix')) {
  const names = data.map((d) => d.name);
  const ids = [...new Set(data.flatMap((d) => Object.keys(d.r.cases)))];
  console.log('\n## 逐用例通过次数');
  console.log(`| 编号 | 分类 | 用户原话 | ${names.join(' | ')} |`);
  console.log(`|---|---|---|---|${names.map(() => '---').join('|')}|`);
  for (const id of ids) {
    const first = data.find((d) => d.r.cases[id])?.r.cases[id];
    if (!first) continue;
    console.log(`| ${id} | ${first.cat} | ${first.text} | ${names.map((n) => { const c = data.find((d) => d.name === n).r.cases[id]; return c ? `${c.pass}/${c.total}` : '—'; }).join(' | ')} |`);
  }
}
