// 只读：GET 应用全量配置与 Function 模板，保存到本线程 scratch 的 out/。不做任何 PUT/POST/DELETE。
// 用法: node cloud-read.mjs [appId] [tag]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call } from '../../../../03-卫浴中控-固件与交付/固件联调/console-api.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, '..', 'out');
fs.mkdirSync(outDir, { recursive: true });
const APPID = process.argv[2] || 'appsj9ix04c8f57';
const tag = process.argv[3] || new Date().toISOString().replace(/[:.]/g, '-');

const app = await call('GET', `/api/v1/apps/${APPID}`);
fs.writeFileSync(path.join(outDir, `app-${APPID}-${tag}.json`), app.text, 'utf8');
let cfg = {};
try { cfg = JSON.parse(app.text); } catch {}
const llm = cfg.llm || {};
const role = (llm.roles || [])[0] || {};
console.log('APP', APPID, 'HTTP', app.status, 'bytes', app.text.length);
console.log('topLevelKeys:', Object.keys(cfg).join(','));
console.log(JSON.stringify({
  type: cfg.type, llmType: llm.type, model: role.model,
  functionTemplateId: llm.functionTemplateId, topicTemplateId: llm.topicTemplateId,
  ragIntentTemplateId: llm.ragIntentTemplateId, mcpTemplateIdList: llm.mcpTemplateIdList,
  enableMemory: llm.enableMemory, enableContent: llm.enableContent,
  enableCloudTimer: llm.enableCloudTimer, enableImageGenerate: llm.enableImageGenerate,
  memoryComponentVisible: llm.memoryComponentVisible,
  role: { id: role.id, name: role.name, promptLen: (role.prompt || '').length,
    hasHomeDevices: (role.prompt || '').includes('{{home_devices}}'),
    hasRosterRule: (role.prompt || '').includes('【家庭设备】'), maxContextTurns: role.max_context_turns },
  asr: cfg.asr, tts: cfg.tts,
}, null, 1));

const tplId = llm.functionTemplateId;
if (tplId) {
  const tpl = await call('GET', `/api/v1/function_templates/${tplId}`);
  fs.writeFileSync(path.join(outDir, `tpl-${tplId}-${tag}.json`), tpl.text, 'utf8');
  let t = {};
  try { t = JSON.parse(tpl.text); } catch {}
  console.log('TEMPLATE', tplId, 'HTTP', tpl.status, 'keys:', Object.keys(t).join(','));
  for (const fn of t.functions || t.functionList || []) {
    console.log(`\n[fn] ${fn.name || fn.functionName} | ${fn.callMode || ''} | 执行前确认=${fn.needConfirm ?? fn.confirm ?? ''}`);
    console.log('  desc:', String(fn.description || '').slice(0, 400));
    for (const p of fn.parameters || fn.parameterList || fn.params || []) {
      console.log(`  - ${p.name || p.parameterName}: ${p.type || ''} required=${p.required ?? p.isRequired ?? ''} | ${String(p.description || '').slice(0, 220)}`);
    }
  }
}
