# 实验档案 · 20261221 RAG 执行器（知识库百科）与 QA 语料清洗

| 项 | 值 |
|---|---|
| 实验编号 | EXP-20261221-01（RAG 执行器单模块） / EXP-20261222-02（QA 语料清洗 v2/v3/v3.1） |
| 模块 | RAG 执行器 `{{sys_rag.productKb()}}`、知识库问答 |
| 时间 | 2026-12-21 ~ 2026-12-22 |
| 测试应用 | `appsmftw2u5eutp`（隔离验证应用，角色 4138） |
| 分支 | `test/20261221-rag-executor`（实验档案，不合并） |
| 角色 / Prompt | RAG-only 290 字：`角色Prompt-RAG单模块-290字.txt`；建议版 365 字：`QA语料清洗/prompt-v3-suggested.txt`（未采用） |
| 原始归档 | `90-附件与临时/执行器与动态变量-20261216/`（含 125MB 语料与完整 jsonl；不在仓库） |

## 结论摘要

- **RAG 执行器单模块**：角色 4138 改为 RAG-only（只保留 RAG 规则 + `{{sys_rag.productKb()}}`，去变量占位符）。NO_VARS、topK=3 实测 22 条 21/22（唯一失败：`FLM0814S-Q` 连字符写法检索不命中，写 `FLM0814` 即命中）；旧 52 条 topK=3 40/52（未过主要为 S-Q 写法）。建连必传 `ragCfgs: [{ id: "productKb", kbIds: [4 个旧库], recall: { topK: 3 } }]` 与 `disableIntents`。
- **QA 语料清洗**：17 份说明书 QA 7,171 条 → v2 7,184 条（≤470 字 / 平均 202）；全量自动判定 84.7%（6,082/7,184）；新建 3 个测试库 `kbsmkmwsd05jedg / kbsmkmwtcq97wvq / kbsmkmwuaq3pbvs`。v3 扩到 9,539 条（测试库 `kbsmmn48gc3xr3v / kbsmmn49j0wzw0u / kbsmmn4ahyxmi1x`）；v3.1 收敛到 7,288 条（测试库 `kbsmmp3iz1ipfzd / kbsmmp3k0kjk0wv / kbsmmp3kxcte6yk`），485 条小批复测基线 340（70.1%）→ 378 严格 / 382 宽松（77.9% / 78.8%）。
- 生产 H5 仍使用 4 个旧库（未替换为清洗后的 v3.1 库）。

## 本目录内容

- RAG 交付包摘录：`00-测试说明与验收指引.md`、`01-交付说明.md`、`01-控制台配置交付手册.md`、`配置源文件/`（含 4 份知识库源文件、角色 Prompt、验收与回归 CSV、建连配置、配置表）、`02-测试记录表.csv`
- `角色Prompt-RAG单模块-290字.txt`
- `QA语料清洗/`：QA 规范检测报告、清洗与全量测试报告、v3.1 修订与小批复测报告、全量上线修改建议、`prompt-v3-suggested.txt`、`test-kbs*.json`、`clean-stats.json`（v3/v3.1 统计摘要；完整 manifest 见本地原始归档）

> 前置的「执行器 + 动态变量」见 `test/20261216-executor-dynvar`；代码侧 RAG 绑定修复见分支 `feat/rag-executor`。
