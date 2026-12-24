# 更新记录（CHANGELOG）

本仓库是箭牌智家 AI 助手 H5 参考实现（`arrow-h5-platform`）。版本约定：

- **已发布版本**用 git tag 标记（如 `v61`），指向 `release/local` 上的提交；客户交付包按 tag 生成。
- **开发中/待合并**放在 `feat/*` 分支，不写成已发布；合并进 `release/local` 后才算进入下一版本。
- **测试/实验窗口**放在 `test/*` 分支，永不合并；只在 [`docs/实验记录/README.md`](docs/实验记录/README.md) 登记，供按模块查询。

---

## [计划中] `feat/rag-executor`（2026-12-24）

- 建连 `agentConfig()` 新增 `ragCfgs`：默认 `{ id: "productKb", kbIds: [4 个知识库], recall: { topK: 3 } }`，对应角色 Prompt 的 `{{sys_rag.productKb()}}`。
- 支持 `.env` / 进程环境覆盖：`RAG_KB_IDS`（逗号分隔；`none` 关闭）、`RAG_TOPK`、`RAG_CFG_ID`；默认值在 `config/scenario.json` 的 `rag` 段。
- 修复线上 `appsj9ix04c8f57` 解绑知识库意图模板 `10000101` 后，H5 服务端未传 `ragCfgs` 导致 RAG 执行器无检索结果的缺口。
- 配套：`.env.example`、`README.md`、`selfcheck` 断言。

## [计划中] `feat/pending-intent-tag`

- H5 端接入 `[E]:[TAG_MSG]`：解析 `suggestControl` / `deviceRepair`、显示时从 `[A]` 截掉 `{"XCUSTOM"…}`、白名单 + 询问句/关键词兜底、用户确认后走 `control_device`。
- 现状：只有实验档案（`test/20261221-22-tag-message`、`test/20261224-appsj9-console`），生产 H5 尚不识别 TAG_MSG。

## [开发中] `feat/dynamic-variables`（v68）

- 工作日期：2026-11-29/30；2026-12-24 基于 `release/local`（`cca1bf9`）拆分为 8 个提交：`fc65256` → `2100e05`。
- 主要内容：
  - `disableIntents`（WEB_SEARCH/CONTENT/VISION）建连下发；`config.variables` + `home_devices` + `[SET]:[VARIABLES]` 动态变量（`CONTEXT_MODE=variables`）
  - 实例级覆盖 `CFG_FUNCTION_TEMPLATE_ID` / `CFG_ROLE_PROMPT_FILE`
  - 离线先判、单台直出、`NOT_CONTROL`、小冲/冲水 off/裸指代三道兜底、定时场景修复、`truthful` 真实性校验、UI 文案口语化、`[TTS]:` 本地播报
  - 单测 25 → 32 项；候选 Function 模板 `1147`、人设 v9、云端回归脚本与 2026-11-29 报告
- 验证：`npm run check` 全部通过；整轮回归动态变量模式 93/130（71.5%）→ 125/130（96.2%），旧模式 82/122（67.2%）→ 110/122（90.2%）。
- 状态：**未部署**，线上仍为 v61。

## [已合并] `release/local` 工程修复（2026-12-24，`cca1bf9`）

- `fix/repo-self-contained-check`（`c4662bf`）：内置 `mock/iot-gateway.mjs` 与 `config/devices.sample.json`、测试夹具自包含（不依赖 `.env` / 仓库外目录）、`send-text.check` 兼容 CRLF、`http.check` 不再依赖 `../箭牌demo打通`、`cloud-device.http.check` 支持无 `.env` 运行、新增 `.gitattributes`、README 同步。
- 说明：只修工程与测试可用性，不改变线上控制行为。

## [v61] - 2026-11-23（tag `v61` → `d9f0a0f`；线上 `https://129.204.5.91/`）

- 设备指令改走云端 Function Call（`DEVICE_ROUTE=cloud`，SDK_MSG `[F]` 帧）；填槽 `on/off/card` 三模式；设备收窄品类判定修复。
- 收口小冲（平台不认 `switch_watering_small`）、否定句极性、授权失败与响应脱敏。
- 云端 IoT 控制编排、品类选择卡、首页推荐词配置化（`config/scenario.json`）。
- 2026-12-02 整理为客户交付包：`releases/h5-delivery/arrow-h5-platform-v61.zip`。

## 实验档案分支（`test/*`，不合并进 `release/local`）

| 分支 | 内容 |
|---|---|
| `test/20261216-executor-dynvar` | 执行器 + 动态变量前置验证（`appsmftw2u5eutp`） |
| `test/20261221-rag-executor` | RAG 执行器单模块 + QA 语料清洗 v2/v3/v3.1 |
| `test/20261221-22-tag-message` | 待定意图标签消息第 1/2 批（tagA–tagJ） |
| `test/20261224-appsj9-console` | 真实应用 `appsj9ix04c8f57` 控制台调优（人设 v1–v14、模板 1306、回归结果） |

详见 [`docs/实验记录/README.md`](docs/实验记录/README.md)。
