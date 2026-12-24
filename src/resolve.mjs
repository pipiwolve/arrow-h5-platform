// 模型没填 deviceName 时，用设备列表和用户原话收窄到一台。
// 多台都对得上就返回 choices，由页面让用户点。deviceName 只取列表里的值。

import { inRoom, normalizeParamValue, parseNumberText } from './device-catalog.mjs';

const CATEGORY = { '01': '马桶', '02': '浴霸', '03': '毛巾架', '04': '浴缸', '06': '镜柜' };
// 品类只认设备名的说法。「夜灯」是动作不是品类，放进这里会把马桶的夜灯挤掉。
const CATEGORY_HINTS = [
  [/坐便器|马桶/, '01'],
  [/浴霸|暖风机/, '02'],
  [/毛巾架|电热毛巾架|毛巾杆|浴巾架/, '03'],
  [/浴缸/, '04'],
  [/镜柜|浴室柜|浴室镜柜/, '06'],
];
// 客户指令集里的说法。具体指令放前面，兜底的开关放最后，
// 避免「关掉夜灯」被 switch_onoff 截走。
const COMMAND_HINTS = [
  [/小冲|小便冲水?|冲小/, 'switch_watering_small'],
  [/大冲|冲水|冲一下|^冲$/, 'switch_watering'],
  [/自动翻盖/, 'switch_auto_closing'],
  [/翻圈/, 'switch_race'],
  [/翻盖|翻开|合盖|开盖/, 'switch_plate'],
  [/脚触感应|脚触|脚感/, 'switch_kicking'],
  [/自动润瓷|润瓷/, 'switch_auto_oiling_porcelain'],
  [/座温|座圈加热|座圈温度/, 'gear_seat_temp'],
  [/清洗模式|臀洗|妇洗/, 'mode_cleaning'],
  [/浴霸.{0,6}(?:温度|度)/, 'temp_set'],
  [/毛巾架.{0,6}(?:温度|度)/, 'temp_set'],
  [/浴霸.{0,2}(?:照明|灯)/, 'switch_lighting'],
  [/浴霸.{0,2}换气|换气|排气/, 'switch_change_air'],
  [/镜柜.{0,2}(?:照明|灯)|浴室柜.{0,2}(?:照明|灯)/, 'switch_light'],
  [/镜柜.{0,2}除雾|浴室柜.{0,2}除雾|除雾/, 'switch_defogging'],
  [/夜灯/, 'switch_night_light'],
  [/进水|放水/, 'switch_water_in'],
  [/暖风|取暖/, 'switch_warm_air'],
  [/打开|开启|开一下|启动|启用|开始|关闭|关掉|关上|关了|关一下|停用|取消|调到|调成|设为|设置|切换到|换成/, 'switch_onoff'],
];

// 兼容导出：指令表已完整接入 19 个 IoT 动作，不再有永久下线的指令。
export const RETIRED_COMMANDS = {};

export function retiredCommandReason() {
  return '';
}

export function narrowDevices({ devices, live, userText, cmd }) {
  const rows = Array.isArray(live?.rows) && live.rows.length ? live.rows : devices;
  const text = String(userText || '');
  const room = /主卫/.test(text) ? '主卫' : /客卫/.test(text) ? '客卫' : '';
  const hinted = CATEGORY_HINTS.find(([re]) => re.test(text))?.[1] || '';
  const specCategory = cmd ? categoryFor(cmd, devices) : '';
  // 原话说了品类就用它；没说，再用指令能覆盖的唯一品类。两个都空就不按品类收窄。
  const category = hinted || specCategory;
  const capable = new Set(
    cmd ? rows.filter((row) => {
      const known = devices.find((d) => d.deviceName === row.deviceName) || row;
      return Array.isArray(known.capability) && known.capability.includes(cmd);
    }).map((row) => row.deviceName) : [],
  );
  const roomNames = ['主卫', '客卫', ...devices.map((d) => d.room).filter(Boolean)];
  const matched = rows.filter((row) => {
    const known = devices.find((d) => d.deviceName === row.deviceName) || row;
    const located = { room: known.room || '', deviceTagName: row.deviceTagName || known.deviceTagName || '' };
    if (!inRoom(located, room, roomNames)) return false;
    if (category && known.categoryCode && known.categoryCode !== category) return false;
    if (cmd && (!Array.isArray(known.capability) || !known.capability.length)) return false;
    if (cmd && capable.size && !known.capability.includes(cmd)) return false;
    return true;
  });
  return matched.map((row) => {
    const known = devices.find((d) => d.deviceName === row.deviceName) || {};
    return {
      deviceName: row.deviceName,
      deviceTagName: row.deviceTagName || known.deviceTagName || '',
      room: known.room || '',
      category: CATEGORY[row.categoryCode || known.categoryCode] || '',
      onlineStatus: row.onlineStatus ? 1 : 0,
    };
  });
}

function categoryFor(cmd, devices) {
  const codes = new Set(
    devices.filter((d) => (d.capability || []).includes(cmd)).map((d) => d.categoryCode),
  );
  return codes.size === 1 ? [...codes][0] : '';
}

/** 模型填了不在这户设备里的名字时，丢掉，改由原话重新匹配。 */
export function trustedName(name, devices) {
  const value = String(name || '');
  return devices.some((d) => d.deviceName === value) ? value : '';
}

/** 只补空着或不在清单里的 deviceName。清单里已有的不改。 */
export function fillTargets(list, deviceName, devices) {
  return (list || []).map((item) => (
    item && trustedName(item.deviceName, devices || []) ? item : { ...item, deviceName }
  ));
}

export function commandFromText(text, commands) {
  const known = new Set((commands || []).map((c) => c.cmd));
  const cmd = COMMAND_HINTS.find(([re]) => re.test(String(text || '')))?.[1] || '';
  return known.has(cmd) ? cmd : '';
}

export function valueFromText(text) {
  const src = String(text || '');
  // 「不要关」「别关」是否定关闭，语义是保持打开。
  if (/(不要|别|不用|不需要)\s*(关|关闭|关掉|关上|关了|关一下|停用|取消)/.test(src)) return 'on';
  // 「不要开」「别开」是否定打开，语义是保持关闭。
  if (/(不要|别|不用|不需要)\s*(开|打开|开启|开一下|启动|启用|开始)/.test(src)) return 'off';
  if (/关闭|关掉|关上|关了|关一下|停用|取消|合上|盖上|不要|别/.test(src)) return 'off';
  if (/大冲|小冲|冲水|冲一下|^冲$|冲小|翻盖|翻圈|翻开|脚触|脚感|润瓷|夜灯|进水|放水|暖风|取暖|照明|换气|除雾|打开|开启|开一下|打开|启动|启用|开始/.test(src)) return 'on';
  return '';
}

/** 补空着的 cmd、param、value。模型已经填了的不改，对不上的留空给闸门拒绝。 */
export function completeItem(item, userText, commands) {
  if (!item) return item;
  const next = { ...item };
  const list = Array.isArray(commands) ? commands : [];
  if (!next.cmd) next.cmd = commandFromText(userText, list);
  const specs = list.filter((c) => c.cmd === next.cmd);
  if (!next.param) {
    const paramKey = specs[0] ? Object.keys(specs[0].params || {})[0] : '';
    next.param = paramKey || 'switch';
  }
  if (!next.value) {
    if (next.param === 'switch') next.value = valueFromText(userText);
    else if (next.cmd === 'temp_set') next.value = parseNumberText(userText);
    else next.value = specs[0] ? normalizeParamValue(specs[0], next.param, '', userText) : '';
  }
  return next;
}

export function completeList(list, userText, commands) {
  return (list || []).map((item) => completeItem(item, userText, commands));
}
