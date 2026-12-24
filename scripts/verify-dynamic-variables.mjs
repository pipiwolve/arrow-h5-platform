// 验证动态变量 {{home_devices}} 在 appsj9ix04c8f57（箭牌AI助手，SDK_MSG 模式）上的端到端运行效果：
// 1. 建连 cfg.variables 注入 home_devices（不含任何【家庭设备】拼接）
// 2. 验证「家里有哪些设备」→ 精准答出动态变量中的设备
// 3. 验证「打开镜柜夜灯」→ 触发 control_device [F] 帧（不污染 query，不需要前端截断回声）
// 4. 验证「马桶自动润瓷有什么用」→ 走知识库问答，不误触发 control_device
// 5. 验证会话中 [SET]:[VARIABLES] 实时更新 home_devices 后，再问「家里有哪些设备」立即生效
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const APPID = 'appsj9ix04c8f57';
const backupRoles = JSON.parse(fs.readFileSync('arrow-h5-platform/out/role-3663-backup.json', 'utf8'));
const basePrompt = backupRoles[0].prompt;

// 在本地测试实例级 sceneRoleCfg 中注入 {{home_devices}}，完全不修改线上控制台角色 3663
const testPrompt = basePrompt.replace(
  '#角色设定\n你是箭牌智家助手，服务这个家庭已经接入的卫浴设备。语气短，一次只处理一件事。',
  '#角色设定\n你是箭牌智家助手，服务这个家庭已经接入的卫浴设备。语气短，一次只处理一件事。\n\n#当前家庭已接入的设备\n{{home_devices}}\n（若用户询问家里有哪些设备，直接按以上清单简洁回答。）'
);

const initialDevices = 'AQW11838-R-AM智能浴霸(浴霸/离线)、11楼1325马桶(马桶/在线)、XL智能镜柜(镜柜/离线)';
const updatedDevices = '主卫智能马桶(马桶/在线)、客卫智能镜柜(镜柜/在线)';

const steps = [
  { type: 'ask', text: '我家里现在接入了哪些设备？' },
  { type: 'ask', text: '打开镜柜夜灯' },
  { type: 'ask', text: '马桶自动润瓷有什么用？' },
  { type: 'setVar', vars: { home_devices: updatedDevices } },
  { type: 'ask', text: '现在我家里接入了哪些设备？' },
];

const cfg = {
  user_id: DEVID,
  audiocodec: 'opus',
  aoco: true,
  variables: {
    home_devices: initialDevices,
  },
};

const url = `ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
const t0 = Date.now();
const ts = () => `[${String(Date.now() - t0).padStart(6)}ms]`;

const ws = new WebSocket(url, { handshakeTimeout: 15000 });
let idx = -1;
let timer = null;
const results = [];
let currentRec = null;

function next() {
  idx++;
  if (idx >= steps.length) {
    console.log('\n=== SUMMARY ===');
    console.log(JSON.stringify(results, null, 2));
    ws.close();
    setTimeout(() => process.exit(0), 300);
    return;
  }
  const step = steps[idx];
  if (step.type === 'setVar') {
    const frame = `[SET]:[VARIABLES]:${JSON.stringify(step.vars)}`;
    console.log(`${ts()} >>> SEND ${frame}`);
    ws.send(frame);
    results.push({ step: idx + 1, type: 'setVar', vars: step.vars });
    setTimeout(next, 1200);
    return;
  }
  currentRec = { step: idx + 1, query: step.text, answers: [], functions: [] };
  results.push(currentRec);
  console.log(`${ts()} >>> SEND [T]:${step.text}`);
  ws.send(`[T]:${step.text}`);
  clearTimeout(timer);
  timer = setTimeout(next, 14000);
}

ws.on('unexpected-response', (_req, res) => {
  console.error(`${ts()} HTTP ${res.statusCode}`);
  process.exit(2);
});
ws.on('open', () => console.log(`${ts()} WS OPEN`));
ws.on('close', (code) => console.log(`${ts()} WS CLOSE ${code}`));
ws.on('error', (err) => console.error(`${ts()} WS ERR ${err.message}`));

ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const s = data.toString('utf8');
  if (s.startsWith('[E]:[LIC]:[MUST]')) {
    ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`);
    console.log(`${ts()} >>> LIC ACTIVE SENT`);
    return;
  }
  if (s.startsWith('[A]:[M]:')) return;
  console.log(`${ts()} <<< ${s}`);
  if (s.includes('[LIC]:[RES]:[PASS]')) {
    setTimeout(next, 1000);
    return;
  }
  if (currentRec && s.startsWith('[A]:')) {
    currentRec.answers.push(s.replace(/^\[A\]:/, ''));
  }
  if (currentRec && s.startsWith('[F]:')) {
    currentRec.functions.push(s);
    // 模拟端侧收到 [F] 后回传执行回执（不真打设备）
    try {
      const outer = JSON.parse(s.slice(4));
      if (outer.content) {
        const reply = `[F]:${JSON.stringify({
          session_id: outer.session_id || '',
          result: 'ok',
          post_function: [{ type: 'text', content: '已为您准备好镜柜夜灯控制卡片。' }],
        })}`;
        console.log(`${ts()} >>> REPLY ${reply}`);
        ws.send(reply);
      }
    } catch {}
  }
  if (s.includes('TTS_END_SPEAKING')) {
    clearTimeout(timer);
    timer = setTimeout(next, 1200);
  }
});
