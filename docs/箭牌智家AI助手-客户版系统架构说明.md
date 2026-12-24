# 箭牌智家 AI 助手

## 客户版系统架构说明

> 文档日期：2026-11-30
> 适用对象：箭牌小程序 / App 研发、业务后端、产品知识库维护人
> 配套文档：《控制台配置交付手册》讲控制台字段、语料格式和验收用例；《接入操作指引（动态变量与 Function Call）》讲建连、帧格式和处理规则。本文只讲系统怎么分层、谁负责什么、端和云之间传什么，具体配置以配套文档为准。

---

## 一、架构总览

系统分四层：

| 层级 | 角色 |
|---|---|
| 端侧交互层 | H5 / 小程序 / App，负责采集输入、播放语音、展示卡片和回执 |
| 百度云端 Agent | 负责语义识别、意图路由、知识问答和语音合成 |
| 客户业务后端 | 负责建连签名、设备目录、指令映射、校验与下发 |
| 厂家 IoT 平台与设备 | 负责设备目录、在线状态、控制接口与回执 |

两条链路：

- **端侧 ↔ 云端**：BRTC / WebSocket，传语音、文本 query、`[F]` 函数事件和回执。
- **端侧 ↔ 业务后端**：HTTPS，取设备上下文、提交用户选择、拿执行结果。
- **业务后端 ↔ 厂家 IoT**：设备目录查询与控制接口。

一条原则：**云端只负责「听懂」和「回答」，不直接控制设备。** 设备筛选、参数校验、指令下发和结果解释都在客户业务后端完成；端侧只负责交互和展示。

```mermaid
flowchart TB
    U[用户：文字或语音] --> C[端侧交互层<br/>H5 / 小程序 / App]
    C <-->|BRTC / WebSocket<br/>语音、query、F 事件| A[百度云端 Agent]
    C <-->|HTTPS<br/>设备上下文、选择、执行结果| B[客户业务后端]
    B <-->|设备目录与控制接口| I[厂家 IoT 平台]
    I <-->|设备通信| D[真实设备]
```

---

## 二、分层职责

| 层级 | 职责 |
|---|---|
| 端侧交互层 | 麦克风 / 文本输入；播放 TTS；维护 WS；解析 `[A]` 和 `[F]`；渲染控制、场景、报修卡片；展示并播报回执 |
| 百度云端 Agent | 判断控制、知识问答、闲聊；输出 Function Call 结构化参数；检索知识库并回答；合成语音 |
| 客户业务后端 | 调用建连接口并签名；组装 `home_devices` 动态变量；查询厂家目录；按品类和功能筛选；语义到厂家指令的映射与参数校验；防重复；组装回执；记录审计 |
| 厂家 IoT 平台与设备 | 提供设备标识、品类、在线状态；接收控制请求；返回平台回执；与硬件通信 |

补充两点：

- 报修、进度、统计这类入口可以由端侧直接跳转或走业务规则，不必经过云端 Agent；是否走云端由客户按产品形态决定。
- 云端返回的 Function Call 只是「语义槽位」，不是最终设备指令；最终下发什么由业务后端决定。

---

## 三、端云协议与数据流

### 3.1 建连与上下文注入

业务后端调用百度智能云「创建大模型互动实例」接口，拿到实例 ID 和 token，再交给端侧建立 BRTC / WebSocket 连接。

`config` 是一个 JSON 字符串，和本次会话相关的字段主要有：

| 字段 | 作用 | 建议 |
|---|---|---|
| `variables.home_devices` | 把当前家庭的设备清单注入人设占位符 | 每次建连都传，格式见下 |
| `disableIntents` | 关闭联网搜索、内容资源、视觉等系统意图 | 固定传 `["WEB_SEARCH","CONTENT","VISION"]` |
| `functionTemplateId` | 指定 Function Call 模板 | 控制台已绑定可不传 |
| `sceneRoleCfg` | 覆盖角色人设 | 控制台已调好人设时不传 |

设备清单用短格式，一行说完：

```
马桶(马桶/在线)、浴霸(浴霸/离线)、XL智能镜柜(镜柜/在线)
```

通话中家庭设备或在线状态变化时，端侧发 `[SET]:[VARIABLES]:{"home_devices":"..."}` 刷新，不需要重连。

> 为什么必须放在建连：系统意图在控制台没有应用级开关，只能在建连 `config` 或切换角色的 `scene_role_cfg` 里禁用。详见 [意图定制与优化](https://cloud.baidu.com/doc/RTC/s/8mq0ch1tt)。

### 3.2 一次对话涉及的消息

| 方向 | 消息 | 含义 |
|---|---|---|
| 端 → 云 | `[T]:文本` | 用户输入的一句话 |
| 云 → 端 | `[A]:文本` | 助手回答（同时有 TTS 音频） |
| 云 → 端 | `[F]:{...}` | Function Call 事件 |
| 端 → 云 | `[F]:{...}` | 函数回执 |
| 云 → 端 | `[Q]:文本` | query 回显 |
| 端 → 云 | `[SET]:[VARIABLES]:{...}` | 刷新动态变量 |
| 端 → 云 | `[B]` | 打断当前播报 |

完整帧定义和字段以 [客户端和智能体之间的消息格式](https://cloud.baidu.com/doc/RTC/s/sm9qgxvfq) 为准。

### 3.3 Function Call 事件长什么样

云端返回的 `[F]` 帧里，`content` 是一个 JSON 字符串，解析后是这样：

```json
{
  "function_name": "control_device",
  "parameter_list": [
    { "feature": "warm_air" },
    { "operation": "on" }
  ]
}
```

三个要点：

1. `content` 是字符串，要再 `JSON.parse` 一次。
2. `parameter_list` 是「单键对象」数组，不是普通对象；值全部是字符串。
3. 云端只给语义槽位。品类、家庭、设备 ID、厂家指令和参数，由业务后端结合用户原话、设备目录和适配表补齐。

Function Call 模板建议只保留三个函数，参数全部选填：

| 函数 | 用途 | 主要参数 |
|---|---|---|
| `control_device` | 立即控制设备 | `feature`、`operation`、`categoryCode`、`room`、`deviceName` |
| `create_scene` | 创建按时间重复执行的场景 | `conditionList`、`actionList` |
| `open_repair` | 打开报修入口或查询进度 | `kind` |

参数全部选填的原因：必填参数会让「怎么打开」这类问句被路由进来后触发平台追问，模型甚至会把参数定义念给用户。

### 3.4 回执怎么回

处理完后，端侧按原 `session_id` 回一帧 `[F]`：

```json
{
  "session_id": "云端下发的会话标识",
  "result": "ok",
  "message": "好的，浴霸暖风已打开。",
  "post_function": [
    { "type": "text", "content": "好的，浴霸暖风已打开。" }
  ]
}
```

- `message` 是**写给用户听的话**，云端会直接播报；它不会作为 `[A]` 再回显到页面，所以端侧要自己把这句话显示出来。
- `result` 用 `ok` / `error` 表示处理结果；`error` 时 `message` 也要给用户能听懂的解释。
- `post_function` 是文本块数组，**和 `message` 写同一句话**。`result` 为 `error` 时也要带，否则这一轮可能没有声音。

> 重要：函数结果就是这一轮的最终回答，云端不会再让模型接着说。所以兜底话术、失败原因、下一步建议，都要放在回执的 `message` 里。

### 3.5 哪些信息由谁补

| 信息 | 来源 | 说明 |
|---|---|---|
| 功能与操作 | 云端 | `feature`、`operation`，例如 `warm_air`、`on` |
| 目标品类 | 云端或业务后端 | 云端缺失时，按功能和原话推断 |
| 家庭上下文 | 业务后端 | 当前家庭 ID，正式环境按登录用户取 |
| 候选设备 | 业务后端 | 查厂家目录后按品类和功能筛选 |
| 最终设备 ID | 用户选择或唯一候选 | 执行前必须复核在线状态和归属 |
| 厂家指令与参数 | 业务后端 | 例如暖风映射为 `switch_warm_air`，参数 `switch=on` |

---

## 四、示例：「打开浴霸暖风」的完整流程

```mermaid
sequenceDiagram
    actor U as 用户
    participant C as 端侧
    participant A as 云端 Agent
    participant B as 业务后端
    participant I as 厂家 IoT
    B->>I: 建连前读取设备目录
    B-->>C: 通过 config.variables 注入 home_devices
    U->>C: 打开浴霸暖风
    C->>A: [T]: 打开浴霸暖风
    A-->>C: [F]: control_device(warm_air, on)
    C->>B: 转交函数参数和用户原话
    B->>I: 查询当前家庭设备
    I-->>B: 设备列表与在线状态
    B->>B: 筛选支持暖风的浴霸，校验参数
    alt 没有匹配
        B-->>C: 未找到可执行设备
    else 只有一台
        B->>I: 直接下发暖风开启
        I-->>B: 平台回执
        B-->>C: 执行结果
    else 多台
        B-->>C: 候选设备列表
        U->>C: 选择目标设备
        C->>B: 提交请求标识和所选设备
        B->>I: 复核并下发
        I-->>B: 平台回执
        B-->>C: 执行结果
    end
    C->>A: [F]: 回执 message
    C-->>U: 展示并播报 message
```

### 4.1 选择和执行的阶段划分

| 筛选结果 | 建议交互 |
|---|---|
| 没有匹配设备 | 直接说明原因，停止下发 |
| 只有一台匹配设备 | 直接执行，不再让用户点选 |
| 多台匹配设备 | 展示候选，用户选择后执行 |
| 设备离线、参数缺失或不合法 | 说明原因或要求补充，校验通过后再执行 |
| 操作风险较高 | 先确认，确认后执行 |

选择卡点击不需要再发一次用户 query，也不需要重新让模型识别：业务后端用请求标识取回已保存的动作，绑定设备后继续处理。

### 4.2 「平台已受理」不等于设备动作完成

回执只代表厂家控制接口接受了请求。设备动作是否完成，要靠设备状态查询或动作完成回调来确认；这部分需要客户在业务后端接入。

---

## 五、配置入口与官方文档

### 5.1 控制台入口

控制台：https://console.bce.baidu.com/rtc/

| 页面 | 地址 | 用途 |
|---|---|---|
| 互动应用 | https://console.bce.baidu.com/rtc/#/rtc/interaction | 创建应用、拿 AppID、绑定 Function Call / 知识库意图模板、配置角色 |
| 意图设置 | https://console.bce.baidu.com/rtc/#/rtc/intentionSetting~type=rag | 创建知识库意图模板、配置意图和例句 |
| 知识库 | https://console.bce.baidu.com/rtc/#/rtc/knowledgeBase | 创建知识库、上传语料、查看解析状态 |
| License 资源 | https://console.bce.baidu.com/rtc/#/rtc/resource | 创建 License、绑定 AppID，拿 LicenseKey |
| AK 管理 | https://console.bce.baidu.com/iam/#/iam/accesslist | 创建 AK/SK，只放业务后端 |

> 控制台路由可能随版本调整；登录后从左侧「大模型实时互动」进入对应页面即可。

### 5.2 官方文档

| 文档 | 地址 | 看什么 |
|---|---|---|
| RTC 产品文档首页 | https://cloud.baidu.com/doc/RTC/index.html | 全部文档入口 |
| 大模型实时互动概述 | https://cloud.baidu.com/doc/RTC/s/cmadw0u0z | 产品能力与概念 |
| 创建大模型互动实例 | https://cloud.baidu.com/doc/RTC/s/hm8zjic1q | 建连接口、`config` 字段、实例生命周期 |
| 客户端和智能体之间的消息格式 | https://cloud.baidu.com/doc/RTC/s/sm9qgxvfq | `[T]` / `[A]` / `[F]` / `[Q]` 帧定义 |
| Funcall 功能使用最佳实践 | https://cloud.baidu.com/doc/RTC/s/wmwbiw7pq | 函数配置、`SDK_MSG`、参数与回调 |
| Function Call 管理 | https://cloud.baidu.com/doc/RTC/s/Jmh4ql608 | 模板创建、更新、绑定 |
| 动态变量管理最佳实践 | https://cloud.baidu.com/doc/RTC/s/pmpce5rtk | `{{变量名}}`、`config.variables`、`[SET]:[VARIABLES]` |
| 意图定制与优化 | https://cloud.baidu.com/doc/RTC/s/8mq0ch1tt | `disableIntents` 取值、意图路由 |
| 知识库管理 | https://cloud.baidu.com/doc/RTC/s/xmnr62o2h | 知识库与文件管理接口 |
| 知识库使用最佳实践 | https://cloud.baidu.com/doc/RTC/s/Fmnraroa4 | 语料、切片、意图设计 |
| 音色库 | https://cloud.baidu.com/doc/RTC/s/dme13dmvf | 可选音色与方言音色 |
| 音色管理 | https://cloud.baidu.com/doc/RTC/s/Umh4lwjxt | 音色列表接口 |
| 多语言接入 | https://cloud.baidu.com/doc/RTC/s/Kmg4p7vii | `lang` 取值、8 种方言 |
| License 使用指南 | https://cloud.baidu.com/doc/RTC/s/2me89fl3l | License 绑定与鉴权 |
| 接口鉴权 | https://cloud.baidu.com/doc/RTC/s/em8y48zz6 | AK/SK 签名 |

### 5.3 建议配置顺序

1. 创建互动应用（多模态互动），拿 AppID。
2. 建知识库、上传清洗后的问答对语料，等状态变成「可用」。
3. 建知识库意图模板，按型号配意图和例句，绑到应用。
4. 建 Function Call 模板，参数全部选填，出口选 `SDK_MSG`，绑到应用。
5. 配角色人设，写清控制、知识、闲聊的分流边界。
6. 业务后端接入建连接口，传 `variables.home_devices` 和 `disableIntents`。
7. 按验收用例逐条回归。

每一步的字段和截图见《控制台配置交付手册》。

---

## 六、边界与客户侧配置前提

### 6.1 现有验证覆盖

现有 H5 参考实现验证了以下链路，可作为对接参考：

- 真实家庭设备目录查询，按品类和功能筛选。
- 马桶、浴霸、镜柜已适配功能的控制，以及选择、确认、在线与参数校验、回执展示。
- 产品功能、使用方法等知识问答。
- 报修、进度入口卡片。
- 执行记录与审计。

### 6.2 客户侧需要自行完成

| 事项 | 说明 |
|---|---|
| 正式 AppID 与 License | 在客户自己的百度智能云账号下创建，绑定后把 LicenseKey 放业务后端 |
| Function Call 模板 | 按实际设备能力定义函数和参数，参数全部选填，出口 `SDK_MSG` |
| 知识库与意图 | 按型号清洗语料、建库、配意图例句，绑定到应用 |
| 角色人设 | 写清分流边界、回答风格和不知道时的说法 |
| 建连参数 | 每次建连带 `home_devices` 和 `disableIntents`；家庭或设备变化时刷新变量 |
| 设备目录与权限 | 按登录用户取家庭和设备，校验归属、在线状态和品类能力 |
| 指令映射 | 把 `feature` / `operation` 映射到厂家 IoT 的实际指令和参数 |
| 执行闭环 | 接设备动作完成回调或状态查询，区分「平台受理」和「设备已执行」 |

### 6.3 已知边界

| 项目 | 说明 |
|---|---|
| 家庭切换 | 参考实现使用固定家庭；正式环境要按登录用户动态取家庭并做权限校验 |
| 房间识别 | 设备目录的房间字段可能为空，不能据此区分主卫、客卫 |
| 能力来源 | 部分能力来自软件适配表，需要与具体型号和厂家协议核对 |
| 同品类多台 | 参考环境每个品类只有一台；多台消歧要在真实环境验证 |
| 新品类、新功能 | 要补能力与指令适配、参数策略，并同步云端模板和知识库 |
| 多轮与恢复 | 跨轮目标继承、执行终态上下文、中断恢复需要端侧和后端一起处理 |
| 报警与工单 | 参考实现只做入口，真实事件、工单创建和进度查询需另行接入 |

---

## 七、参考验证环境

现有 H5 参考实现部署在 https://129.204.5.91/ ，连接真实家庭设备，用于联调参考。它只是验证载体，不是交付给客户的最终形态；正式的小程序 / App 由客户按本文架构和配套配置文档自行实现。
