// 把候选配置落到应用级（appsj9ix04c8f57）。每一步只改一个字段，改前备份，改后回读校验，可单独回滚。
// 先在实例级用 regress.mjs --cand 验证通过，再执行。不打印任何密钥。
//   node apply-candidate.mjs status
//   node apply-candidate.mjs bind <模板id>        只改 functionTemplateId
//   node apply-candidate.mjs role <人设文件>       只改默认角色的 prompt（补传 voiceId / ttsType / vcnLanguage）
//   node apply-candidate.mjs rollback-bind <模板id>
//   node apply-candidate.mjs rollback-role <角色备份json>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from '../../../../03-卫浴中控-固件与交付/固件联调/console-api.mjs';

const APPID = 'appsj9ix04c8f57';
const here = path.dirname(fileURLToPath(import.meta.url));
const backupDir = path.join(here, '..', 'out', 'app-backup');
fs.mkdirSync(backupDir, { recursive: true });
const [mode, arg] = process.argv.slice(2);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

async function readApp() {
  const r = await call('GET', `/api/v1/apps/${APPID}`);
  if (r.status !== 200) throw new Error(`GET app HTTP ${r.status}: ${r.text.slice(0, 200)}`);
  return JSON.parse(r.text);
}

function summary(app) {
  const role = (app.llm?.roles || [])[0] || {};
  return {
    enableMemory: app.llm?.enableMemory,
    functionTemplateId: app.llm?.functionTemplateId,
    roleId: role.id, roleName: role.name, promptLen: (role.prompt || '').length,
    promptHead: (role.prompt || '').slice(0, 24).replace(/\n/g, ' '),
    voiceId: role.voiceId, ttsType: role.ttsType, vcnLanguage: role.vcnLanguage,
  };
}

function backup(app, tag) {
  const file = path.join(backupDir, `app-${APPID}-${tag}-${stamp()}.json`);
  fs.writeFileSync(file, JSON.stringify(app), 'utf8');
  return file;
}

const app = await readApp();
if (mode === 'status' || !mode) {
  console.log(JSON.stringify(summary(app), null, 1));
} else if (mode === 'bind' && arg) {
  const file = backup(app, 'before-bind');
  const r = await call('PUT', `/api/v1/apps/${APPID}/llm`, '', { type: 'SYSTEM', functionTemplateId: Number(arg) });
  const after = summary(await readApp());
  console.log(JSON.stringify({ action: 'bind', from: app.llm?.functionTemplateId, to: Number(arg), http: r.status, backup: file, after }, null, 1));
} else if (mode === 'rollback-bind' && arg) {
  const r = await call('PUT', `/api/v1/apps/${APPID}/llm`, '', { type: 'SYSTEM', functionTemplateId: Number(arg) });
  console.log(JSON.stringify({ action: 'rollback-bind', to: Number(arg), http: r.status, after: summary(await readApp()) }, null, 1));
} else if (mode === 'role' && arg) {
  const role = (app.llm?.roles || [])[0];
  if (!role) throw new Error('应用没有角色');
  const file = backup(app, 'before-role');
  const prompt = fs.readFileSync(arg, 'utf8');
  // updateItems 会整体覆盖角色项：voiceId / ttsType / vcnLanguage 不补传会被清空。这里沿用读到的原值，只换 prompt。
  const r = await call('PUT', `/api/v1/apps/${APPID}/llm`, '', { type: 'SYSTEM', role: { updateItems: [{ ...role, prompt }] } });
  const after = summary(await readApp());
  console.log(JSON.stringify({ action: 'role', http: r.status, promptLen: prompt.length, backup: file, after }, null, 1));
} else if (mode === 'rollback-role' && arg) {
  const role = JSON.parse(fs.readFileSync(arg, 'utf8')).llm?.roles?.[0];
  if (!role?.prompt) throw new Error('备份里没有角色');
  const current = (app.llm?.roles || [])[0];
  const r = await call('PUT', `/api/v1/apps/${APPID}/llm`, '', { type: 'SYSTEM', role: { updateItems: [{ ...current, prompt: role.prompt }] } });
  console.log(JSON.stringify({ action: 'rollback-role', http: r.status, promptLen: role.prompt.length, after: summary(await readApp()) }, null, 1));
} else {
  console.log('usage: status | bind <tplId> | role <file> | rollback-bind <tplId> | rollback-role <backup.json>');
}
