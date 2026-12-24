// IoT 返回家庭目录；品类、软件支持的功能与设备消歧在业务层处理。
export const CATEGORIES = {
  '01': { name: '马桶', aliases: ['马桶', '坐便器', '智能坐便'] },
  '02': { name: '浴霸', aliases: ['浴霸', '暖风机'] },
  '03': { name: '毛巾架', aliases: ['毛巾架', '电热毛巾架', '毛巾杆', '浴巾架'] },
  '04': { name: '浴缸', aliases: ['浴缸'] },
  '06': { name: '镜柜', aliases: ['镜柜', '浴室柜', '浴室镜柜'] },
};

// 功能别名：模型/旧标签/用户原话里的说法 → 语义 feature 名（与 control_device 模板及指令表一致）。
const FEATURES = {
  warm_air: ['暖风', '暖风功能', '浴霸暖风', 'warm_air', 'warmAir'],
  watering: ['大冲', '冲水', '冲一下', 'watering', 'flush', 'big_flush'],
  small_flush: ['小冲', '小便冲', '小便冲水', '冲小', 'small_flush', 'watering_small'],
  night_light: ['夜灯', 'night_light'],
  auto_closing: ['自动翻盖', '翻盖', 'auto_closing', 'auto_lid'],
  kicking: ['脚触感应', '脚触', '脚感', 'kicking', 'kick_sensor'],
  auto_oiling_porcelain: ['自动润瓷', '润瓷', 'auto_oiling_porcelain', 'auto_glaze'],
  water_in: ['进水', '放水', 'water_in'],
  onoff: ['电源', '开关', 'onoff', 'power'],
  lid_flip: ['翻盖', '翻开', '合盖', '开盖', 'lid_flip', 'switch_plate'],
  ring_flip: ['翻圈', 'ring_flip', 'switch_race'],
  seat_heat: ['座温档位', '座温', '座圈加热', '座圈温度', 'seat_heat', 'gear_seat_temp'],
  wash_mode: ['清洗模式', '臀洗', '妇洗', 'wash_mode', 'mode_cleaning'],
  bath_temp: ['浴霸温度', 'bath_temp', 'temp_set_bath'],
  towel_temp: ['毛巾架温度', 'towel_temp', 'temp_set_towel'],
  bath_light: ['浴霸照明', '浴霸灯', 'bath_light', 'switch_lighting'],
  ventilation: ['浴霸换气', '换气', '排气', 'ventilation', 'switch_change_air'],
  vanity_light: ['镜柜照明', '镜柜灯', '镜柜灯光', '浴室柜照明', '浴室柜灯', 'vanity_light', 'switch_light'],
  defog: ['镜柜除雾', '浴室柜除雾', '除雾', 'defog', 'switch_defogging'],
};

const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const MODE_VALUES = { 臀洗: '1', 妇洗: '2', 1: '1', 2: '2', 一: '1', 二: '2', 两: '2' };

/** 从文本里取数字：优先阿拉伯数字，其次中文数字（支持 十 / 十X / X十 / X十Y，如 五、十、二十五、四十五）。 */
export function parseNumberText(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  // 负数（模型偶尔把“十一档”误填成 -1）不能抽成正数去反推合法档位。
  if (/^[-−－]/.test(raw)) return '';
  const ascii = raw.match(/\d+/);
  if (ascii) return ascii[0];
  const seg = (raw.match(/[零〇一二两三四五六七八九十]+/) || [''])[0];
  if (!seg) return '';
  const idx = seg.indexOf('十');
  if (idx < 0) {
    let out = '';
    for (const ch of seg) if (ch in CN_DIGITS) out += CN_DIGITS[ch];
    return out;
  }
  const left = seg.slice(0, idx);
  const right = seg.slice(idx + 1);
  const tens = left ? (CN_DIGITS[left.slice(-1)] ?? 1) : 1;
  const ones = right ? (CN_DIGITS[right[0]] ?? 0) : 0;
  return String(tens * 10 + ones);
}

export function categoryCode(value) {
  const text = String(value || '').trim();
  if (/^\d{1,2}$/.test(text)) return text.padStart(2, '0');
  return Object.entries(CATEGORIES).find(([, spec]) => spec.aliases.includes(text))?.[0] || text;
}

export function featureName(value) {
  const text = String(value || '').trim();
  return Object.entries(FEATURES).find(([, aliases]) => aliases.includes(text))?.[0] || text;
}

/** 功能别名（用于标签消息的语义一致性校验）；未知功能返回空数组。 */
export function featureAliases(value) {
  return FEATURES[featureName(value)] || [];
}

export function operationValue(value) {
  const text = String(value || '').trim().toLowerCase();
  if (['on', 'open', 'enable', 'start', '打开', '开启', '启动', '大冲', '冲水', '冲一下', '小冲', '小便冲', 'flush', 'big_flush', 'large_flush', 'small_flush'].includes(text)) return 'on';
  if (['off', 'close', 'disable', 'stop', '关闭', '关掉', '停止'].includes(text)) return 'off';
  return text;
}

export function commandForFeature(feature, commands) {
  const name = featureName(feature);
  return commands.find((spec) => (spec.feature || spec.cmd.replace(/^switch_/, '')) === name);
}

/**
 * 把模型/标签给的参数值归一成指令表允许的取值。
 * - switch：on / off（交给 operationValue）
 * - mode（清洗模式）：臀洗=1、妇洗=2
 * - gear / val（座温档位、浴霸/毛巾架温度）：从值或原话里取数字
 */
export function normalizeParamValue(spec, param, raw, text = '') {
  const allowed = spec?.params?.[param] || [];
  if (!allowed.length) return '';
  const value = String(raw ?? '').trim();
  if (param === 'switch') return operationValue(value);
  if (value) {
    const lower = value.toLowerCase();
    if (allowed.includes(value)) return value;
    if (allowed.includes(lower)) return lower;
    if (param === 'mode') {
      const mapped = MODE_VALUES[value] || MODE_VALUES[lower];
      if (mapped && allowed.includes(mapped)) return mapped;
    }
    const num = parseNumberText(value);
    if (num && allowed.includes(num)) return num;
  }
  if (param === 'mode') {
    if (/臀洗/.test(text)) return allowed.includes('1') ? '1' : '';
    if (/妇洗/.test(text)) return allowed.includes('2') ? '2' : '';
  }
  const fromText = parseNumberText(text);
  if (fromText && allowed.includes(fromText)) return fromText;
  return value;
}

export function catalogRows({ rows, devices, commands }) {
  const seen = new Set();
  return (rows || []).flatMap((row) => {
    if (!row?.deviceName || seen.has(row.deviceName)) return [];
    seen.add(row.deviceName);
    const known = devices.find((device) => device.deviceName === row.deviceName) || {};
    const code = categoryCode(row.categoryCode || known.categoryCode);
    // 接口未给能力时使用显式的软件适配表；这不代表硬件已验证执行。
    const supplied = row.capability ?? known.capability;
    const capability = Array.isArray(supplied) ? supplied
      : [...new Set(commands.filter((spec) => spec.appliesTo.includes(code)).map((spec) => spec.cmd))];
    return [{
      deviceName: row.deviceName,
      deviceTagName: row.deviceTagName || known.deviceTagName || row.deviceName,
      categoryCode: code,
      category: CATEGORIES[code]?.name || '未适配品类',
      room: row.room ?? known.room ?? '',
      onlineStatus: Number(row.onlineStatus) === 1 ? 1 : 0,
      capability,
      capabilitySource: Array.isArray(supplied) ? 'device-profile' : 'category-adapter',
    }];
  });
}

export function summarizeCatalog(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.categoryCode)) groups.set(row.categoryCode, {
      categoryCode: row.categoryCode, category: row.category, count: 0, onlineCount: 0,
    });
    const group = groups.get(row.categoryCode);
    group.count += 1;
    group.onlineCount += row.onlineStatus;
  }
  return { totalCount: rows.length, categories: [...groups.values()] };
}

/** 模型把问句、闲聊路由进了控制函数，或参数为空。不是执行失败：不下发、不出卡，由上层直接给出回应用户的那句话。 */
export const NOT_CONTROL = 'NOT_CONTROL';
const notControl = (message) => Object.assign(new Error(message), { code: NOT_CONTROL });

export function resolveControl(action, userText, commands) {
  // 云端已识别为控制后再检查明确的知识/状态语句；不拦截发给模型的原句。
  const text = String(userText || '').trim();
  const immediate = /^(?:请(?!问)|帮我|替我|给我|麻烦(?:你)?|(?:可以|能否|能不能|能|可否)(?:帮我|替我|给我)?)(?:把.{1,15}的?)?(?:打开|开启|关闭|关掉|启动|停用|停止|冲水|大冲|小冲|进水|放水|调到|调成|设为|设置|切换到|换成)/.test(text);
  const informational = /(?:怎么|如何|怎样).{0,10}(?:打开|开启|关闭|关掉|使用|操作|启动)|(?:介绍|解释|说明).{0,12}(?:功能|暖风|夜灯|马桶|浴霸|镜柜)|(?:耗电|功率|原理|什么意思|有什么用|什么作用)|(?:是否|是不是|有没有|现在).{0,12}(?:开启|打开|开着|关闭|关着|运行)|(?:开着|关着|开了|关了|已开启|已关闭).{0,3}[吗么]/.test(text);
  if (informational && !immediate) throw notControl('这是使用方法、知识或状态询问，本次没有下发控制指令。');
  // 不支持语音设置/调整的参数与抱怨（暖风太热、夜灯太亮、水温、亮度、风速、定时等）：
  // 模型有时会把这类抱怨路由进控制函数，一律不下发，提示去箭牌 App 设置，避免把一句抱怨变成关闭动作。
  const settingTalk = /(?:太热|太冷|太烫|太冰|太亮|太暗|晃眼|刺眼|风温|水温|亮度|风速|定时)/.test(text);
  if (settingTalk && !immediate) throw notControl('这是温度、亮度或定时等设置问题。');
  // 纯粹描述困扰（太吵、费电、太灵敏…）而没有明确执行指令：不下发，交给控制建议标签链路。
  const complaintTalk = /(?:太吵|很吵|噪音|费电|太浪费|太灵敏|老是自己|一直开着)/.test(text);
  if (complaintTalk && !immediate) throw notControl('这是在描述困扰。');

  const target = action.targets?.[0] || {};
  if ((action.targets || []).length > 1) throw new Error('请一次选择一个设备，多个设备的控制需要分别确认。');
  const feature = featureName(action.feature || target.feature);
  // 小冲与大冲是两条不同指令：用户说小冲时，模型若误填成大冲，不下发（也不等价成大冲）。
  if (/小冲|小便冲|冲小/.test(text) && feature && feature !== 'small_flush' && !/大冲/.test(text)) throw notControl('小冲和大冲是不同功能。');
  // 冲水只能冲，没有「关」。「不用冲水了」是取消，模型偶尔会填成 off。
  const opRaw = operationValue(action.operation || target.operation);
  if (feature === 'watering' && opRaw === 'off') throw notControl('冲水不能关闭。');
  const mapped = feature ? commandForFeature(feature, commands) : null;
  if (feature && !mapped) throw new Error('这个功能尚未适配，请先选择已支持的控制功能。');
  if (target.cmd && mapped && target.cmd !== mapped.cmd) throw new Error('识别出的功能与控制指令不一致，这一次没有下发。');
  let spec = mapped;
  if (!spec && target.cmd) {
    const proposed = categoryCode(action.categoryCode || target.categoryCode);
    const candidates = commands.filter((item) => item.cmd === target.cmd);
    spec = candidates.find((item) => (proposed ? item.appliesTo.includes(proposed) : true)) || candidates[0] || null;
  }
  if (!spec) throw (target.cmd ? new Error('这个控制功能尚未适配，这一次没有下发。') : notControl('还没有明确要控制的功能。'));
  const paramNames = Object.keys(spec.params || {});
  const param = target.param || paramNames[0] || 'switch';
  const allowed = spec.params?.[param];
  if (!allowed) throw new Error(`指令 ${spec.cmd} 没有参数 ${param}，这一次没有下发。`);
  let value = '';
  if (param === 'switch') {
    const legacyValue = operationValue(target.value);
    const semanticValue = operationValue(action.operation || target.operation);
    if (legacyValue && semanticValue && legacyValue !== semanticValue) throw new Error('识别出的操作与控制值不一致，这一次没有下发。');
    value = legacyValue || semanticValue || operationValue(action.value);
    if (!allowed.includes(value)) throw notControl('还没有明确是打开还是关闭。');
  } else {
    const raw = target.value !== undefined && target.value !== '' ? target.value
      : (action.value !== undefined && action.value !== '' ? action.value : (action.operation ?? target.operation ?? ''));
    value = normalizeParamValue(spec, param, raw, text);
    if (!value) throw notControl('还没有明确要设置的值。');
    if (!allowed.includes(String(value))) {
      const span = allowed.length > 3 && /^\d+$/.test(allowed[0]) ? `${allowed[0]} 到 ${allowed[allowed.length - 1]}` : allowed.join('/');
      throw new Error(`${spec.desc}的可选值是 ${span}，请重新说一次。`);
    }
  }
  const proposedCode = categoryCode(action.categoryCode || target.categoryCode);
  if (proposedCode && (!CATEGORIES[proposedCode] || !spec.appliesTo.includes(proposedCode))) throw new Error('该品类没有适配所请求的功能，这一次没有下发。');
  const mentionedCode = Object.entries(CATEGORIES).find(([, entry]) => entry.aliases.some((name) => text.includes(name)))?.[0] || '';
  // A shared feature such as night light does not identify a device category.
  // Ground the category in the original request or a single-category adapter;
  // an unmentioned category guessed by the model must not hide valid devices.
  const code = mentionedCode || (spec.appliesTo.length === 1 ? spec.appliesTo[0] : '');
  if (code && (!CATEGORIES[code] || !spec.appliesTo.includes(code))) throw new Error('该品类没有适配所请求的功能，这一次没有下发。');
  return {
    ...action, categoryCode: code, feature: spec.feature || feature || spec.cmd.replace(/^switch_/, ''),
    targets: [{ ...target, deviceName: '', cmd: spec.cmd, param, value: String(value) }],
  };
}

/**
 * 设备是否属于用户说的位置（主卫/客卫/…）。
 * 备注名（deviceTagName）就是平台拉下来的设备名：名字里写了这个位置 → 属于；写了别的位置 → 不属于；
 * 名字里没有位置信息（如「XL智能镜柜」）→ 不因位置排除。显式 room 字段（演示夹具）存在时以它为准。
 */
export function inRoom(row, room, otherRooms = []) {
  if (!room) return true;
  if (row?.room) return row.room === room;
  const tag = String(row?.deviceTagName || '');
  if (tag.includes(room)) return true;
  return !otherRooms.some((name) => name && name !== room && tag.includes(name));
}

export function controlCandidates(action, rows, userText) {
  const target = action.targets[0];
  const text = String(userText || '');
  // A model may copy a location from the roster. Only user-mentioned locations
  // may narrow candidates; otherwise a multi-device request must stay a choice.
  const proposedRoom = String(action.room || '').trim();
  const roomNames = [...new Set(['主卫', '客卫', ...rows.map((row) => row.room).filter(Boolean)])];
  const room = roomNames.find((name) => text.includes(name))
    || (proposedRoom && text.includes(proposedRoom) ? proposedRoom : '');
  const otherRooms = proposedRoom && proposedRoom !== room ? [...new Set([...roomNames, proposedRoom])] : roomNames;
  const proposedAlias = String(action.deviceAlias || '').trim();
  const alias = proposedAlias && text.includes(proposedAlias) ? proposedAlias : '';
  const named = rows.find((row) => text.includes(row.deviceName)
    || (row.deviceTagName.length > 2 && text.includes(row.deviceTagName)));
  return rows.filter((row) => {
    if (!CATEGORIES[row.categoryCode]) return false;
    if (action.categoryCode && row.categoryCode !== action.categoryCode) return false;
    if (!row.capability.includes(target.cmd)) return false;
    if (!inRoom(row, room, otherRooms)) return false;
    if (alias && ![row.deviceName, row.deviceTagName, row.room].some((name) => name && name.includes(alias))) return false;
    if (named && row.deviceName !== named.deviceName) return false;
    return true;
  });
}
