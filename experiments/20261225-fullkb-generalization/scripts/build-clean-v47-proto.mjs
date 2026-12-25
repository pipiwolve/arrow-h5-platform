// clean-v47 原型：针对「全量知识库泛化」做的最小语料实验（仅改箭牌-产品推介-清洗.md 的问题写法）。
// 原则：检索是「问题→卡片」的语义匹配，泛化问法（介绍一下/是啥产品/有啥功能/怎么样）要能落到同一条焦点卡上。
//  1) 产品档案卡 Q 扩写常见口语问法（是什么产品 / 是啥产品 / 介绍一下 / 怎么样 / 有什么功能 / 有啥功能）
//  2) 核心卖点卡 Q 补 功能 问法
//  3) 「…」介绍是什么？ → 「…」是什么？  （去掉与泛化问句「介绍一下」竞争字面的“介绍”）
// 用法: node build-clean-v47-proto.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/执行器与动态变量-20261216/qa-20261224-newdocs/clean-v46';
const OUT = 'C:/Users/cpj/Documents/箭牌智家AI助手/90-附件与临时/全量知识库泛化-20261225/clean-v47-proto';
const DRY = process.argv.includes('--dry');

fs.mkdirSync(path.join(OUT, '箭牌'), { recursive: true });
for (const f of fs.readdirSync(path.join(SRC, '箭牌'))) {
  if (f !== '箭牌-产品推介-清洗.md') fs.copyFileSync(path.join(SRC, '箭牌', f), path.join(OUT, '箭牌', f));
}
const srcFile = path.join(SRC, '箭牌', '箭牌-产品推介-清洗.md');
const text = fs.readFileSync(srcFile, 'utf8').replace(/\r\n/g, '\n');

// 卡片以空行分隔；保持原始顺序与正文
const blocks = text.split(/\n\n+/);
const stats = { total: 0, profile: 0, selling: 0, jieshao: 0, over470: 0, maxLen: 0 };
const outBlocks = [];
for (const b of blocks) {
  if (!b.startsWith('Q：')) { outBlocks.push(b); continue; }
  stats.total++;
  const m = b.match(/^Q：(.+?) 是什么产品？\nA：([\s\S]*)$/);
  if (m) {
    const label = m[1];
    const q = `Q：${label} 是什么产品？是啥产品？介绍一下？怎么样？有什么功能？有啥功能？`;
    const nb = `${q}\nA：${m[2]}`;
    stats.profile++;
    outBlocks.push(nb);
    continue;
  }
  const sm = b.match(/^Q：(.+?)（([^（）]+)） 的核心卖点和卖点分类有哪些？\nA：([\s\S]*)$/) || b.match(/^Q：([A-Za-z0-9\-（）\u4e00-\u9fa5]+) 的核心卖点和卖点分类有哪些？\nA：([\s\S]*)$/);
  if (b.includes('的核心卖点和卖点分类有哪些？\nA：')) {
    const nb = b.replace('的核心卖点和卖点分类有哪些？\nA：', '的核心卖点、卖点分类和主要功能有哪些？有什么功能？有啥功能？\nA：');
    stats.selling++;
    outBlocks.push(nb);
    continue;
  }
  if (b.includes('介绍是什么？')) {
    const nb = b.replace(/介绍是什么？/g, '是什么？');
    stats.jieshao++;
    outBlocks.push(nb);
    continue;
  }
  outBlocks.push(b);
}
let out = outBlocks.join('\n\n');
// Ensure ≤470 chars per card（与 clean-v46 约束一致）
for (const b of out.split(/\n\n+/)) { if (b.startsWith('Q：')) { if (b.length > 470) stats.over470++; stats.maxLen = Math.max(stats.maxLen, b.length); } }
console.log(JSON.stringify(stats));
if (DRY) process.exit(0);
fs.writeFileSync(path.join(OUT, '箭牌', '箭牌-产品推介-清洗.md'), out, 'utf8');
// quick preview
for (const kw of ['是什么产品？是啥产品', '主要功能有哪些', '产品视图」是什么']) {
  const i = out.indexOf(kw);
  console.log('\n---', kw, '---\n', i >= 0 ? out.slice(Math.max(0, i - 60), i + 160) : '(none)');
}
console.log('written bytes', Buffer.byteLength(out));
