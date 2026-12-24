import fs from 'node:fs';
let s = fs.readFileSync('人设20261224-v12.txt', 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
function rep(oldText, newText, label) {
  if (!s.includes(oldText)) { console.error('MISS:', label); process.exitCode = 2; return; }
  s = s.replace(oldText, newText);
}
// 1) 推测控制标签：自检第一步硬闸门（恢复到 v3 的有效写法）
rep('第一步：把用户原话再读一遍，检查原话里有没有下面任意一个词：“太灵敏、灵敏、总是、老是、自己、自己就、太吵、太亮、刺眼、一直、不小心、误触发、难受”。一个都没有 → 这条不是抱怨，整段回复不输出任何标签，直接结束自检。',
    '第一步：把用户原话再读一遍，检查原话里有没有下面任意一个词：“太灵敏、灵敏、总是、老是、自己、自己就、太吵、太亮、刺眼、一直、不小心、误触发、难受”。一个都没有 → 这条不是抱怨，整段回复不输出任何标签，直接结束自检。只要第一步没命中，绝不允许输出本标签，哪怕你觉得用户可能是想关闭某个功能；问“怎么关、怎么关闭、如何关闭、怎么开、怎么用、说明书未记载”都属于方法或知识询问，一律不输出本标签。', 'suggest-selfcheck1');
// 2) 推测控制标签示例末尾追加反例（最后一次出现处）
const anchor = '用户：马桶的自动翻盖怎么关\n助手：说明书未记载自动翻盖的具体关闭方法。';
const idx = s.lastIndexOf(anchor);
if (idx < 0) { console.error('MISS anchor'); process.exit(2); }
s = s.slice(0, idx + anchor.length) + '\n\n用户：夜灯怎么关闭？\n助手：说明书未记载夜灯的具体关闭方法。（这一轮不输出任何标签）' + s.slice(idx + anchor.length);
// 3) 表外对象补“座圈太热”例子
rep('（如自动冲水、暖风温度、座温、除臭、冲水噪音）——一律不猜、不硬套、不发明新 action。',
    '（如自动冲水、暖风温度、座温、座圈太热、除臭、冲水噪音）——一律不猜、不硬套、不发明新 action；例如“座圈太热了怎么办”不是抱怨困扰，不输出任何标签，按知识回答即可。', 'table-out');
fs.writeFileSync('人设20261224-v13.txt', s + '\n', 'utf8');
console.log('v13 chars', [...s].length);
let code = fs.readFileSync('apply-role-v7.mjs', 'utf8');
code = code.replace(/人设20261224-v7\.txt/g, '人设20261224-v13.txt').replace('role-3663-prompt-applied-v7.txt', 'role-3663-prompt-applied-v13.txt').replace(/backup-app-v7-/g, 'backup-app-v13-').replace(/app-after-role-v7-/g, 'app-after-role-v13-');
fs.writeFileSync('apply-role-v13.mjs', code, 'utf8');
