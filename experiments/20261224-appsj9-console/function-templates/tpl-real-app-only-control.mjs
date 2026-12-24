// 真实应用 appsj9ix04c8f57 专用 Function 模板：只保留 control_device（取 1147 候选模板的同款定义：全参选填 + 动态变量 + 沿用上一轮）。
// 不含 create_scene / open_repair：新人设里定时/场景不支持（回复请到 App 设置），报修走 XCUSTOM deviceRepair 标签。
import tpl from 'file:///C:/Users/cpj/Documents/箭牌智家AI助手/01-H5智能助手/arrow-h5-platform/config/cloud/function-template-1147.mjs';
const control = tpl.functions.find((f) => f.name === 'control_device');
if (!control) throw new Error('control_device not found in 1147 candidate');
export default {
  name: '箭牌AI助手控制20261224',
  description: '箭牌AI助手（appsj9ix04c8f57）专用：仅 control_device 全参选填，配合人设20261224；报修走标签，定时请在App设置',
  functions: [control],
};
