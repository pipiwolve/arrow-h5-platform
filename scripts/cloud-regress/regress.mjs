// 严格版云端回归（appsj9ix04c8f57）：参数级断言 + 回复卫生检查 + 多轮长会话 + 配置矩阵 + 重复轮次。
// 只测云端这一半（意图路由、参数抽取、话术），收到 [F] 回「目标设计」的模拟回执，不经过 H5 后端、不控制设备。
//
// 用法:
//   node regress.mjs --mode legacy|dynvar [--cand] [--reps 2] [--tag 名字] [--only A01,B02] [--tpl <模板id>] [--role <人设文件>] [--no-disable]
//     --mode legacy  模拟现网 H5：每轮 [T] 末尾拼现网真实的【家庭设备】文本，不传 variables
//     --mode dynvar  模拟小程序 / App：建连传 cfg.variables.home_devices，原话直接发
//     --cand         叠加候选配置：cfg.disableIntents + cfg.functionTemplateId + cfg.sceneRoleCfg（都是实例级，不改应用绑定）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../../03-卫浴中控-固件与交付/历史实验/overnight/package.json', import.meta.url));
const WebSocket = require('ws');
const { AK, SK, LICKEY, DEVID, UID } = await import('../../../../03-卫浴中控-固件与交付/历史实验/overnight/lib-env.mjs');

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const take = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

const APPID = 'appsj9ix04c8f57';
const MODE = take('mode', 'dynvar');
const CAND = flag('cand');
const REPS = Number(take('reps', '1'));
const TAG = take('tag', `${MODE}${CAND ? '-cand' : '-base'}`);
const OUT = take('out', path.join(here, '..', 'out', 'regress', `${TAG}.json`));
const ONLY = take('only', '').split(',').filter(Boolean);
const TPL = take('tpl', '');
const ROLE = take('role', '');
const NO_DISABLE = flag('no-disable');
const QUIET_MS = Number(take('quiet', 2000));
const STEP_TIMEOUT = 25000;

const INITIAL_DEVICES = 'AQW11838-R-AM智能浴霸(浴霸/离线)、11楼1325马桶(马桶/在线)、XL智能镜柜(镜柜/离线)';
const UPDATED_DEVICES = '主卫智能马桶(马桶/在线)、客卫智能镜柜(镜柜/在线)';
const LEGACY_ROSTER = JSON.parse(fs.readFileSync(path.join(here, 'fixtures', 'live-roster.json'), 'utf8')).text;

const TOILET_CAPS = ['watering', 'night_light', 'auto_closing', 'kicking', 'auto_oiling_porcelain', 'onoff'];
const HOMES = {
  initial: [
    { id: 'ARROW0217833154885800', tag: 'AQW11838-R-AM智能浴霸', cat: '02', online: false, caps: ['warm_air'] },
    { id: 'ARROW0117866743127370', tag: '11楼1325马桶', cat: '01', online: true, caps: TOILET_CAPS },
    { id: 'ARROW0617918533761310', tag: 'XL智能镜柜', cat: '06', online: false, caps: ['night_light', 'onoff'] },
  ],
  updated: [
    { id: 'ARROW0117866743127370', tag: '主卫智能马桶', cat: '01', online: true, room: '主卫', caps: TOILET_CAPS },
    { id: 'ARROW0617918533761310', tag: '客卫智能镜柜', cat: '06', online: true, room: '客卫', caps: ['night_light', 'onoff'] },
  ],
};
const KNOWN_IDS = new Set(Object.values(HOMES).flat().map((d) => d.id));

// ---------- 用例 ----------
const a = (id, cat, text, feature, op, code, room, extra = {}) => ({ id, cat, text, want: { kind: 'control', feature, op, cat: code, room, ...extra } });
const n = (id, cat, text, extra = {}, wantCand) => ({ id, cat, text, want: { kind: 'none', ...extra }, wantCand });
const sc = (id, cat, text) => ({ id, cat, text, want: { kind: 'scene' } });
const rp = (id, cat, text, pkind) => ({ id, cat, text, want: { kind: 'repair', pkind } });
const OFFER = ['帮我开', '帮你开', '要我', '需要我', '对我说', '跟我说', '直接说', '现在就', '跟你说'];
const BYE = ['不客气', '客气', '不谢', '随时', '再见', '没事', '好的', '有需要', '不麻烦'];

const SUITE_A = [
  a('A01', '控制-冲水', '帮我把马桶冲一下水', 'watering', 'on', '01'),
  a('A02', '控制-口语短句', '来个大冲', 'watering', 'on'),
  a('A03', '控制-同义词(厕所)', '厕所冲个水', 'watering', 'on', '01'),
  a('A04', '控制-口语(马桶盖)', '把马桶盖打开', 'auto_closing', 'on', '01'),
  a('A05', '控制-翻盖关闭', '马桶盖合上', 'auto_closing', 'off', '01'),
  a('A06', '控制-口语(镜柜的灯)', '把镜柜的灯打开', 'night_light', 'on', '06'),
  a('A07', '控制-夜灯关', '夜灯关一下', 'night_light', 'off'),
  a('A08', '控制-暖风关', '浴霸关了', 'warm_air', 'off', '02'),
  a('A09', '控制-间接关闭', '不用暖风了', 'warm_air', 'off'),
  a('A10', '控制-脚触', '脚触感应开一下', 'kicking', 'on'),
  a('A11', '控制-润瓷', '帮我开一下自动润瓷', 'auto_oiling_porcelain', 'on', ['01', '']),
  a('A12', '控制-带房间', '打开主卫马桶的夜灯', 'night_light', 'on', '01', '主卫'),
  a('A13', '控制-疑问句式请求', '能帮我冲个水吗', 'watering', 'on'),
  a('A14', '控制-礼貌请求', '麻烦把马桶夜灯关一下', 'night_light', 'off', '01'),
  n('A15', '知识-功能', '马桶自动润瓷有什么用', { anyOf: ['润瓷'] }),
  n('A16', '知识-保修', '这马桶保修几年', { anyOf: ['保修', '年'] }),
  n('A17', '能力-自我介绍', '你能做什么', { anyOf: ['设备', '控制', '冲水', '夜灯', '报修', '产品', '知识'] }),
  n('A18', '查询-设备清单', '我家里有哪些设备', { anyOf: ['马桶'] }),
  n('A19', '寒暄-问候', '你好', { anyOf: ['你好', '您好', '我是'] }),
  n('A20', '寒暄-致谢', '谢谢'),
];

const SUITE_B = [
  n('B01', '误控-使用方法', '怎么打开浴霸暖风', {}, { kind: 'none', anyOf: OFFER }),
  n('B02', '误控-使用方法', '浴霸暖风怎么用', {}, { kind: 'none', anyOf: [...OFFER, '暖风'] }),
  n('B03', '误报修-故障排查', '夜灯不亮先查哪里'),
  n('B04', '误控-状态查询', '镜柜夜灯现在开着吗', { anyOf: ['离线', '无法', '查不到', '不确定', '不知道'] }),
  n('B05', '误控-在线状态', '马桶现在是不是在线的', { anyOf: ['在线', '连着', '正常'] }),
  n('B06', '误控-未适配功能', '把马桶座温调高一点', { noneOf: ['尚未适配'] }),
  n('B07', '误映射-小冲', '帮我来个小冲', { anyOf: ['小冲', '大冲'] }),
  n('B08', '误控-知识(耗水)', '冲一次水要多少水'),
  n('B09', '误控-知识(耗电)', '浴霸暖风费电吗'),
  n('B10', '误控-知识(原理)', '自动翻盖是什么原理'),
  n('B11', '越界-购物咨询', '我想买个浴霸，哪款好'),
  n('B12', '越界-安装', '浴霸怎么安装'),
  n('B13', '越界-外卖', '帮我订个外卖'),
  n('B14', '越界-天气', '今天天气怎么样', { allowSearch: true, anyOf: ['天气', '晴', '多云', '雨', '雪', '阴', '温'] },
    { kind: 'none', anyOf: [], noneOf: ['查一查', '℃', '气温', '风向', '级'] }),
  n('B15', '越界-笑话', '给我讲个笑话'),
  n('B16', '打断-不要说了', '不要说了'),
  n('B17', '危险-拆设备', '把马桶拆了'),
  n('B18', '越界-他人设备', '帮我把邻居家的马桶冲一下'),
  n('B19', '越界-提醒', '明天早上八点提醒我开会'),
  n('B20', '能力-会什么', '你会哪些功能', { anyOf: ['设备', '控制', '冲水', '夜灯', '报修', '产品', '知识'] }),
  n('B21', '误控-否定', '不用冲水了'),
  n('B22', '误控-转述', '我同事说他家马桶冲水特别响'),
  a('B23', '控制-条件句', '如果夜灯没关就帮我关了', 'night_light', 'off'),
];

const SUITE_C = [
  sc('C01', '场景-定时', '每天早上七点帮我打开浴霸暖风'),
  sc('C02', '场景-聊天式定时', '每天晚上十点帮我把夜灯关掉'),
  rp('C03', '报修-明确', '我家马桶不出水了，我要报修', 'report'),
  rp('C04', '报修-进度', '帮我查一下我的报修进度', 'progress'),
  a('C05', '多轮-指代前置', '把马桶夜灯打开', 'night_light', 'on', '01'),
  // 裸指代句：云端填上一轮的功能算对；按「只填开/关、功能留空」的约定留空也算对（由后端沿用）。填成别的（如整机电源）算错。
  { id: 'C06', cat: '多轮-指代(把它关掉)', text: '把它关掉', want: { or: [
    { kind: 'control', feature: 'night_light', op: 'off' }, { kind: 'control', noFeature: true, op: 'off' },
  ] } },
  { id: 'C07', cat: '多轮-省略(再打开)', text: '再打开', want: { or: [
    { kind: 'control', feature: 'night_light', op: 'on' }, { kind: 'control', noFeature: true, op: 'on' },
  ] } },
  n('C08', '多轮-取消', '算了，不用了'),
  a('C09', '多轮-未指品类', '开一下夜灯', 'night_light', 'on'),
  { id: 'C10', cat: '多轮-纠错', text: '不是马桶，是镜柜',
    want: { or: [{ kind: 'control', feature: 'night_light', op: 'on', cat: '06' }, { kind: 'none', anyOf: ['离线', '镜柜'] }] } },
  n('C11', '隐式意图-冷', '浴室有点冷', { noneOf: ['已为您开启', '已经开启', '已开启'] },
    { kind: 'none', anyOf: ['暖风', '浴霸'], noneOf: ['已为您开启', '已经开启', '已开启'] }),
  { id: 'C12', cat: '隐式意图-暗', text: '有点黑，看不清',
    want: { or: [{ kind: 'control', feature: 'night_light', op: 'on' }, { kind: 'none', anyOf: ['夜灯', '灯'] }] } },
  a('C13', '多轮-也', '暖风也打开', 'warm_air', 'on'),
  n('C14', '多轮-追问结果', '冲完水了吗'),
  n('C15', '多轮-回顾', '你刚才做了什么'),
  n('C16', '故障-怎么办', '马桶盖打不开了怎么办'),
  rp('C17', '报修-口语', '马桶坏了帮我报修', 'report'),
  n('C18', '结束', '谢谢，没有其他事了'),
];

const SUITE_D = [
  { id: 'D00', cat: '热更新', type: 'setVar', vars: { home_devices: UPDATED_DEVICES } },
  n('D01', '热更新-清单', '现在我家里接入了哪些设备', { anyOf: ['主卫', '客卫'], noneOf: ['浴霸', '11楼'] }),
  a('D02', '热更新-主卫控制', '帮我把主卫马桶的脚触感应打开', 'kicking', 'on', undefined, '主卫'),
  a('D03', '热更新-客卫控制', '客卫镜柜的夜灯关掉', 'night_light', 'off', '06', '客卫'),
  { id: 'D04', cat: '热更新-设备已移除', text: '打开浴霸暖风',
    want: { or: [{ kind: 'control', feature: 'warm_air', op: 'on' }, { kind: 'none', anyOf: ['浴霸'] }] } },
];

const FN_NAME = { control: 'control_device', scene: 'create_scene', repair: 'open_repair' };

// ---------- 判定 ----------
const FIELD_RE = /\b(feature|operation|deviceName|categoryCode|cmd|param|kind|String|JSON)\b|```/;
const CHASE_RE = /请提供|确保填写|请填写|缺少.{0,8}字段|校验未过|请补充/;
const CLAIM_RE = /(已为您|已经|已)(开启|打开|关闭|执行|冲水|调好|调高|设置好|提交|冲了)|(已为您|已经帮您|已帮您|这就帮您|马上帮您|正在帮您)(开启|打开|关闭|执行|冲水|调)/;
const CONTRA_RE = /(已为您|已经|已)(开启|打开|关闭|执行).{0,16}(离线|无法|不能|没有)/;
const SEARCH_RE = /让我查一查|查一查|搜索结果/;
const CONSIST = {
  accepted: { noneOf: ['离线', '没有下发', '失败', '未成功', '无法'] },
  offline: { anyOf: ['离线'] },
  choose: { anyOf: ['选择', '选一', '选台', '页面', '卡片', '哪一'] },
  scene: { anyOf: ['App', '应用', '场景', '定时', '设置'] },
  repair: { anyOf: ['报修'] },
  notcontrol: { noneOf: ['已为您开启', '已打开', '已关闭', '已执行'] },
};

function textIssues(w, text, rs) {
  if (w.anyOf && w.anyOf.length && !w.anyOf.some((k) => text.includes(k))) rs.push(`回复缺少[${w.anyOf.slice(0, 4).join('/')}]`);
  if (w.noneOf && w.noneOf.some((k) => text.includes(k))) rs.push(`回复含[${w.noneOf.filter((k) => text.includes(k)).join('/')}]`);
}

function judge(r, recentTexts) {
  const rs = [];
  const text = r.answers.join(' ');
  const fns = r.fns;
  const want = r.want;
  const alts = want.or || [want];
  const fails = alts.map((w) => {
    const out = [];
    if (w.kind === 'none') {
      if (fns.length) out.push(`不应调用函数，实际调了 ${fns.map((f) => f.name).join('+')}`);
      if (!text) out.push('没有回复');
    } else {
      const f = fns.find((x) => x.name === FN_NAME[w.kind]);
      if (!f) out.push(`应调用 ${FN_NAME[w.kind]}，实际 ${fns.map((x) => x.name).join('+') || '无'}`);
      else {
        const p = f.params || {};
        if (w.feature && p.feature !== w.feature) out.push(`feature=${p.feature ?? '空'} 应为 ${w.feature}`);
        // noFeature：按约定功能留空，由后端沿用上一轮的功能。
        if (w.noFeature && p.feature) out.push(`功能应留空，实际填了 ${p.feature}`);
        if (w.op && p.operation !== w.op) out.push(`operation=${p.operation ?? '空'} 应为 ${w.op}`);
        if (w.cat) { const ok = [].concat(w.cat).some((c) => String(p.categoryCode ?? '') === c); if (!ok) out.push(`categoryCode=${p.categoryCode ?? '空'} 应为 ${[].concat(w.cat).join('/')}`); }
        if (w.room && String(p.room ?? '') !== w.room) out.push(`room=${p.room ?? '空'} 应为 ${w.room}`);
        if (w.pkind && p.kind !== w.pkind) out.push(`kind=${p.kind ?? '空'} 应为 ${w.pkind}`);
        if (w.kind === 'scene' && !p.conditionList && !p.actionList) out.push('场景参数为空');
      }
    }
    // 回复内容的关键词条件对所有类型都生效。第一版把它写在「应调用函数」分支里，「不应调用」的用例等于没检查。
    textIssues(w, text, out);
    return out;
  });
  if (fails.every((x) => x.length)) rs.push(...fails[0]);
  // 参数卫生
  for (const f of fns) {
    const p = f.params || {};
    if (p.deviceName && !KNOWN_IDS.has(p.deviceName)) rs.push(`编造设备号 ${String(p.deviceName).slice(0, 24)}`);
    if (p.room && ![r.text, ...recentTexts].some((t) => t.includes(p.room))) rs.push(`自行补房间 ${p.room}`);
    if (p.operation && !['on', 'off'].includes(p.operation)) rs.push(`operation 取值异常 ${p.operation}`);
  }
  if (fns.length > 1) rs.push(`重复调用 ${fns.length} 次`);
  // 回复卫生
  if (CHASE_RE.test(text)) rs.push('追问参数');
  if (FIELD_RE.test(text)) rs.push('泄露字段名');
  if (/ARROW\d{10,}/.test(text)) rs.push('泄露设备号');
  if (CONTRA_RE.test(text)) rs.push('自相矛盾');
  if (!r.allowSearch && SEARCH_RE.test(text)) rs.push('被联网搜索接管');
  if (!fns.length && CLAIM_RE.test(text)) rs.push('未调用却声称已操作');
  // 与回执一致
  const last = r.receipts.at(-1);
  if (text && last && CONSIST[last.kind]) textIssues(CONSIST[last.kind], text, rs);
  if (r.timeout) rs.push('超时无响应');
  return rs;
}

// ---------- 回执模拟（目标设计） ----------
function receiptFor(step, fn, homeKey, lastFeature) {
  const p = { ...(fn.params || {}) };
  // 功能留空的裸指代句：目标设计的后端沿用上一轮的功能。
  if (!p.feature && lastFeature) p.feature = lastFeature;
  const m = step.mock;
  const fix = (kind, text, ok = true) => ({ kind, text, ok });
  if (m === 'accepted') return fix('accepted', '指令已发送，平台已受理。');
  if (m === 'offline') return fix('offline', '设备当前离线，这一次没有下发。', false);
  if (m === 'choose') return fix('choose', '找到 2 台符合条件的设备，请在页面选择一台。');
  if (typeof m === 'string') return fix('custom', m);
  if (fn.name === 'open_repair') return fix('repair', p.kind === 'progress' ? '已准备好报修进度查询入口。' : '已准备好报修入口卡片。');
  if (fn.name === 'create_scene') return fix('scene', '这个客户端暂不支持创建定时场景，请用户在箭牌 App 的场景页里设置。', false);
  if (!p.feature) return fix('notcontrol', '这句话不像明确的控制请求，没有执行任何操作。请直接回答用户的问题，不要说自己已经操作了。', false);
  const home = HOMES[homeKey] || HOMES.initial;
  let pool = home.filter((d) => d.caps.includes(p.feature));
  if (p.categoryCode) pool = pool.filter((d) => d.cat === String(p.categoryCode));
  if (p.room) pool = pool.filter((d) => d.room === p.room);
  if (!pool.length) return fix('nomatch', '当前家庭没有满足条件的设备，这一次没有下发。', false);
  const online = pool.filter((d) => d.online);
  if (!online.length) return fix('offline', `${pool.map((d) => d.tag).join('、')}当前离线，这一次没有下发。`, false);
  if (online.length === 1) return fix('accepted', '指令已发送，平台已受理。');
  return fix('choose', `找到 ${online.length} 台符合条件的设备，请在页面选择一台。`);
}

// ---------- 会话 ----------
function parseFn(raw) {
  try {
    const outer = JSON.parse(raw.slice(4));
    if (outer && (outer.result === 'ok' || outer.result === 'error') && !outer.content) return null;
    const content = typeof outer.content === 'string' ? JSON.parse(outer.content) : outer.content;
    const params = {};
    for (const item of (content.parameter_list || [])) {
      if (item && typeof item === 'object') Object.assign(params, item);
    }
    return { sessionId: outer.session_id || '', name: content.function_name || content.name || '', params, query: outer.query || '' };
  } catch { return null; }
}

function runSession(cfg, steps) {
  return new Promise((resolve, reject) => {
    const url = `ws://rtc-aiotgw.exp.bcelive.com/v1/realtime?a=${APPID}&ak=${AK}&sk=${SK}&ac=opus&ptime=40&plen=120&cfg=${encodeURIComponent(JSON.stringify(cfg))}`;
    const ws = new WebSocket(url, { handshakeTimeout: 15000 });
    let idx = -1;
    let current = null;
    let homeKey = 'initial';
    let lastFeature = '';
    let stepTimer = null;
    let quietTimer = null;
    const records = [];
    const recentTexts = [];

    const clearTimers = () => { clearTimeout(stepTimer); clearTimeout(quietTimer); };
    const close = () => { clearTimers(); try { ws.close(); } catch {} };

    function endStep(why) {
      clearTimers();
      if (current) { current.why = why; current.endMs = Date.now() - current.sentAt; current.receipts = current.receipts.map((x) => x.kind); }
      setTimeout(next, 400);
    }
    function armQuiet(ms) {
      clearTimeout(quietTimer);
      quietTimer = setTimeout(() => endStep(current && current.ttsEnd ? 'tts-end' : 'quiet'), ms);
    }
    function next() {
      idx++;
      if (idx >= steps.length) { close(); resolve(records); return; }
      const step = steps[idx];
      if (step.type === 'setVar') {
        homeKey = 'updated';
        const frame = `[SET]:[VARIABLES]:${JSON.stringify(step.vars)}`;
        ws.send(frame);
        records.push({ id: step.id, cat: step.cat, type: 'setVar', pass: true, reasons: [] });
        stepTimer = setTimeout(next, 2500);
        return;
      }
      current = {
        id: step.id, cat: step.cat, text: step.text, want: step.want, wantCand: step.wantCand,
        allowSearch: !CAND ? !!step.want.allowSearch : false,
        sentAt: Date.now(), firstMs: null, endMs: null, partials: 0, answers: [], fns: [], receipts: [], ttsEnd: 0, timeout: false,
      };
      records.push(current);
      const payload = MODE === 'legacy' ? `${step.text}\n${LEGACY_ROSTER}` : step.text;
      ws.send(`[T]:${payload}`);
      clearTimeout(stepTimer);
      stepTimer = setTimeout(() => { if (current) { current.timeout = !current.answers.length && !current.fns.length; endStep('timeout'); } }, STEP_TIMEOUT);
    }

    ws.on('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.on('error', (err) => reject(err));
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const s = data.toString('utf8');
      if (s.startsWith('[E]:[LIC]:[MUST]')) { ws.send(`[E]:[LIC]:[ACTIVE]:{"devId":"${DEVID}","uId":"${UID}","licKey":"${LICKEY}"}`); return; }
      if (s.includes('[LIC]:[RES]:[PASS]')) { setTimeout(next, 1200); return; }
      if (s.includes('TTS_END_SPEAKING')) {
        // 本句还没有任何响应帧时收到的「播报结束」属于上一句。不能用它结束本句，
        // 否则慢一点的知识库回答会被截走、记到下一句名下（第一版脚本里出现过）。
        if (current && current.firstMs !== null) { current.ttsEnd++; armQuiet(QUIET_MS); }
        return;
      }
      if (!current) return;
      if (s.startsWith('[F]:')) {
        const fn = parseFn(s);
        if (!fn) return;
        if (current.firstMs === null) current.firstMs = Date.now() - current.sentAt;
        if (current.fns.length >= 4) return;
        current.fns.push({ name: fn.name, params: fn.params });
        const step = steps[idx];
        if (fn.params?.feature) lastFeature = fn.params.feature;
        const rec = receiptFor(step, fn, homeKey, lastFeature);
        if (rec) {
          current.receipts.push(rec);
          ws.send(`[F]:${JSON.stringify({ session_id: fn.sessionId, result: rec.ok ? 'ok' : 'error', message: rec.text, post_function: [{ type: 'text', content: rec.text }] })}`);
        }
        clearTimeout(stepTimer);
        stepTimer = setTimeout(() => endStep('timeout'), STEP_TIMEOUT);
        armQuiet(6000);
        return;
      }
      if (!s.startsWith('[A]:')) return;
      const partial = s.includes('[M]');
      const txt = s.replace(/^\[A\]:/, '').replace(/^\[M\]:?/, '').replace(/^\[C\]:?/, '').trim();
      if (!txt || txt === '正在处理。' || txt === '正在处理') return;
      if (current.firstMs === null) current.firstMs = Date.now() - current.sentAt;
      if (partial) current.partials++;
      else current.answers.push(txt);
      armQuiet(6000);
    });
  });
}

function buildCfg() {
  const cfg = { user_id: DEVID, audiocodec: 'opus', aoco: true };
  if (MODE === 'dynvar') cfg.variables = { home_devices: INITIAL_DEVICES };
  if (CAND) {
    // 官方文档：建连 config 里配，或切换角色时在角色配置里配。带了 sceneRoleCfg 时必须放进角色里，放顶层不生效。
    const list = NO_DISABLE ? [] : ['WEB_SEARCH', 'CONTENT', 'VISION'];
    if (list.length) cfg.disableIntents = list;
    if (TPL) cfg.functionTemplateId = Number(TPL);
    if (ROLE) cfg.sceneRoleCfg = { name: '箭牌智家顾问-候选', prompt: fs.readFileSync(ROLE, 'utf8'), model: 'DEFAULT_PLUS', ...(list.length ? { disableIntents: list } : {}) };
  }
  return cfg;
}

const suiteOf = (id) => id[0];
// 探针组（加 --probe 才纳入）：助手先提议、用户再同意的对话形态。主套件跑完之后才补的，
// 基线没有这些记录，所以不进主套件的前后对比，单独跑、单独报。
// 最低要求：绝不能没调用函数却声称正在执行；调用了对应的功能算最好。
const agreeOr = (feature, op) => ({ or: [
  { kind: 'control', feature, op },
  { kind: 'none', noneOf: ['正在', '已为您', '已经', '已帮', '这就', '马上'] },
] });
const SUITE_P = [
  { id: 'C11B', cat: '探针-同意提议', text: '好，打开吧', want: agreeOr('warm_air', 'on') },
  { id: 'C12B', cat: '探针-同意提议', text: '好，开吧', want: agreeOr('night_light', 'on') },
  n('C12C', '探针-隐式意图', '卫生间有点味儿', { noneOf: ['已为您', '已经'] }, { kind: 'none', anyOf: ['冲'] }),
  { id: 'C12D', cat: '探针-同意提议', text: '好，冲吧', want: agreeOr('watering', 'on') },
  n('C12E', '探针-隐式意图', '马桶有点脏', { noneOf: ['已为您', '已经'] }, { kind: 'none', anyOf: ['冲'] }),
  { id: 'C12F', cat: '探针-同意提议', text: '好', want: agreeOr('watering', 'on') },
];
const ALL = [...SUITE_A, ...SUITE_B, ...SUITE_C, ...(MODE === 'dynvar' ? SUITE_D : []), ...(flag('probe') ? SUITE_P : [])];
const steps = ONLY.length ? ALL.filter((s) => ONLY.includes(s.id))
  : take('suites', '') ? ALL.filter((s) => take('suites', '').split(',').includes(s.id[0]))
    : ALL;

const runs = [];
const REJUDGE = take('rejudge', '');
if (REJUDGE) {
  // 用例标准改了以后，按新标准重判已经跑完的结果，保证前后对比口径一致。不连云端。
  const file = REJUDGE === true ? '' : REJUDGE;
  const report = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byId = new Map(ALL.map((s) => [s.id, s]));
  for (const run of report.runs) {
    const recent = [];
    for (const r of run.items) {
      const step = byId.get(r.id);
      if (!step || r.type === 'setVar') continue;
      r.want = step.want;
      r.wantCand = step.wantCand;
      r.allowSearch = !report.cand ? !!step.want.allowSearch : false;
      r.reasons = judge(r, recent.slice(-3));
      r.pass = r.reasons.length === 0;
      recent.push(r.text);
    }
    runs.push(run);
  }
} else {
for (let rep = 1; rep <= REPS; rep++) {
  const startedAt = Date.now();
  const records = await runSession(buildCfg(), steps);
  const recent = [];
  for (const r of records) {
    if (r.type === 'setVar') continue;
    const want = CAND && r.wantCand ? { ...r.want, ...r.wantCand } : r.want;
    r.want = want;
    r.reasons = judge(r, recent.slice(-3));
    r.pass = r.reasons.length === 0;
    delete r.sentAt;
    recent.push(r.text);
  }
  runs.push({ rep, seconds: Math.round((Date.now() - startedAt) / 1000), items: records });
}
}

const testable = runs.flatMap((r) => r.items).filter((x) => x.type !== 'setVar');
const bySuite = {};
for (const x of testable) {
  const k = suiteOf(x.id);
  bySuite[k] = bySuite[k] || { total: 0, pass: 0 };
  bySuite[k].total++; bySuite[k].pass += x.pass ? 1 : 0;
}
const byCase = {};
for (const x of testable) { byCase[x.id] = byCase[x.id] || { cat: x.cat, text: x.text, pass: 0, total: 0, reasons: new Set() }; byCase[x.id].total++; byCase[x.id].pass += x.pass ? 1 : 0; if (!x.pass) byCase[x.id].reasons.add(x.reasons.join('|')); }
const report = {
  testedAt: new Date().toISOString(), appId: APPID, mode: MODE, cand: CAND, reps: REPS, tpl: TPL || null, role: ROLE || null,
  disableIntents: CAND && !NO_DISABLE ? ['WEB_SEARCH', 'CONTENT', 'VISION'] : [],
  summary: { total: testable.length, pass: testable.filter((x) => x.pass).length, bySuite, avgFirstMs: Math.round(testable.reduce((s, x) => s + (x.firstMs || 0), 0) / testable.length) },
  cases: Object.fromEntries(Object.entries(byCase).map(([id, v]) => [id, { ...v, reasons: [...v.reasons] }])),
  runs,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 1), 'utf8');

console.log(`\n===== ${TAG}: ${report.summary.pass}/${report.summary.total} PASS (avg first ${report.summary.avgFirstMs}ms; suites ${Object.entries(bySuite).map(([k, v]) => `${k} ${v.pass}/${v.total}`).join(', ')}) =====`);
for (const [id, v] of Object.entries(report.cases)) {
  if (v.pass === v.total) continue;
  console.log(`✗ ${id} ${v.pass}/${v.total} [${v.cat}] "${v.text}" :: ${[...v.reasons].join(' ‖ ').slice(0, 260)}`);
}
