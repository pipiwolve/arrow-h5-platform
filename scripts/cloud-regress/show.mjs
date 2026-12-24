// 打印回归结果里每条用例的函数调用、回复和失败原因。用法: node show.mjs out/regress/<tag>.json [--fail] [--ids C11,C11B]
import fs from 'node:fs';

const file = process.argv[2];
const onlyFail = process.argv.includes('--fail');
const ids = (process.argv.includes('--ids') ? process.argv[process.argv.indexOf('--ids') + 1] : '').split(',').filter(Boolean);
const r = JSON.parse(fs.readFileSync(file, 'utf8'));
console.log(`== ${file.split(/[\\/]/).pop()}: ${r.summary.pass}/${r.summary.total}（首响 ${r.summary.avgFirstMs}ms）`);
for (const run of r.runs) {
  for (const it of run.items) {
    if (it.type === 'setVar' || (onlyFail && it.pass) || (ids.length && !ids.includes(it.id))) continue;
    const fn = it.fns.map((x) => `${x.name}(${Object.entries(x.params).map(([k, v]) => `${k}=${String(v).slice(0, 18)}`).join(',')})`).join(' ') || '无';
    const answer = it.answers.join(' ／ ').slice(0, 150) || '(空)';
    console.log(`  rep${run.rep} ${it.id} ${it.pass ? '✓' : '✗'} | fn: ${fn} | 答: ${answer}${it.pass ? '' : ` | ${it.reasons.join('；')}`}`);
  }
}
