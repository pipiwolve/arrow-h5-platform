// 判定 rag-probe / run-v41-prod 结果 JSON：支持 expect.{mustAll,anyOf,mustNot,fc,say,noFc,maxChars}
// 用法: node judge.mjs <result.json> <cases.json> [out-judged.json]
import fs from 'node:fs';

const [resFile, casesFile, outFile] = process.argv.slice(2);
const res = JSON.parse(fs.readFileSync(resFile, 'utf8'));
const casesRaw = JSON.parse(fs.readFileSync(casesFile, 'utf8'));
const cases = Array.isArray(casesRaw) ? casesRaw : casesRaw.cases;
const byId = new Map(cases.map((c) => [c.id, c]));
const rows = res.results || res.cases || res.rows || [];
const norm = (s) => String(s ?? '').replace(/\s+/g, '').replace(/[～~]/g, '-').replace(/[–—]/g, '-').replace(/到|至/g, '-')
  .replace(/摄氏度/g, '℃').replace(/度/g, '℃').replace(/毫米/g, 'mm').replace(/厘米/g, 'cm')
  .replace(/兆帕/g, 'MPa').replace(/千帕/g, 'kPa').replace(/毫升/g, 'ml').replace(/(\d)升/g, '$1L').replace(/(\d)米/g, '$1m').toLowerCase();
const hit = (t, x) => t.includes(norm(x));
const out = [];
for (const r of rows) {
  const c = byId.get(r.id);
  if (!c) continue;
  const e = c.expect || {};
  const text = r.a ?? r.text ?? r.answer ?? '';
  const t = norm(text);
  const why = [];
  if (e.mustAll) for (const x of e.mustAll) if (!hit(t, x)) why.push('缺 ' + x);
  if (e.anyOf && e.anyOf.length && !e.anyOf.some((x) => hit(t, x))) why.push('缺任一 ' + e.anyOf.join('/'));
  if (e.mustNot) for (const x of e.mustNot) if (hit(t, x)) why.push('禁含 ' + x);
  if (e.say) for (const x of e.say) if (!hit(t, x)) why.push('缺话术 ' + x);
  if (e.noFc && r.fc) why.push('不应有 fc ' + JSON.stringify(r.fc));
  if (e.maxChars && String(text).length > e.maxChars) why.push(`超长 ${String(text).length}>${e.maxChars}`);
  if (e.fc) {
    const a = r.fc && r.fc.action;
    if (a !== e.fc.action) why.push(`fc=${a ?? '无'} 期望 ${e.fc.action}`);
  }
  out.push({ id: r.id, group: c.group, say: r.say || c.say, a: text, fc: r.fc || null, licPass: r.licPass, firstMs: r.firstMs, timedOut: r.timedOut, ok: why.length === 0, why });
}
const pass = out.filter((x) => x.ok).length;
const p50s = out.map((x) => x.firstMs).filter((x) => typeof x === 'number').sort((a, b) => a - b);
const p50 = p50s.length ? p50s[Math.floor(p50s.length / 2)] : null;
const summary = { at: new Date().toISOString(), source: resFile, pass, total: out.length, p50, cases: out };
console.log(JSON.stringify({ pass, total: out.length, p50, fails: out.filter((x) => !x.ok).map((x) => ({ id: x.id, why: x.why, a: x.a })) }, null, 1));
if (outFile) fs.writeFileSync(outFile, JSON.stringify(summary, null, 1), 'utf8');
