# 实验与测试窗口索引（按模块查询）

本文件是仓库内所有**非已发布测试/调优窗口**的总索引：待定意图（标签消息）、RAG 执行器、动态变量、QA 语料清洗、真实应用控制台调优等。每个测试窗口在独立的 `test/*` 分支下留有 `experiments/<编号>-<主题>/` 档案（只读，不合并进 `release/local`）；大体积原始数据（截图、语料、全部批次 JSON、应用备份）留在本地 `90-附件与临时/` 或交付 zip，不放进 git。

## 一、怎么查「某个模块之前做过哪些测试」

1. **先查本索引**（最快，按模块关键词过滤）：
   ```bash
   git grep -n "RAG 执行器" origin/release/local -- docs/实验记录/README.md
   # 或本地
   grep -n "待定意图\|标签消息\|RAG\|动态变量\|控制台" docs/实验记录/README.md
   ```
2. **按对应测试分支看档案**：
   ```bash
   git fetch --all
   git branch -r | grep 'origin/test/'                       # 列出全部测试窗口
   git ls-tree -r --name-only origin/test/20261221-rag-executor | grep '^experiments/'
   git show origin/test/20261221-rag-executor:experiments/20261221-rag-executor/README.md
   ```
   GitHub 上直接切到 `test/*` 分支 → 进入 `experiments/<编号>-<主题>/` 浏览即可；每个目录的 `README.md` 写明结论、Prompt/模板版本、用例与结果文件。
3. **原始数据与交付包**：本表「原始归档」列给出 `90-附件与临时/...` 的本地路径（或对应交付 zip）；仓库内只保留 md/csv/json/prompt 等可读文本，排除备份、png/zip 大文件与语料全文。
4. **看代码改动**：`git log --oneline --all --grep="rag\|tag\|dynamic"`；已发布看 `git tag`，开发中看 `feat/*`，实验档案看 `test/*`。

## 二、实验总表

| 编号 | 模块 | 时间 | 测试分支 / 档案位置 | 被测应用 | 模板 / 角色 Prompt | 核心结论 | 状态 | 原始归档（本地） |
|---|---|---|---|---|---|---|---|---|
| EXP-20261129-01 | 动态变量 + 第一性原理（v68） | 2026-11-29 | 代码分支 `feat/dynamic-variables`；报告在 `docs/测试报告/2026-11-29-*` | `appsj9ix04c8f57`（云端回归） | 候选模板 1147、人设 v9 | 动态变量模式 71.5%→96.2%，旧模式 67.2%→90.2%；`disableIntents`/离线先判/`truthful` 等 | 已拆 8 个 commit，**未部署** | `90-附件与临时/执行器与动态变量-20261216/`（部分） |
| EXP-20261216-01 | 执行器 + 动态变量（RAG `{{sys_rag.productKb()}}` + `variables`） | 2026-12-16~17 | `test/20261216-executor-dynvar` → `experiments/20261216-executor-dynvar/` | `appsmftw2u5eutp`（隔离应用） | 角色 4138；v1.2 522 字 | 32+52 条通过；`topK=3`；`disableIntents` 必传；`FLM0814S-Q` 写法不命中，用 `FLM0814`；`SET` 无回执、RAG query=当前句原话 | 已完成，交付 v1.2 | `90-附件与临时/执行器与动态变量-20261216/` |
| EXP-20261221-01 | RAG 执行器单模块 | 2026-12-21 | `test/20261221-rag-executor` → `experiments/20261221-rag-executor/` | `appsmftw2u5eutp` | 角色 4138，RAG-only 290 字 | NO_VARS 22 条 21/22（topK=3）；旧 52 条 40/52；建连必传 `ragCfgs(productKb, 4 库, topK=3)` | 已交付单模块 v2.0 | `90-附件与临时/执行器与动态变量-20261216/交付包/客户测试交付包-RAG执行器-知识库百科-20261221/` |
| EXP-20261222-02 | QA 语料清洗 v2 / v3 / v3.1 | 2026-12-21~22 | `test/20261221-rag-executor` → `experiments/20261221-rag-executor/QA语料清洗/` | `appsmftw2u5eutp`（3 组测试库） | 建议 Prompt 365 字（未采用） | v2 7,184 条全量 84.7%；v3 9,539 条；v3.1 7,288 条，485 条小批复测 70.1%→77.9%；问句用型号根 | 已交付 v3.1 文档包；H5 生产仍用 4 旧库 | `90-附件与临时/执行器与动态变量-20261216/qa-20261221/`（125MB） |
| EXP-20261221-02 | 待定意图 · 标签消息第 1 批（v1.0） | 2026-12-21 | `test/20261221-22-tag-message` → `experiments/20261221-22-tag-message/batch1-20261221/` | `appsmftw2u5eutp`（临时角色） | `prompt-tagA`→`prompt-tagJ`（tagJ 2613 字） | tagJ 5 轮 119/120；App 兜底（白名单+询问句）后负例误弹 0/80；**第 1 批 11/24 条与示例逐字相同（过拟合注意）** | 已交付 v1.0 | `90-附件与临时/执行器与动态变量-20261216/tag-probe-20261221/`、`交付包/客户测试交付包-标签消息-控制意图推测-20261221/` |
| EXP-20261222-01 | 待定意图 · 标签消息第 2 批（v1.1） | 2026-12-22 | `test/20261221-22-tag-message` → `experiments/20261221-22-tag-message/batch2-20261222/` | `appsmftw2u5eutp` | tagJ 2613 字 | raw 64/68；正例 24/24（带询问句 22/24）；负例 40/44（兜底后 0 误弹）；12 正例全含自检词表词 | 已交付 v1.1 | `90-附件与临时/执行器与动态变量-20261216/tag-cases-v2-20261222/` |
| EXP-20261224-01 | 真实应用 H5 落地：控制/RAG 执行器/待定意图/报修 | 2026-12-24 | `test/20261224-appsj9-console` → `experiments/20261224-appsj9-console/` | `appsj9ix04c8f57`（真实 H5 应用） | 角色 3663 v13 6724 字；模板 1306（仅 `control_device`）；v14 984 字精简约稿（在测） | v13 全量 43 问：RAG 8/8、控制 10/10、suggestControl 14/14、报修正例 5/5；E8 类仍随机误出 `deviceRepair`（3/5）需端侧闸门；H5 未传 `ragCfgs`、不识别 TAG_MSG | 进行中；代码分支 `feat/rag-executor`（已开）、`feat/pending-intent-tag`（待开） | `90-附件与临时/_appsj9_20261224/` |

> 表内「状态」含义：**已交付** = 已打包给客户/产出交付 zip；**未部署** = 代码已提交分支但线上服务未更新；**进行中** = 仍有待办代码或测试。

## 三、按模块速查

| 模块/关键词 | 先看哪里 |
|---|---|
| 待定意图 / 推测控制 / 标签消息 / `TAG_MSG` / `suggestControl` | `test/20261221-22-tag-message`（两批实验档案）、`test/20261224-appsj9-console`（真实应用落地 v13/v14）；代码接入待开 `feat/pending-intent-tag` |
| RAG 执行器 / `{{sys_rag.productKb()}}` / `ragCfgs` / 知识库问答 | `test/20261221-rag-executor`、`test/20261216-executor-dynvar`；代码修复 `feat/rag-executor` |
| QA 语料清洗 / 型号根 / 测试库 | `test/20261221-rag-executor/QA语料清洗/` |
| 动态变量 / `home_devices` / `[SET]:[VARIABLES]` / `disableIntents` | `feat/dynamic-variables`（8 个 commit）+ `docs/测试报告/2026-11-29-*` + `test/20261216-executor-dynvar` |
| 设备控制 / 模板 892→1306 / 报修 `deviceRepair` | `test/20261224-appsj9-console`、`feat/dynamic-variables` |
| 真实应用 `appsj9ix04c8f57` 回滚 | `90-附件与临时/_appsj9_20261224/app-before.json`（应用配置备份）、`backup-app-*.json` |

## 四、新增测试窗口的流程

1. 从 `release/local` 切 `test/<YYYYMMDD>-<主题>` 分支（如 `test/20261221-rag-executor`），**不合并**进 `release/local`。
2. 在 `experiments/<YYYYMMDD>-<主题>/` 放：`README.md`（元信息/结论/文件说明）+ 可提交文本件（prompt、用例 csv/json、结果摘录、报告）。**不要**放：应用备份 JSON、`.env`/密钥、png/zip 等大文件、整份语料。
3. 推送分支；在本文件「实验总表」与「按模块速查」各加一行/一项，写清分支、结论与本地原始归档路径。
4. 若实验结论需要落到产品代码：另开 `feat/<主题>` 分支实现并关联本表编号；实验分支保持只读不改。
