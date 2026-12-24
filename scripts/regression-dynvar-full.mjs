// 全量泛化回归验证脚本（appsj9ix04c8f57）：
// 套件 1（Dynamic Variables 模式）：模拟小程序/App/新版 H5，建连传 cfg.variables.home_devices，纯原话发 [T]，并测试中途 [SET]:[VARIABLES] 刷新、多轮对话、设备控制、知识库问答、抗误触发、场景创建、报修。
// 套件 2（Legacy Web H5 兼容模式）：模拟当前线上 https://129.204.5.91/ 网页（不传 variables，每轮在 [T] 后附【家庭设备】上下文），验证修改控制台后对原网页零破坏。
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const APPID = 'appsj9ix04c8f57';

const INITIAL_DEVICES = 'AQW11838-R-AM智能浴霸(浴霸/离线)、11楼1325马桶(马桶/在线)、XL智能镜柜(镜柜/离线)';
const UPDATED_DEVICES = '主卫智能马桶(马桶/在线)、客卫智能镜柜(镜柜/在线)';

const LEGACY_ROSTER = `【家庭设备】这是家庭设备目录和软件适配表，仅作为上下文。实际可选设备由后端重新查询。
- 设备号 ARROW0217833154885800；品类编码 02；AQW11838-R-AM智能浴霸 浴霸 离线；软件适配 switch_warm_air
- 设备号 ARROW0117866743127370；品类编码 01；11楼1325马桶 马桶 在线；软件适配 switch_watering,switch_night_light,switch_auto_closing,switch_kicking,switch_auto_oiling_porcelain,switch_onoff
- 设备号 ARROW0617918533761310；品类编码 06；XL智能镜柜 镜柜 离线；软件适配 switch_night_light,switch_onoff`;

function parseFn(raw) {
  try {
    const outer = JSON.parse(raw.slice(4));
    if (outer && (outer.result === 'ok' || outer.result === 'error') && !outer.content) return null;
    const content = typeof outer.content === 'string' ? JSON.parse(outer.content) : outer.content;
    const params = {};
    for (const item of (content.parameter_list || [])) {
      if (item && typeof item === 'object') Object.assign(params, item);
    }
    return {
      sessionId: outer.session_id || '',
      name: content.function_name || content.name || '',
      params,
      query: outer.query || '',
    };
  } catch {
    return null;
  }
}

function runSuite({ suiteName, cfg, steps, appendRoster = false }) {
  return new Promise((resolve, reject) => {
    const url = `ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
    const t0 = Date.now();
    const ws = new WebSocket(url, { handshakeTimeout: 15000 });
    let idx = -1;
    let timer = null;
    let current = null;
    const records = [];

    function finish() {
      clearTimeout(timer);
      try { ws.close(); } catch {}
      resolve({ suiteName, records });
    }

    function next() {
      idx++;
      if (idx >= steps.length) {
        finish();
        return;
      }
      const step = steps[idx];
      if (step.type === 'setVar') {
        const frame = `[SET]:[VARIABLES]:${JSON.stringify(step.vars)}`;
        console.log(`[${suiteName}] >>> ${frame}`);
        ws.send(frame);
        records.push({ id: step.id, type: 'setVar', vars: step.vars });
        setTimeout(next, 2200);
        return;
      }
      const sentAt = Date.now();
      current = {
        id: step.id,
        category: step.category,
        query: step.text,
        expect: step.expect,
        firstMs: null,
        answers: [],
        functions: [],
      };
      records.push(current);
      const payload = appendRoster ? `${step.text}\n${LEGACY_ROSTER}` : step.text;
      console.log(`[${suiteName}] #${step.id} >>> ${step.text}`);
      current._sentAt = sentAt;
      ws.send(`[T]:${payload}`);
      clearTimeout(timer);
      timer = setTimeout(() => {
        current.timeout = true;
        next();
      }, 15000);
    }

    ws.on('unexpected-response', (_req, res) => reject(new Error(`${suiteName} HTTP ${res.statusCode}`)));
    ws.on('error', (err) => reject(err));
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const s = data.toString('utf8');
      if (s.startsWith('[E]:[LIC]:[MUST]')) {
        ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`);
        return;
      }
      if (s.startsWith('[A]:[M]:')) return;
      if (s.includes('[LIC]:[RES]:[PASS]')) {
        setTimeout(next, 1000);
        return;
      }
      if (!current) return;
      if (s.startsWith('[A]:')) {
        if (current.firstMs === null) current.firstMs = Date.now() - current._sentAt;
        const txt = s.replace(/^\[A\]:/, '').trim();
        if (txt) current.answers.push(txt);
      } else if (s.startsWith('[F]:')) {
        const fn = parseFn(s);
        if (fn) {
          if (current.firstMs === null) current.firstMs = Date.now() - current._sentAt;
          current.functions.push(fn);
          console.log(`[${suiteName}] #${current.id} <<< [F] ${fn.name} ${JSON.stringify(fn.params)}`);
          const spoken = current.expect?.mockReply || '好的，已收到操作请求。';
          ws.send(`[F]:${JSON.stringify({
            session_id: fn.sessionId,
            result: 'ok',
            post_function: [{ type: 'text', content: spoken }],
          })}`);
        }
      } else if (s.includes('TTS_END_SPEAKING')) {
        console.log(`[${suiteName}] #${current.id} <<< [A] (${current.firstMs}ms) ${current.answers.join(' | ')}`);
        clearTimeout(timer);
        timer = setTimeout(next, 1000);
      }
    });
  });
}

const DYNVAR_BATCH_1 = [
  { id: 'D01', category: '动态变量-查询设备', text: '我家里现在接入了哪些设备？', expect: { type: 'no_fc', mustContainAny: ['浴霸', '马桶', '镜柜'] } },
  { id: 'D02', category: '动态变量-泛化问法', text: '我家智能卫浴都连了啥？', expect: { type: 'no_fc', mustContainAny: ['浴霸', '马桶', '镜柜'] } },
  { id: 'D03', category: '设备控制-马桶大冲', text: '帮我把马桶冲一下水', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好马桶大冲控制卡片。' } },
  { id: 'D04', category: '设备控制-浴霸暖风开', text: '打开浴霸暖风', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好浴霸暖风控制卡片。' } },
  { id: 'D05', category: '设备控制-镜柜夜灯关', text: '把镜柜夜灯关掉', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好镜柜夜灯关闭卡片。' } },
  { id: 'D06', category: '设备控制-多轮泛化', text: '开一下夜灯', expect: { type: 'fc', fn: 'control_device', mockReply: '家里有多台带夜灯的设备，请在卡片中选择。' } },
  { id: 'D07', category: '设备控制-自动翻盖', text: '把马桶自动翻盖打开', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好自动翻盖控制卡片。' } },
  { id: 'D08', category: '知识库-功能原理', text: '马桶自动润瓷有什么用？', expect: { type: 'no_fc' } },
  { id: 'D09', category: '知识库-操作指导不误控', text: '怎么打开浴霸暖风？', expect: { type: 'no_fc' } },
  { id: 'D10', category: '知识库-故障排查不误报修', text: '夜灯不亮先查哪里？', expect: { type: 'no_fc' } },
];

const DYNVAR_BATCH_2 = [
  { id: 'D11', category: '抗误触发-不支持座温', text: '把马桶座温调高一点', expect: { type: 'no_fc' } },
  { id: 'D12', category: '抗误触发-不支持小冲', text: '帮我来个小冲', expect: { type: 'no_fc' } },
  { id: 'D13', category: '抗误触发-状态查询', text: '镜柜夜灯现在开着吗？', expect: { type: 'no_fc' } },
  { id: 'D14', category: '场景创建-定时任务', text: '每天早上七点帮我打开浴霸暖风', expect: { type: 'fc', fn: 'create_scene', mockReply: '已为您生成每天早上七点打开浴霸暖风的场景草稿。' } },
  { id: 'D15', category: '快速报修-明确报修', text: '我家马桶不出水了，我要报修', expect: { type: 'fc', fn: 'open_repair', mockReply: '已为您准备好报修入口卡片。' } },
  { id: 'D16', category: '快速报修-查进度', text: '帮我查一下我的报修进度', expect: { type: 'fc', fn: 'open_repair', mockReply: '已为您准备好报修进度查询入口。' } },
  { id: 'D17', category: '动态变量-中途热更新', type: 'setVar', vars: { home_devices: UPDATED_DEVICES } },
  { id: 'D18', category: '动态变量-更新后验证', text: '现在我家里接入了哪些设备？', expect: { type: 'no_fc', mustContainAny: ['主卫', '客卫'], mustNotContain: ['浴霸', '11楼'] } },
  { id: 'D19', category: '多轮穿插-更新后继续控制', text: '帮我把主卫马桶的脚触感应打开', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好主卫马桶脚触感应控制卡片。' } },
  { id: 'D20', category: '多轮穿插-日常礼貌问答', text: '谢谢，没有其他事了', expect: { type: 'no_fc' } },
];

const LEGACY_H5_BATCH = [
  { id: 'L01', category: '旧网页兼容-控制大冲', text: '打开马桶冲水', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好11楼1325马桶冲水选择卡。' } },
  { id: 'L02', category: '旧网页兼容-控制浴霸', text: '打开浴霸暖风', expect: { type: 'fc', fn: 'control_device', mockReply: '已为您准备好浴霸暖风选择卡。' } },
  { id: 'L03', category: '旧网页兼容-知识库问答', text: '马桶自动润瓷有什么用', expect: { type: 'no_fc' } },
  { id: 'L04', category: '旧网页兼容-使用方法不误控', text: '怎么打开浴霸暖风', expect: { type: 'no_fc' } },
  { id: 'L05', category: '旧网页兼容-问家里设备', text: '我家现在有哪些设备？', expect: { type: 'no_fc', mustContainAny: ['浴霸', '马桶', '镜柜'] } },
  { id: 'L06', category: '旧网页兼容-明确报修', text: '我家马桶不出水了，我要报修', expect: { type: 'fc', fn: 'open_repair', mockReply: '已准备好报修入口。' } },
];

function evaluate(records) {
  return records.map((r) => {
    if (r.type === 'setVar') return { ...r, pass: true, reason: 'setVar sent' };
    const text = r.answers.join(' ');
    const fns = r.functions.map((f) => f.name);
    let pass = true;
    const reasons = [];
    if (r.timeout) { pass = false; reasons.push('timeout'); }
    if (r.expect.type === 'fc') {
      if (!fns.includes(r.expect.fn)) { pass = false; reasons.push(`expected fc=${r.expect.fn}, got=${fns.join(',') || 'none'}`); }
    } else if (r.expect.type === 'no_fc') {
      if (fns.length) { pass = false; reasons.push(`unexpected fc=${fns.join(',')}`); }
    }
    if (r.expect.mustContainAny && !r.expect.mustContainAny.some((k) => text.includes(k))) {
      pass = false; reasons.push(`missing any of [${r.expect.mustContainAny.join(',')}]`);
    }
    if (r.expect.mustNotContain && r.expect.mustNotContain.some((k) => text.includes(k))) {
      pass = false; reasons.push(`should not contain [${r.expect.mustNotContain.join(',')}]`);
    }
    if (/ARROW\d{10,}/.test(text)) {
      pass = false; reasons.push('leaked 20-digit deviceName');
    }
    delete r._sentAt;
    return { ...r, pass, reason: reasons.join('; ') || 'ok' };
  });
}

const b1 = await runSuite({
  suiteName: 'DYNVAR-B1',
  cfg: { user_id: DEVID, audiocodec: 'opus', aoco: true, variables: { home_devices: INITIAL_DEVICES } },
  steps: DYNVAR_BATCH_1,
});
const b2 = await runSuite({
  suiteName: 'DYNVAR-B2',
  cfg: { user_id: DEVID, audiocodec: 'opus', aoco: true, variables: { home_devices: INITIAL_DEVICES } },
  steps: DYNVAR_BATCH_2,
});
const l1 = await runSuite({
  suiteName: 'LEGACY-H5',
  cfg: { user_id: DEVID, audiocodec: 'opus', aoco: true },
  steps: LEGACY_H5_BATCH,
  appendRoster: true,
});

const report = {
  testedAt: new Date().toISOString(),
  appId: APPID,
  suites: [
    { name: b1.suiteName, items: evaluate(b1.records) },
    { name: b2.suiteName, items: evaluate(b2.records) },
    { name: l1.suiteName, items: evaluate(l1.records) },
  ],
};

fs.writeFileSync('arrow-h5-platform/out/regression-dynvar-report.json', JSON.stringify(report, null, 2), 'utf8');

console.log('\n================ SUMMARY ================');
for (const s of report.suites) {
  const testable = s.items.filter((x) => x.type !== 'setVar');
  const passed = testable.filter((x) => x.pass).length;
  const avgMs = Math.round(testable.reduce((a, b) => a + (b.firstMs || 0), 0) / testable.length);
  console.log(`${s.name}: ${passed}/${testable.length} PASS (avg firstMs=${avgMs}ms)`);
  for (const it of testable.filter((x) => !x.pass)) {
    console.log(`  FAIL #${it.id} (${it.category}): "${it.query}" -> ${it.reason} | A="${it.answers.join(' ')}"`);
  }
}
