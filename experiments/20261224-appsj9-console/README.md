# 实验档案 · 20261224 真实应用 appsj9ix04c8f57 控制台调优

| 项 | 值 |
|---|---|
| 实验编号 | EXP-20261224-01 |
| 模块 | H5 真实应用落地：控制（模板 1306）、RAG 执行器、动态变量、待定意图 `suggestControl`、报修 `deviceRepair` 标签 |
| 时间 | 2026-12-24 11:41 ~ 13:30 |
| 测试应用 | `appsj9ix04c8f57`（箭牌AI助手，线上 H5 应用） |
| 分支 | `test/20261224-appsj9-console`（实验档案，不合并） |
| 角色 / Prompt | 角色 3663：`prompts/人设20261224-v2..v13.txt`（v13 = 6724 字，已完成全量回归）；**v14 = 984 字精简约稿（无 few-shot 示例，13:26 刚写入，结果待测）**；原稿 `persona-20261224-原稿.txt` |
| 原始归档 | `90-附件与临时/_appsj9_20261224/`（含全部备份、中间结果与截图；不在仓库） |

## 最终配置（v13 + 模板 1306，见 `结果报告-20261224.md`）

- 角色 3663：Prompt v13（6724 字），`temperature 0.8 / top_p 0.8 / max_context_turns 5`。
- Function 模板：`892 → 1306`「箭牌AI助手控制20261224」，仅 1 个 `control_device`（6 参数全选填：`feature / operation / categoryCode / room / deviceName / say`），取自 1147 候选模板同款定义 + 补充负例边界（`function-templates/`）。892 原样保留。
- **知识库意图模板 `10000101`（arrow_product_kb）已解绑**（控制台保存下发 `-1`，回读字段消失）；角色 Prompt 改用 RAG 执行器 `{{sys_rag.productKb()}}`。
- **RAG 建连必传**：`config.ragCfgs = [{ id: "productKb", kbIds: ["kbsj9qdy2ks855c","kbsjskp328x52t1","kbsjskp8ssw3nsm","kbsjskpekffyrjs"], recall: { topK: 3 } }]`；不传时 6/7 知识题退化为「说明书未记载」（`results/test-norag.json`）。
- 建连同时带：`variables.home_devices`、`disableIntents: ["WEB_SEARCH","CONTENT","VISION"]`；WS 探针用固定 License `DEVID-ARROW-H5-0001`。
- ⚠️ 截至本档案快照：**生产 H5 服务端 `arrow-h5-platform` 的 `agentConfig()` 尚未传 `ragCfgs`**，旧 H5 页面也不识别 `[E]:[TAG_MSG]` → 代码修复分支：`feat/rag-executor`（已开）与 `feat/pending-intent-tag`（待开）。

## 人设迭代结论

- v1（附件原稿）→ v13：修正 ① 只允许调 `control_device`（报修/定时不调 `open_repair` / `create_scene`，靠模板 1306 + 人设约束）；② 方法类问句（怎么开/怎么关/怎么用）严禁调 `control_device`；③ 删除 `default` 占位；④ `deviceRepair` 改逐字关键词闸门 + 代号/疑问句排除；⑤ `suggestControl` 自检硬闸门 + 反例 + 座圈太热表外例。
- 教训：在故障标签段里写 few-shot 示例或反复提 E8 会显著提高 E8 误出 `deviceRepair` 的概率（v3 5/5、v6 5/6、v8 6/6）；不出现 E8 字样 + 逐字闸门后改善但仍随机（约 3/5）。
- v14（13:26，984 字精简约稿）：删掉词表、自检与全部 few-shot 示例，只保留角色/设备/控制/知识/标签最小规则；用于验证「去示例去词表」方案，结果尚未跑（`cases/cases-v14.json`）。

## 测试结果（v13 + 模板 1306，`results/test-final-full-v13.json`）

- 全量 43 问：RAG 8/8、动态变量 1/1、`control_device` 4/4 参数正确、方法/定时负例 6/6 不误调；`suggestControl` 正例 8/8、负例 6/6 干净；`deviceRepair` 正例 5/5；E8 类 5 条中 3 条随机误带 `deviceRepair`（隔离探针 8/8 干净），需端侧兜底闸门（关键词白名单 + 排除 `[A-Za-z]\d|是什么|什么意思|代表什么|什么原因|正常吗|怎么开|怎么关|先查|不亮`）。
- 端侧注意：`[A]` 仍带 `{"XCUSTOM"...}` 需截断；`[E]:[TAG_MSG]` 单独解析；报修 message 是模板话术（「已为您提交报修申请」），不是真实工单。

## 本目录内容

- `结果报告-20261224.md`（完整记录：配置、v1–v13 迭代、最终结果、残余风险）
- `prompts/`：原稿 + v2..v14
- `function-templates/`：`tpl-1306-final.json`、`tpl-real-app-only-control.mjs`、`update-tpl-spec.mjs`
- `scripts/`：`ws-run.mjs`（WS 批量探针）、`make-persona-v13/v14.mjs`、`apply-role-v13/v14.mjs`
- `cases/`：`cases-v3/v5/v8/final/v14.json`、`cases-e8.json`
- `results/`：`test-final-full-v13.json`、`test-final-console.json`、`test-norag.json`、`test-run12-full-tpl1306.json`
