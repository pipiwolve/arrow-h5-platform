// 标签消息（[E]:[TAG_MSG] / XCUSTOM）的业务侧解析、兜底与卡片生成。
//
// 角色 Prompt 只负责表达“这是建议/这是报修”；能不能弹卡、弹什么卡由这里按白名单、
// 标签字段一致性和用户原话决定。这样提示词可以保持简短通用，边界与防误触落在代码里。

// suggestControl 只开放三个可以安全关闭的功能。标签里的 cmd 与 control_device 的 feature 对照。
export const SUGGEST_FEATURES = {
  auto_lid: { feature: 'auto_closing', functionName: '自动翻盖', pattern: /翻盖/ },
  kick_sensor: { feature: 'kicking', functionName: '脚触感应', pattern: /脚触|脚感/ },
  night_light: { feature: 'night_light', functionName: '夜灯', pattern: /夜灯/ },
};

const TAG_PREFIX = /^\[E\]:\[TAG_MSG\]:?/;
const XCUSTOM_MARK = /\{\s*"XCUSTOM"\s*:/;
const ASK = /要不要|需要帮|是否要|要我帮|需要我帮|要不要我|帮你把|帮您把|把[^，。！？?]{1,16}(?:关掉|关闭|打开|开启)[^。！!]{0,8}[吗么]/;
// 方法/知识问句（“怎么办”是求助，不算方法问句）。
const METHOD = /怎么(?:开|关|关闭|打开|调|用|设置|操作|弄|修)|如何|怎样|说明书|是什么|什么意思|为什么|原因|哪里|先查/;
const KNOWLEDGE_TOKEN = /[A-Za-z]+\d+/; // AKB1357、FLM0814、E8 等型号或故障代号
const KNOWLEDGE_CUE = /故障代码|错误代码|说明书|是什么意思|什么意思|代表什么|什么含义|什么原因|是什么故障|先查|哪里|多少/;
const MALFUNCTION_CUE = /坏了|坏掉|失灵|失效|不好用|不能用|无法使用|没反应|没有反应|没任何反应|不工作|不出水|不冲水|冲不了水|不加热|不热|漏水|报修|维修|故障|出问题|不正常/;
const CLAIMED_DONE = /已为您|已帮您|已经关闭|已经打开|已关闭|已打开|已执行|已成功/;
// 这三个功能之外的对象（自动冲水、座温、暖风、除臭等）不在控制建议白名单里；模型硬套 auto_lid 时在这里拦下。
// 注意不能只写“离座”：模型会用“离座感应太灵敏”描述自动翻盖，真正表外的是“离座冲水/离座智感冲水”。
const UNSUPPORTED_TARGET = /自动冲水|离座冲水|离座智感|座温|座圈加热|暖风|风温|水温|除臭|泡沫|冲水声|噪音/;
const SUGGEST_MENTION = /翻盖|脚触|脚感|用脚|脚扫|夜灯/;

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
    const cmd = String(rawControl?.cmd ?? rawControl?.action ?? '').trim();
    const value = String(rawControl?.value ?? 'off').trim().toLowerCase();
    return {
      type,
      message,
      reason: String(root.reason ?? rawControl?.reason ?? '').trim(),
      control: {
        cmd,
        value,
        categoryCode: String(rawControl?.categoryCode || ''),
        device: String(rawControl?.device || ''),
        functionName: String(rawControl?.functionName || ''),
        successMsg: String(rawControl?.successMsg || ''),
        feature: SUGGEST_FEATURES[cmd]?.feature || '',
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

/** suggestControl 兜底：cmd 白名单 + value=off + 与功能名/回答一致 + 不是方法问句 + 结尾确实在询问。 */
export function decideSuggest(tag, { userText = '', answerText = '' } = {}) {
  if (!tag || tag.type !== 'suggestControl') return { accept: false, reason: 'not-suggest' };
  const spec = SUGGEST_FEATURES[tag.control?.cmd];
  if (!spec) return { accept: false, reason: 'cmd-not-allowed' };
  if (tag.control.value !== 'off') return { accept: false, reason: 'value-not-off' };
  const msg = String(tag.message || '');
  const answer = String(answerText || '');
  const body = msg || answer;
  if (!body || !spec.pattern.test(body)) return { accept: false, reason: 'function-mismatch' };
  if (/或者|或是|还是/.test(body)) return { accept: false, reason: 'ambiguous' };
  if (UNSUPPORTED_TARGET.test(body)) return { accept: false, reason: 'unsupported-target' };
  if (UNSUPPORTED_TARGET.test(String(userText || '')) && !SUGGEST_MENTION.test(String(userText || ''))) {
    return { accept: false, reason: 'unsupported-target' };
  }
  if (METHOD.test(String(userText || ''))) return { accept: false, reason: 'method-question' };
  const hasAsk = ASK.test(msg) || ASK.test(answer);
  if (!hasAsk) return { accept: false, reason: 'no-question' };
  if (CLAIMED_DONE.test(msg)) return { accept: false, reason: 'claimed-done' };
  const question = ASK.test(msg) ? msg : answer;
  return {
    accept: true,
    cmd: tag.control.cmd,
    feature: spec.feature,
    functionName: spec.functionName,
    confirmText: `把${spec.functionName}关掉`,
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
  if (!MALFUNCTION_CUE.test(text)) return { accept: false, reason: 'no-malfunction' };
  return { accept: true };
}

function repairCard(scenario, tag) {
  const copy = scenario?.repair?.report || {};
  const deeplink = scenario?.repair?.deeplink?.report || '';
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
      message: tag.message || '',
      say: tag.message || '',
    },
  };
}

/** 标签 → 卡片 + 审计记录。不认识或没过兜底的标签只留审计，不弹卡。 */
export function cardsFromTag(rawTag, { scenario, userText = '', answerText = '' } = {}) {
  const tag = parseTag(rawTag);
  if (!tag) return { cards: [], audit: { type: '', decision: 'IGNORED', reason: 'invalid-tag' } };
  if (tag.type === 'suggestControl') {
    const verdict = decideSuggest(tag, { userText, answerText });
    if (!verdict.accept) return { cards: [], audit: { type: tag.type, decision: 'IGNORED', reason: verdict.reason, cmd: tag.control?.cmd || '', tag } };
    const card = {
      event: 'demo.suggest',
      data: {
        title: '要不要帮你关掉？',
        cmd: verdict.cmd,
        feature: verdict.feature,
        functionName: verdict.functionName,
        confirmText: verdict.confirmText,
        message: verdict.question,
        reason: verdict.reason,
        successMsg: verdict.successMsg,
      },
    };
    return { cards: [card], audit: { type: tag.type, decision: 'ALLOW', cmd: verdict.cmd, feature: verdict.feature, tag } };
  }
  if (tag.type === 'deviceRepair') {
    const verdict = decideRepair(tag, { userText });
    if (!verdict.accept) return { cards: [], audit: { type: tag.type, decision: 'IGNORED', reason: verdict.reason, tag } };
    return { cards: [repairCard(scenario, tag)], audit: { type: tag.type, decision: 'ALLOW', tag } };
  }
  return { cards: [], audit: { type: tag.type || 'unknown', decision: 'IGNORED', reason: 'unknown-type', tag } };
}
