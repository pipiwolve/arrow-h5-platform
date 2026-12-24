// 标签消息（[E]:[TAG_MSG] / XCUSTOM）的业务侧解析、兜底与卡片生成。
//
// 角色 Prompt 只负责表达“这是建议/这是报修”；能不能弹卡、弹什么卡由这里按
// H5 指令表（config/scenario.json 的 commands）+ 标签字段一致性 + 用户原话决定。
// 这样提示词可以保持简短通用，白名单自动跟随控制模板/H5 后端支持的全部功能，不硬编码某几个指令。

import { featureAliases, featureName, normalizeParamValue } from './device-catalog.mjs';

// 旧版标签动作名（薄网关 action / 首版标签用词）→ control_device 语义 feature 的兼容映射。
const LEGACY_FEATURE_ALIASES = {
  auto_lid: 'auto_closing',
  kick_sensor: 'kicking',
  auto_glaze: 'auto_oiling_porcelain',
  power: 'onoff',
  big_flush: 'watering',
};
// 卡片展示名与确认话术（纯 UI 文案；是否允许建议以 scenario.commands 为准）。
const FEATURE_LABELS = {
  warm_air: '浴霸暖风', water_in: '浴缸进水', onoff: '电源', night_light: '夜灯',
  watering: '大冲', small_flush: '小冲', auto_closing: '自动翻盖', kicking: '脚触感应',
  auto_oiling_porcelain: '自动润瓷', lid_flip: '翻盖', ring_flip: '翻圈',
  seat_heat: '座温档位', wash_mode: '清洗模式', bath_temp: '浴霸温度', towel_temp: '毛巾架温度',
  bath_light: '浴霸照明', ventilation: '浴霸换气', vanity_light: '镜柜照明', defog: '镜柜除雾',
};

const TAG_PREFIX = /^\[E\]:\[TAG_MSG\]:?/;
const XCUSTOM_MARK = /\{\s*"XCUSTOM"\s*:/;
const ASK = /要不要|需要帮|是否要|要我帮|需要我帮|要不要我|帮你把|帮您把|把[^，。！？?]{1,16}(?:关掉|关闭|打开|开启|调到|调成|设为|设置成|切换到|换成)[^。！!]{0,8}[吗么]/;
// 方法/知识问句（“怎么办”是求助，不算方法问句）。
const METHOD = /怎么(?:开|关|关闭|打开|调|用|设置|操作|弄|修)|如何|怎样|说明书|是什么|什么意思|为什么|原因|哪里|先查/;
const KNOWLEDGE_TOKEN = /[A-Za-z]+\d+/; // AKB1357、FLM0814、E8 等型号或故障代号
const KNOWLEDGE_CUE = /故障代码|错误代码|说明书|是什么意思|什么意思|代表什么|什么含义|什么原因|是什么故障|先查|哪里|多少/;
const MALFUNCTION_CUE = /坏了|坏掉|失灵|失效|不好用|不能用|无法使用|没反应|没有反应|没任何反应|不工作|不出水|不冲水|冲不了水|不加热|不制热|不热|不亮|不喷水|不烘干|不吹风|不出风|不能开机|开不了机|漏水|报警|滴滴|异响|响个不停|卡住|卡死|停不下来|报修|维修|故障|出问题|不正常/;
// 明确表达“我要报修/要保修”时走报修；问“怎么报修/保修多久/在哪报修”属于方法或政策问答，不弹报修卡。
const REPAIR_REQUEST = /我要报修|帮我报修|给我报修|要报修|我要保修|帮我保修/;
const REPAIR_METHOD = /怎么报修|如何报修|怎样报修|报修流程|怎么申请|如何申请|在哪(?:里)?报修|哪里报修|去哪(?:里)?报修|怎么联系|保修期|保修多久|保修几年/;
// 用户原话里没有逐字出现某个功能别名、但明确点到了该功能的部位/对象时，也算提到了这个功能。
// 只用于“不张冠李戴”校验：例如说“脚还没碰到就翻盖”同时出现 脚（脚触感应）和 翻盖（自动翻盖），
// 模型给 kicking 不应被当成张冠李戴。
const FEATURE_MENTION_HINTS = { kicking: /脚/ };
const EXPLICIT_KICK = /脚感|脚触|脚扫|脚踢|用脚|脚一|脚还|脚没|脚碰|脚靠|脚伸/;
const CLAIMED_DONE = /已为您|已帮您|已经关闭|已经打开|已关闭|已打开|已执行|已成功/;
// 不属于已支持可控功能的抱怨对象：无法靠关闭/执行某个已支持功能解决，不弹建议卡。
// 注意不能只写“离座”：模型会用“离座感应太灵敏”描述自动翻盖，真正表外的是“离座冲水/离座智感冲水”。
const UNSUPPORTED_TARGET = /自动冲水|离座冲水|离座智感|除臭|泡沫|亮度|水温|(?<!暖)风温|风速|定时(?:开|关|启动|冲水|设置|控制|功能|关闭|开启|预约)/;

export function canonicalFeature(raw) {
  const name = featureName(String(raw || '').trim());
  return LEGACY_FEATURE_ALIASES[name] || name;
}

/**
 * 允许建议的功能表：直接由 config/scenario.json 的 commands 生成（feature → { cmd, desc, values, appliesTo }）。
 * 即白名单 = Function 模板 / H5 后端当前支持的全部可控功能；新增功能只需改指令表，无需改标签白名单。
 */
export function suggestCommands(scenario) {
  const map = new Map();
  for (const spec of scenario?.commands || []) {
    const feature = canonicalFeature(spec.feature || String(spec.cmd || '').replace(/^switch_/, ''));
    const param = Object.keys(spec.params || {})[0] || '';
    const values = (spec.params?.[param] || []).map((v) => String(v).toLowerCase());
    if (!feature || !param || !values.length) continue;
    map.set(feature, {
      feature,
      cmd: spec.cmd || `switch_${feature}`,
      param,
      params: spec.params || {},
      desc: spec.desc || FEATURE_LABELS[feature] || feature,
      values,
      appliesTo: spec.appliesTo || [],
    });
  }
  return map;
}

function takeJsonObject(src, start) {
  let depth = 0;
  let quote = false;
  let esc = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') quote = false;
      continue;
    }
    if (ch === '"') quote = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
}

/** 把标签对象（或旧版 suggest_control 结构）收成统一形状。无法识别返回 null。 */
export function normalizeTag(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const root = obj.XCUSTOM && typeof obj.XCUSTOM === 'object' ? obj.XCUSTOM : obj;
  const rawControl = root.control && typeof root.control === 'object'
    ? root.control
    : (root.suggest_control && typeof root.suggest_control === 'object' ? root.suggest_control : null);
  let type = String(root.type || '').trim();
  if (!type) type = rawControl ? 'suggestControl' : '';
  if (type === 'suggest_control') type = 'suggestControl';
  const message = String(root.message ?? root.say ?? '').trim();
  if (type === 'suggestControl') {
    const rawCmd = String(rawControl?.cmd ?? rawControl?.action ?? '').trim();
    const cmd = canonicalFeature(rawCmd);
    const value = String(rawControl?.value ?? rawControl?.operation ?? '').trim().toLowerCase();
    return {
      type,
      message,
      reason: String(root.reason ?? rawControl?.reason ?? '').trim(),
      control: {
        cmd,
        rawCmd,
        value,
        categoryCode: String(rawControl?.categoryCode || ''),
        device: String(rawControl?.device || ''),
        functionName: String(rawControl?.functionName || ''),
        successMsg: String(rawControl?.successMsg || ''),
        feature: cmd,
      },
    };
  }
  if (type === 'deviceRepair') return { type, message, reason: String(root.reason || '').trim() };
  return type ? { type, message } : null;
}

/** 解析 [E]:[TAG_MSG] 帧或标签 JSON 文本。 */
export function parseTag(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return normalizeTag(raw);
  const text = String(raw).trim().replace(TAG_PREFIX, '').trim();
  if (!text) return null;
  try { return normalizeTag(JSON.parse(text)); } catch {}
  const marker = text.search(XCUSTOM_MARK);
  if (marker >= 0) {
    const body = takeJsonObject(text, marker);
    if (body) { try { return normalizeTag(JSON.parse(body)); } catch {} }
  }
  return null;
}

/** 从回答正文里去掉 {"XCUSTOM":...} 标签 JSON（模型把标签和正文一起写进 [A] 时用）。 */
export function stripTagJson(text) {
  const src = String(text || '');
  const marker = src.search(XCUSTOM_MARK);
  if (marker < 0) return src.trim();
  const body = takeJsonObject(src, marker);
  const end = body ? marker + body.length : src.length;
  // 模型偶尔在标签 JSON 后面多写一个 } 或空白；摘掉标签后尾部残留的花括号一并清掉。
  const rest = (src.slice(0, marker) + src.slice(end)).replace(/[\s{}]+$/, '');
  return rest.replace(/\n{3,}/g, '\n\n').trim();
}

/** 同时取正文和正文里内嵌的标签。 */
export function parseTagText(text) {
  const src = String(text || '');
  const marker = src.search(XCUSTOM_MARK);
  if (marker < 0) return { tag: null, clean: src.trim() };
  let tag = null;
  const body = takeJsonObject(src, marker);
  if (body) { try { tag = normalizeTag(JSON.parse(body)); } catch {} }
  return { tag, clean: stripTagJson(src) };
}

/**
 * suggestControl 兜底（面向通用 C 端，不限定三个功能）：
 * - 功能必须在 H5 指令表支持范围内（scenario.commands），取值必须是该功能允许的开关值（冲水只有 on）；
 * - 回答正文要提到该功能（用 device-catalog 的功能别名/描述校验，避免张冠李戴）；
 * - 不是含义含糊的多选建议、不是表外对象的抱怨、不是方法问句、结尾确实在询问、没有声称已完成。
 */
export function decideSuggest(tag, { userText = '', answerText = '', scenario } = {}) {
  if (!tag || tag.type !== 'suggestControl') return { accept: false, reason: 'not-suggest' };
  const commands = suggestCommands(scenario);
  const feature = canonicalFeature(tag.control?.cmd);
  const spec = commands.get(feature);
  if (!spec) return { accept: false, reason: 'cmd-not-allowed' };
  const rawValue = String(tag.control?.value || '').trim();
  const value = normalizeParamValue(spec, spec.param, rawValue || (spec.param === 'switch' ? 'off' : ''), '');
  if (!value || !spec.values.includes(String(value).toLowerCase())) return { accept: false, reason: 'value-not-allowed' };
  const msg = String(tag.message || '');
  const answer = String(answerText || '');
  if (!msg && !answer) return { accept: false, reason: 'empty-message' };
  const label = FEATURE_LABELS[feature] || spec.desc || feature;
  const aliases = [...featureAliases(feature), spec.desc, label].filter(Boolean);
  const hasAlias = (t) => aliases.some((a) => t.includes(a));
  // 模型偶尔把 tag.message 直接写成用户原话、把真正的问句写在正文里：优先取既提到功能又在询问的那段。
  const body = (msg && hasAlias(msg)) ? msg : (answer && hasAlias(answer) ? answer : (msg || answer));
  if (!hasAlias(body)) return { accept: false, reason: 'function-mismatch' };
  for (const t of [msg, answer]) {
    if (!t) continue;
    if (/或者|或是|还是/.test(t)) return { accept: false, reason: 'ambiguous' };
    if (UNSUPPORTED_TARGET.test(t)) return { accept: false, reason: 'unsupported-target' };
  }
  if (UNSUPPORTED_TARGET.test(String(userText || ''))) return { accept: false, reason: 'unsupported-target' };
  // 用户原话里已经明确提到另一个受控功能时，标签不能张冠李戴到别的功能上（例如说暖风却给自动翻盖）。
  // 大冲/小冲是同一类冲水动作的两种档位，抱怨小冲效果差时改建议大冲不算张冠李戴。
  const asked = String(userText || '');
  let mentioned = [...commands.values()].filter((c) => {
    const keys = [...featureAliases(c.feature), FEATURE_LABELS[c.feature]].filter(Boolean);
    const hint = FEATURE_MENTION_HINTS[c.feature];
    return keys.some((k) => asked.includes(k)) || (hint ? hint.test(asked) : false);
  }).map((c) => c.feature);
  // 用户明确说了脚感/脚触/脚扫/用脚等脚部动作时，“翻盖”只是被触发的动作，不再算用户点名了自动翻盖/翻盖。
  if (EXPLICIT_KICK.test(asked) && mentioned.includes('kicking')) {
    mentioned = mentioned.filter((f) => f !== 'auto_closing' && f !== 'lid_flip');
  }
  const flushPair = new Set(['watering', 'small_flush']);
  const onlyFlushSibling = flushPair.has(feature) && mentioned.length > 0 && mentioned.every((f) => flushPair.has(f));
  if (mentioned.length && !mentioned.includes(feature) && !onlyFlushSibling) return { accept: false, reason: 'feature-user-mismatch' };
  if (METHOD.test(asked)) return { accept: false, reason: 'method-question' };
  const msgAsk = ASK.test(msg) && hasAlias(msg);
  const answerAsk = ASK.test(answer) && hasAlias(answer);
  if (!ASK.test(msg) && !ASK.test(answer)) return { accept: false, reason: 'no-question' };
  if (CLAIMED_DONE.test(msg)) return { accept: false, reason: 'claimed-done' };
  const question = msgAsk ? msg : (answerAsk ? answer : (ASK.test(msg) ? msg : answer));
  // 问句里明确在建议“小冲”时不能把执行指令填成大冲，反之亦然（避免卡片按钮和问句相反）。
  const askSeg = (question.match(/(?:要不要|需要帮|是否要|要我帮|需要我帮|帮你把|帮您把)[^。！？?]*[。！？?]?/) || [''])[0];
  if (feature === 'watering' && /小冲/.test(askSeg)) return { accept: false, reason: 'feature-user-mismatch' };
  if (feature === 'small_flush' && /大冲/.test(askSeg)) return { accept: false, reason: 'feature-user-mismatch' };
  let confirmText;
  if (feature === 'watering') confirmText = '大冲一下';
  else if (feature === 'small_flush') confirmText = '小冲一下';
  else if (feature === 'wash_mode') confirmText = value === '2' ? '用妇洗模式' : '用臀洗模式';
  else if (feature === 'seat_heat') confirmText = `把座温调到${value}档`;
  else if (feature === 'bath_temp') confirmText = `把浴霸温度调到${value}度`;
  else if (feature === 'towel_temp') confirmText = `把毛巾架温度调到${value}度`;
  else if (spec.param !== 'switch') confirmText = `把${label}设置为${value}`;
  else confirmText = `把${label}${value === 'on' ? '打开' : '关掉'}`;
  return {
    accept: true,
    cmd: feature,
    feature,
    param: spec.param,
    value,
    operation: value,
    functionName: label,
    confirmText,
    question,
    reason: tag.reason || '',
    successMsg: tag.control.successMsg || '',
  };
}

/** deviceRepair 兜底：用户原话确实在说自家设备故障/要报修，且不是在问故障代号或说明书知识。 */
export function decideRepair(tag, { userText = '' } = {}) {
  if (!tag || tag.type !== 'deviceRepair') return { accept: false, reason: 'not-repair' };
  const text = String(userText || '').trim();
  if (!text) return { accept: false, reason: 'no-user-text' };
  if (KNOWLEDGE_TOKEN.test(text) || KNOWLEDGE_CUE.test(text)) return { accept: false, reason: 'knowledge-question' };
  if (REPAIR_METHOD.test(text) && !REPAIR_REQUEST.test(text)) return { accept: false, reason: 'method-question' };
  if (!MALFUNCTION_CUE.test(text)) return { accept: false, reason: 'no-malfunction' };
  return { accept: true };
}

/** 报修卡对应的标准话术。模型写的 tag.message 可能声称「已为您提交报修申请」，卡片不能沿用这句。 */
export function repairSay(scenario, kind = 'report') {
  const copy = scenario?.repair?.[kind] || {};
  return copy.say || copy.note || '已准备好报修入口。';
}

function repairCard(scenario, tag) {
  const copy = scenario?.repair?.report || {};
  const deeplink = scenario?.repair?.deeplink?.report || '';
  const say = repairSay(scenario, 'report');
  return {
    event: 'demo.repair',
    data: {
      kind: 'report',
      source: 'tag',
      title: '维修服务',
      deeplink,
      body: copy.cardBody || '助手不创建工单。点击后进入箭牌 App 的报修页，填写设备和问题。',
      linkText: copy.linkText || '打开报修页',
      note: copy.note || '已准备好报修入口。',
      // 卡片和播报只认这里的标准话术；模型原始 tag.message 只留在审计记录里。
      message: say,
      say,
    },
  };
}

/**
 * 卡片已经承担了这一轮的用户可见结果时，给出它对应的标准话术与类别。
 * server.mjs 用它来识别「本轮已由卡片处理」：[A] 正文若还在声称已完成，以卡片话术为准，
 * 不再走「这一步我还没有做」的兜底；正文与卡片话术逐字一致时也不再另画一条气泡。
 */
export function cardOutcome(cards) {
  const card = (cards || []).find((item) => item?.event === 'demo.repair' || item?.event === 'demo.suggest');
  if (!card) return null;
  if (card.event === 'demo.repair') {
    return { kind: 'repair', say: String(card.data?.say || card.data?.note || '').trim() };
  }
  return { kind: 'suggest', say: String(card.data?.message || '').trim() };
}

/** 标签 → 卡片 + 审计记录。不认识或没过兜底的标签只留审计，不弹卡。 */
export function cardsFromTag(rawTag, { scenario, userText = '', answerText = '' } = {}) {
  const tag = parseTag(rawTag);
  if (!tag) return { cards: [], audit: { type: '', decision: 'IGNORED', reason: 'invalid-tag' } };
  if (tag.type === 'suggestControl') {
    const verdict = decideSuggest(tag, { userText, answerText, scenario });
    if (!verdict.accept) return { cards: [], audit: { type: tag.type, decision: 'IGNORED', reason: verdict.reason, cmd: tag.control?.cmd || '', tag } };
    const nonSwitch = verdict.param && verdict.param !== 'switch';
    const title = verdict.feature === 'watering'
      ? '要不要帮你冲一下？'
      : (verdict.feature === 'small_flush' ? '要不要帮你小冲一下？'
      : (nonSwitch ? `要不要帮你调整${verdict.functionName}？` : (verdict.value === 'on' ? '要不要帮你打开？' : '要不要帮你关掉？')));
    const confirmLabel = verdict.feature === 'watering' ? '确认冲水'
      : (verdict.feature === 'small_flush' ? '确认小冲'
      : (nonSwitch ? '确认设置' : (verdict.value === 'on' ? '确认打开' : '确认关闭')));
    const card = {
      event: 'demo.suggest',
      data: {
        title,
        confirmLabel,
        cmd: verdict.cmd,
        feature: verdict.feature,
        param: verdict.param,
        value: verdict.value,
        operation: verdict.operation,
        functionName: verdict.functionName,
        confirmText: verdict.confirmText,
        message: verdict.question,
        reason: verdict.reason,
        successMsg: verdict.successMsg,
      },
    };
    return { cards: [card], audit: { type: tag.type, decision: 'ALLOW', cmd: verdict.cmd, feature: verdict.feature, value: verdict.value, tag } };
  }
  if (tag.type === 'deviceRepair') {
    const verdict = decideRepair(tag, { userText });
    if (!verdict.accept) return { cards: [], audit: { type: tag.type, decision: 'IGNORED', reason: verdict.reason, tag } };
    return { cards: [repairCard(scenario, tag)], audit: { type: tag.type, decision: 'ALLOW', tag } };
  }
  return { cards: [], audit: { type: tag.type || 'unknown', decision: 'IGNORED', reason: 'unknown-type', tag } };
}
