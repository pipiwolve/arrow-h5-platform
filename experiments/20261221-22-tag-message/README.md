# 实验档案 · 20261221~22 待定意图（标签消息 / 控制意图推测）

| 项 | 值 |
|---|---|
| 实验编号 | EXP-20261221-02（第 1 批 v1.0） / EXP-20261222-01（第 2 批 v1.1） |
| 模块 | 待定意图：抱怨困扰 → `XCUSTOM suggestControl` 标签 → App 弹确认卡 |
| 时间 | 2026-12-21 ~ 2026-12-22 |
| 测试应用 | `appsmftw2u5eutp`（隔离验证应用；临时角色 `sceneRoleCfg` 注入 Prompt，不改控制台角色） |
| 分支 | `test/20261221-22-tag-message`（实验档案，不合并） |
| 角色 / Prompt | `prompt-tagA` → `prompt-tagJ`（9 版，最终 **tagJ 2613 字**）；见 `prompts/` 与 `batch1-20261221/配置源文件/01-角色Prompt-标签消息.txt` |
| 原始归档 | `90-附件与临时/执行器与动态变量-20261216/tag-probe-20261221/`、`tag-cases-v2-20261222/`、`交付包/客户测试交付包-标签消息-*` |

## 结论摘要

- **机制**：Prompt 约定 `{"XCUSTOM": {"suggest_control": {"device": "坐便器", "action": "auto_lid|kick_sensor|night_light", "value": "off", "reason": "…"}}}`；服务端摘成 `[E]:[TAG_MSG]:{...}`，`[A]` 仍带同一段 JSON；`((CUSTOM: ...))` 旧写法不摘出。App 侧需：白名单（3 action + `value=off`）+ 回答正文含询问句（要不要/需要帮/是否要…）才弹确认卡，并从 `[A]` 截掉 JSON 起的内容。
- **批 1（v1.0，24 条 × 5 轮）**：tagF 24/24 → tagG 117/120 → tagH 67/72（回退）→ tagI 70/72 → **tagJ 119/120**（正例 40/40、负例 79/80，仅 E8 1 次误报被 App 兜底挡住）；App 兜底后正例弹卡 38/40、负例误弹 0/80。
- **⚠️ 过拟合提示**：第 1 批 24 条中 **11 条与 Prompt 示例逐字相同**（正例 8 条中 3 条、负例 16 条中 8 条）；高通过率不能单独作为泛化证据。
- **批 2（v1.1，34 条全新话术 × 2 轮）**：raw 64/68（94.1%）；正例 tag 24/24、带询问句 22/24；负例 raw 40/44（T2-21 E8→auto_lid、T2-28 座温→night_light/heat_air、T2-33 泡沫盾→auto_glaze），白名单 + 询问句兜底后负例误弹 0/44。12 条正例全部含自检词表词——「无关键词的抱怨」未覆盖，Prompt 第一步规则会直接拒绝。
- **端侧演示**：`patch-h5-tag.mjs`（tag demo H5 补丁：识别 TAG_MSG、`[A]` 截断、白名单 + 询问句兜底、确认后发 `[T]:把××关掉`）；仅改演示页，**未合入 arrow-h5-platform**；正式 H5 接入见分支 `feat/pending-intent-tag`（待开）。

## 本目录内容

- `prompts/`：prompt-tagA ~ prompt-tagJ（含最终 tagJ）
- `batch1-20261221/`：v1.0 测试说明、交付说明、手册、配置源文件（Prompt/用例/5 轮实测/端侧接入/建连/配置表/脚本说明）、`cases-tag.json`、`results/`（tagE/F 及其稳定性/负例复跑）、`run-tag-ws-test.mjs`、`patch-h5-tag.mjs`、测试记录表
- `batch2-20261222/`：v1.1 测试说明、交付说明、用法特性说明、配置源文件、`cases-tag-v2.json`、两轮日志与实测记录、测试记录表
