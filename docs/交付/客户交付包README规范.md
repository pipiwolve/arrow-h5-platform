# 客户交付包 README 规范（大版本交付）

> 适用：每次大版本更新给到客户交付包时，交付包根目录的 `README.md` 怎么写、和仓库根 README 有什么区别、交付前要调整什么。
> 关联：[`CHANGELOG.md`](../../CHANGELOG.md)、[`docs/实验记录/README.md`](../实验记录/README.md)

## 1. 两个 README 的分工

| 文件 | 读者 | 内容定位 |
|---|---|---|
| 仓库根 `README.md` | 内部开发/维护者 | 代码结构、模块职责、内部调试、分支与测试方式；可以出现内部路径、命令和历史说明 |
| 交付包根 `README.md` | 客户 / 接入方 | 这一版怎么跑起来、要填什么、控制台怎么配、端侧协议、验收与边界；**只写当前版本的客户视角内容** |

**交付包 README 不是仓库 README 的直接拷贝**，而是以该版本 git tag 为准重新生成的「版本说明书」：每次大版本（如 v61 → v68 → v69）从 tag 快照出交付目录，更新版本头、变更说明与配置表后再打包。

## 2. 最终版本交付包 README 应包含的章节（固定骨架）

```markdown
# 箭牌智家 AI 助手 · BRTC H5 参考实现

> 版本：v68（对应仓库 tag v68 / commit xxxxxxx）
> 日期：2026-xx-xx
> 适用对象：客户方 H5 / 小程序 / App 研发与运维
> 定位：参考实现，不是最终小程序/App；端侧可按架构自行实现

## 0. 本版变更与升级注意（相对上一版）
- 新增 / 修复 / 接口/配置变更（必须改什么、可选项、不兼容项）
- 上一版到本版的升级步骤（控制台、建连参数、.env、端侧解析）
- 控制台配置变化（例：模板 892 → 1306；知识库意图模板 10000101 解绑；建连必须带 ragCfgs）

## 1. 快速开始（mock 模式 3 步跑通）
- 环境要求（Node.js ≥ 22、浏览器、可访问百度 RTC）
- 安装/复制 .env/启动；默认 mock + 示例设备，不操作真实设备
- 打开地址与健康检查（/healthz、/api/config）

## 2. 配置项（.env）
- BRTC 四件套（APPID / AK / SK / LICKEY）+ 固定 BRTC_DEVID
- IoT（IOT_MODE / BASE_URL / TOKEN / HOME_ID / 示例夹具）
- RAG 执行器（RAG_KB_IDS / RAG_TOPK / RAG_CFG_ID，或 config/scenario.json 默认；RAG_KB_IDS=none 关闭）
- 客户端上下文（CONTEXT_MODE=variables、home_devices、disableIntents 已内置）
- 安全提示：.env 不提交、不进前端；AK/SK 只在服务端

## 3. 控制台需要配什么
- 互动应用 + 角色 Prompt（版本/状态）
- Function 模板（版本号/函数清单/参数，如 1306 仅 control_device 及 6 参）
- 知识库与 RAG 执行器（{{sys_rag.productKb()}}；4 个库；是否解绑知识库意图模板）
- 建连 config（variables.home_devices、ragCfgs、disableIntents）
- 生效注意（保存后结束旧通话重连）

## 4. 端侧接入协议与端侧兜底
- 帧说明：[T] / [Q] / [A] / [A]:[M] / [F] / [E]:[LIC] / [E]:[TAG_MSG]
- [E]:[TAG_MSG]：XCUSTOM 示例（suggestControl / deviceRepair），[A] 中 JSON 截断规则
- 兜底网关建议（白名单 + 询问句 / 关键词闸门，附当前版本实测误报情况）
- 确认后的控制链路（如“把××关掉”→ control_device / 薄网关）

## 5. 目录结构（按本版实际文件）

## 6. 文档索引（本包内 docs/* 与各手册）

## 7. 验收用例与自检
- npm run check / 验收用例表入口 / 当前版本关键结果摘要

## 8. 已知边界与未包含项（单家庭、状态查询、真实动作回执、E8 偶发等）

## 9. 排错表（现象 → 先看哪里）

## 10. 版本记录与回滚
- 上一版、本版变更点；回滚步骤（应用配置备份、模板/角色回退方式）
- 支持与联系人（按交付约定）
```

## 3. 当前仓库 README 与交付包 README 的差距（需要做的调整）

1. **版本口径过时**：仓库 README 仍以 11 月 v61 为主（三个 Function `control_device/create_scene/open_repair` + 知识库意图模板 `10000101`；未提 `disableIntents` 已内置、`CONTEXT_MODE=variables`、RAG 执行器 `ragCfgs`、模板 1306、标签消息）。交付 README 必须按当版实际配置重写；仓库 README 在 `feat/rag-executor` 已先补 RAG 段，其余按版本更新。
2. **客户视角改写**：仓库 README 中「和 Agent API demo 的分工」「`../箭牌demo打通`」等内部对照、本地路径、历史分支说明不应出现在交付 README；内部 AppID / 模板 ID / 角色 ID / kbId / License / 设备号一律用占位符或「从客户控制台获取」表述（仅保留客户自己环境要填的字段名）。
3. **每版必写「本版变更与升级注意」**：客户拿到新包先要知道改哪几处（例如本版必须：控制台模板 892→1306、角色 Prompt 换版、解绑知识库意图模板、建连同 `ragCfgs`、H5 端接入 TAG_MSG 解析与兜底）。没有这一节的交付 README 视为不合格。
4. **配置表补齐新机制**：增加 RAG 执行器（`RAG_KB_IDS`/`RAG_TOPK`/`RAG_CFG_ID`）、`CONTEXT_MODE`、`disableIntents`、标签消息兜底等；删除/标注已废弃项（如 `DEVICE_FILL` 旧模式说明按版本保留但明确默认值）。
5. **版本与产物一致性**：交付包根 README 顶部版本/日期/tag 必须与 git tag、`CHANGELOG.md`、`docs/` 文档、控制台截图/配置源文件同版本；旧截图或旧 Prompt 不得混入新包。交付前跑 `npm run check` 并把结果写入验收章节。
6. **截图与敏感信息**：交付包内截图/配置源文件需按客户环境脱敏；应用备份 JSON、`.env`、内部回归脚本不入包。
7. **交付前检查清单（建议做成脚本）**：
   - [ ] 版本头 = git tag；`CHANGELOG` 与本版一致
   - [ ] 快速开始按 README 在干净目录能 mock 跑通
   - [ ] `.env.example` 与 README 配置表逐项一致
   - [ ] 控制台配置章节与当版模板/角色/知识库一致（如 1306、解绑 10000101、ragCfgs）
   - [ ] 端侧协议章节含 TAG_MSG 解析/截断/兜底
   - [ ] 已知边界含当前残留问题（如 E8 偶发误报、单家庭等）
   - [ ] 敏感扫描（AppID/kbId/AK/SK/LicKey/本机路径）为 0；`npm run check` 通过

## 4. 自动化建议

后续可在 `scripts/` 增加 `build-delivery.mjs`：输入 tag 与输出目录，自动拷贝交付白名单文件、按模板生成 README 头部（版本/日期/tag/commit）并把 `CHANGELOG` 对应段落与 `docs/` 索引注入；交付前跑敏感扫描与 `npm run check`。在脚本落地前，按本文 §2 骨架与 §3 清单人工核对。
