# 20261225 全量知识库 RAG 泛化诊断与回归验收（test/20261225-fullkb-generalization）

> 入口报告：`report/回归验收报告-全量知识库泛化-20261225.md`
> 来源工作目录：`90-附件与临时/全量知识库泛化-20261225/`（H5 运行时/线上配置零改动；本分支只归档测试资产与结果）

## 一句话结论

截图里的「1036介绍一下 / 介绍一下1036产品 / 1036是啥产品 / 1036有啥功能」→「说明书未记载」而「1036是什么」正常，**不是人设提示词限制/过拟合（最小提示词结果完全相同），而是 RAG 检索召回**：全量推介语料 1,814 张细粒度卡（每页 PPT 一张），档案卡只有 `Q：AB1036-C 是什么产品？` 一种写法，口语问法匹配不上，86 张「…介绍是什么」卡抢走"介绍"；简称「1036/1325」召回为空或别型号（回显检索结果实证）。提示词有次要过拟合痕迹（固定话术/示例型号/品牌中立误伤「1036怎么样」/v32「只引用明确写到所问型号」在简称场景放大漏答），是放大器。

语料侧原型 **clean-v47-proto**（41 档案卡扩口语问法、49 卖点卡补功能问法、86 张去「介绍」字样；只改 Q 不改 A）在隔离测试库（`kbsmprb3w408mka`，箭牌 9 文档 / 3,331 片）实测：8 条原失败问法 5 条恢复命中 AB1036-C 档案卡；存量 84 验收无回退（v46 81/84 ↔ v47 82/84）、v4.1 全量 330 回归无回退（v46 226/319 ↔ v47 224/319）。

## 目录

| 目录 | 内容 |
|---|---|
| `report/` | 回归验收报告（含复现、第一性原理诊断、提示词过拟合逐条检查、实验矩阵、回归验收） |
| `prompts/` | `v0-min-plain.txt` 最小提示词 · `v0-min-alias.txt` 最小+别名桥接 · `v-cand1.txt`（3901 方向）· `prompt-3663-cand1.txt`（3663 仅换产品知识段）· `debug-echo.txt` 检索回显探针 · 两份线上人设快照（3901 v49 / 3663 v32） |
| `cases/` | `cases-generalization.json` 37 条新问法泛化集（app A）· `…-appsj9.json`（app B）· `cases-regression-appA.json` 84 条（acceptance+waves 去重）· `cases-v41-appsj9.json` 330 条（v4.1 全量回归）· 回显/补跑子集 |
| `scripts/` | `rag-probe.mjs`（app A WS 探针，含 --fast）· `ws-run-appsj9.mjs`（app B WS 探针，含 --prompt 临时角色）· `eval-gen*.mjs` · `judge-v41.mjs` · `judge-accept.mjs` · `build-clean-v47-proto.mjs` · `rebuild-test-kb-v47.mjs` · `reupload-pitch-v47.mjs` · `rerun-errored.mjs` 等 |
| `corpus/` | `箭牌-产品推介-清洗-clean-v47-proto.md`（被改的 1 份，sha256 前缀 `a8d02e3a6e260c7b`）+ README |
| `results/` | 各实验臂原始 JSON/日志、判定 JSON、KB/控制台快照（`app-*-snapshot.json`、`kb-list-*.json`） |

## 关键数字

- 泛化集 37 条（34 计分）：AI 助手 v32 + v46 `27/34` → v0-min-plain `27/34`（相同失败）→ v0-min-alias `30/34` → cand1 `31/34`*（有扩写风险）→ v32 + v47 `28/34` → cand1 + v47 `30/34`（1036 问法 13/15）；卫浴中控 v49 + v46 `24/34` → v49 + v47 子集 `8/11`（G13/G14/G28 仍挂，需配合人设精简）。
- 回显检索：v46 下「1036介绍一下」→ AB1039-P 产品视图介绍卡；「1036有啥功能」「1325介绍一下」→ 空。v47 下 1036 的 介绍一下/是啥/有啥功能/怎么样 均命中 AB1036-C 档案卡；「1036有什么功能」仍 AKB1106-Y、「1325介绍一下」仍空。
- 回归：app A 84 条 v46 `81/84` ↔ v47 `82/84`；app B 330 条 v46 `226/319` ↔ v47 `224/319`。

## 线上状态（测试结束时回读）

- 生产库 `kbsmpwszbbrb2rp`（箭牌）/`kbsmpwt0h6ujmzc`（法恩莎）/`kbsmpx80ub5ibva`（安华）/`kbsjskpekffyrjs`（对照）仍 **v4.6**，未改；
- 角色 `appsk93a6bsmq4u` 3901 = 1774 字 v49、模板 1325；`appsj9ix04c8f57` 3663 = 2734 字 v32、模板 1333；均未改；
- 测试库 `kbsmprb3w408mka`（原 QA清洗测试6）现为 **clean-v47-proto 箭牌 9 文档 / 3,331 片**（description 已注明 v47 原型；原 v4.1 文档清单见 `results/test-kb-before-v47.json`，可用 `clean-v41/箭牌` 同法还原）。
- 还原/复现命令见报告 §8。
