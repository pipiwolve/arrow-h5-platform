// 场景配置：指令表、风险规则、人设与设备目录。
// 设备目录优先读 IOT_FIXTURE_FILE；未设置时读仓库内置的 config/devices.sample.json（仅用于 mock/演示）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './src/env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = __dirname;
export const SCENARIO = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'scenario.json'), 'utf8'));

for (const k of ['id', 'brand', 'iot', 'agent', 'policy', 'commands', 'repair']) {
  if (!SCENARIO[k]) throw new Error(`config/scenario.json 缺字段：${k}`);
}

const ENV = loadEnv(ROOT);
if (ENV.IOT_HOME_ID) SCENARIO.iot.homeId = Number(ENV.IOT_HOME_ID);
// RAG 执行器（{{sys_rag.productKb()}}）建连参数：默认取 config/scenario.json 的 rag 段。
// RAG_KB_IDS 逗号分隔；none/off 表示关闭（不传 ragCfgs）；RAG_TOPK 默认 3；RAG_CFG_ID 默认 productKb。
const rag = SCENARIO.rag || (SCENARIO.rag = { id: 'productKb', kbIds: [], topK: 3 });
if (ENV.RAG_CFG_ID) rag.id = String(ENV.RAG_CFG_ID).trim();
if (ENV.RAG_TOPK !== undefined && ENV.RAG_TOPK !== '') {
  const n = Number(ENV.RAG_TOPK);
  if (Number.isFinite(n) && n > 0) rag.topK = Math.floor(n);
}
if (ENV.RAG_KB_IDS !== undefined) {
  const raw = String(ENV.RAG_KB_IDS).trim();
  rag.kbIds = /^(none|off|0|false)$/i.test(raw) ? [] : raw.split(',').map((s) => s.trim()).filter(Boolean);
}
const fixtureFile = ENV.IOT_FIXTURE_FILE
  ? path.resolve(ROOT, ENV.IOT_FIXTURE_FILE)
  : path.join(ROOT, 'config', 'devices.sample.json');
if (!fs.existsSync(fixtureFile)) throw new Error(`找不到设备清单：${fixtureFile}`);

export const DEVICES = JSON.parse(fs.readFileSync(fixtureFile, 'utf8'));
export const FIXTURE_NAME = path.basename(fixtureFile, '.json');
