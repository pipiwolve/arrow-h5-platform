import base from 'file:///C:/Users/cpj/Documents/箭牌智家AI助手/01-H5智能助手/arrow-h5-platform/config/cloud/function-template-1147.mjs';
const fn = JSON.parse(JSON.stringify(base.functions.find((f) => f.name === 'control_device')));
// 在 1147 同款定义上，只补新人设实测暴露的三类误触发边界（不改参数名/参数结构/例句，避免影响 H5 后端解析）。
fn.description = [
  '用户明确要你现在就去开、关、冲家里的卫浴设备时调用。家里已接入的设备：{{home_devices}}。',
  '只提取用户这句话明确说到的内容，没说的留空，由系统按品类、功能和位置筛选设备并执行。不替用户挑设备，不反问是哪一台，不向用户索要任何参数。',
  '用户只说「把它关掉」「关掉它」「再打开」「也打开」这类没有点名功能的句子时，只填 operation，feature 留空，由系统沿用上一轮的功能；不要自己猜功能，也不要填成电源开关 onoff。',
  '以下情况一律不要调用，直接回答（哪怕句子里出现了设备名或“开/关/冲/暖风/夜灯”等词）：',
  '1) 问方法或用法：怎么打开、怎么开、怎么关、怎么关闭、如何关闭、怎么调、怎么设置、怎么用；',
  '2) 描述故障或要报修：坏了、不冲水了、不加热了、没反应了、失灵、故障、报修、帮我报修（这类走故障报修标签，不调用任何函数）；',
  '3) 定时或场景：每天早上七点、每天晚上、定时、到点自动（当前不支持语音设置，直接回复「这个请在箭牌App里设置。」）；',
  '4) 问是否开着或在不在线、问耗电耗水、问原理、问保修和故障排查、聊天、天气、购物咨询、只是说有点冷有点黑而没有明确说要打开。',
  '「小冲」「小便冲」「冲小」不是冲水：不要填 watering，也不要调用，直接告诉用户暂时只能大冲。「不用冲水了」「别冲了」是取消，也不要调用。座温、水温、除雾、亮度没有对应功能，不要用电源开关代替。',
  '明确不要调用的例子：「马桶的自动翻盖怎么关？」「夜灯怎么关闭？」「怎么打开浴霸暖风？」（问方法，直接回答）；「马桶不冲水了」「座圈不加热了」「马桶操作没反应了」（故障描述，走故障报修标签）；「每天早上七点打开浴霸暖风」（定时，回复「这个请在箭牌App里设置。」）；「AKB1357显示E8是什么故障？」（故障码知识问答，直接回答）。',
].join('\n');
fn.examples = [...fn.examples, '帮我打开夜灯', '把马桶自动翻盖打开', '关掉脚触感应', '关闭润瓷', '把夜灯关了'];
fn.parameterExampleList = [...fn.parameterExampleList,
  { inputExample: '帮我打开夜灯', matchedParameters: [{ paramName: 'feature', paramValue: 'night_light' }, { paramName: 'operation', paramValue: 'on' }] },
  { inputExample: '把马桶自动翻盖打开', matchedParameters: [{ paramName: 'feature', paramValue: 'auto_closing' }, { paramName: 'operation', paramValue: 'on' }, { paramName: 'categoryCode', paramValue: '01' }] },
  { inputExample: '关掉脚触感应', matchedParameters: [{ paramName: 'feature', paramValue: 'kicking' }, { paramName: 'operation', paramValue: 'off' }] },
  { inputExample: '关闭润瓷', matchedParameters: [{ paramName: 'feature', paramValue: 'auto_oiling_porcelain' }, { paramName: 'operation', paramValue: 'off' }] },
  { inputExample: '把夜灯关了', matchedParameters: [{ paramName: 'feature', paramValue: 'night_light' }, { paramName: 'operation', paramValue: 'off' }] },
];
fn.inputs = fn.inputs.map((i) => {
  if (i.paramName === 'operation') return { ...i, paramDescription: i.paramDescription + '问“怎么关/怎么开”的方法类问句不要填，也不要调用。' };
  if (i.paramName === 'feature') return { ...i, paramDescription: i.paramDescription + '描述故障（不冲水了、不加热了、没反应了）不要填，也不要调用。' };
  return i;
});
export const spec = {
  name: '箭牌AI助手控制20261224',
  description: '箭牌AI助手（appsj9ix04c8f57）专用：仅 control_device 全参选填，配合人设20261224；报修走标签，定时请在App设置',
  functions: [fn],
};
export default spec;
