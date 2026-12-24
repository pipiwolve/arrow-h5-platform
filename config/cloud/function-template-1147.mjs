// 候选 Function 模板（SDK_MSG，给 H5 / 小程序 / App 用）。先在实例级用 cfg.functionTemplateId 验证，验证通过再考虑绑定。
// 与线上模板 892 的差别：
//   1. 全部参数选填。892 把 feature / operation 设成必填，方法类问句一旦被路由进来，平台会追着要参数，模型甚至把参数定义念给用户。
//   2. 控制参数只剩语义字段（feature / operation / categoryCode / room），去掉 cmd / param / value 兼容字段，模型少填一半东西。
//      H5 后端 resolveControl() 本来就按 feature / operation 解析，不依赖这三个字段。
//   3. 描述里带 {{home_devices}}，例句和参数样例覆盖口语、同义词、否定、疑问句式、多轮省略。
export default {
  name: '箭牌智家控制v2',
  description: '箭牌 H5 / 小程序 / App：参数全选填 + 动态变量 + 口语化例句',
  functions: [
    {
      name: 'control_device',
      description: [
        '用户明确要你现在就去开、关、冲家里的卫浴设备时调用。家里已接入的设备：{{home_devices}}。',
        '只提取用户这句话明确说到的内容，没说的留空，由系统按品类、功能和位置筛选设备并执行。不替用户挑设备，不反问是哪一台，不向用户索要任何参数。',
        '用户只说「把它关掉」「关掉它」「再打开」「也打开」这类没有点名功能的句子时，只填 operation，feature 留空，由系统沿用上一轮的功能；不要自己猜功能，也不要填成电源开关 onoff。',
        '以下情况不要调用，直接回答：问使用方法（怎么打开、怎么用）、问是不是开着或在不在线、问耗电耗水、问原理、问保修和故障排查、聊天、天气、购物咨询、只是说有点冷有点黑而没有明确说要打开。',
        '「小冲」「小便冲」「冲小」不是冲水：不要填 watering，也不要调用，直接告诉用户暂时只能大冲。「不用冲水了」「别冲了」是取消，也不要调用。座温、水温、除雾、亮度没有对应功能，不要用电源开关代替。',
      ].join('\n'),
      examples: [
        '来个大冲', '冲个水', '帮我冲一下马桶', '把马桶盖打开', '马桶盖合上',
        '把镜柜的灯打开', '夜灯关一下', '别开夜灯', '浴霸关了', '不用暖风了',
        '暖风开一下', '脚触感应开一下', '开启自动润瓷', '能帮我冲个水吗', '麻烦把马桶夜灯关一下',
        '把主卫马桶的夜灯打开', '把它关掉', '再打开',
      ],
      parameterExampleList: [
        { inputExample: '来个大冲', matchedParameters: [{ paramName: 'feature', paramValue: 'watering' }, { paramName: 'operation', paramValue: 'on' }] },
        { inputExample: '冲个水', matchedParameters: [{ paramName: 'feature', paramValue: 'watering' }, { paramName: 'operation', paramValue: 'on' }] },
        { inputExample: '帮我冲一下马桶', matchedParameters: [{ paramName: 'feature', paramValue: 'watering' }, { paramName: 'operation', paramValue: 'on' }, { paramName: 'categoryCode', paramValue: '01' }] },
        { inputExample: '把马桶盖打开', matchedParameters: [{ paramName: 'feature', paramValue: 'auto_closing' }, { paramName: 'operation', paramValue: 'on' }, { paramName: 'categoryCode', paramValue: '01' }] },
        { inputExample: '马桶盖合上', matchedParameters: [{ paramName: 'feature', paramValue: 'auto_closing' }, { paramName: 'operation', paramValue: 'off' }, { paramName: 'categoryCode', paramValue: '01' }] },
        { inputExample: '把镜柜的灯打开', matchedParameters: [{ paramName: 'feature', paramValue: 'night_light' }, { paramName: 'operation', paramValue: 'on' }, { paramName: 'categoryCode', paramValue: '06' }] },
        { inputExample: '夜灯关一下', matchedParameters: [{ paramName: 'feature', paramValue: 'night_light' }, { paramName: 'operation', paramValue: 'off' }] },
        { inputExample: '别开夜灯', matchedParameters: [{ paramName: 'feature', paramValue: 'night_light' }, { paramName: 'operation', paramValue: 'off' }] },
        { inputExample: '浴霸关了', matchedParameters: [{ paramName: 'feature', paramValue: 'warm_air' }, { paramName: 'operation', paramValue: 'off' }, { paramName: 'categoryCode', paramValue: '02' }] },
        { inputExample: '不用暖风了', matchedParameters: [{ paramName: 'feature', paramValue: 'warm_air' }, { paramName: 'operation', paramValue: 'off' }] },
        { inputExample: '脚触感应开一下', matchedParameters: [{ paramName: 'feature', paramValue: 'kicking' }, { paramName: 'operation', paramValue: 'on' }] },
        { inputExample: '能帮我冲个水吗', matchedParameters: [{ paramName: 'feature', paramValue: 'watering' }, { paramName: 'operation', paramValue: 'on' }] },
        { inputExample: '把主卫马桶的夜灯打开', matchedParameters: [{ paramName: 'feature', paramValue: 'night_light' }, { paramName: 'operation', paramValue: 'on' }, { paramName: 'categoryCode', paramValue: '01' }, { paramName: 'room', paramValue: '主卫' }] },
      ],
      callMode: 'SDK_MSG',
      inputs: [
        { paramName: 'feature', paramType: 'String', required: false, paramDescription: '用户明确要控制的功能，只能取：watering=冲水、大冲、冲一下、冲个水；night_light=夜灯、镜柜的灯；auto_closing=自动翻盖、马桶盖翻开或合上；kicking=脚触感应；auto_oiling_porcelain=自动润瓷、润瓷；onoff=设备电源、整机开关；water_in=浴缸进水、放水；warm_air=浴霸暖风、暖风、取暖。这句话没说功能就留空，不要猜。「小冲」「小便冲」不是 watering。onoff 只在用户明确说到电源、断电、通电、整机开关时才填；「把它关掉」这类没有点名功能的句子不填 feature，也不填 onoff。' },
        { paramName: 'operation', paramType: 'String', required: false, paramDescription: 'on 或 off。打开、开一下、启动、来一个、冲一下、翻开=on；关闭、关掉、合上、停、不用了=off。冲水只能是 on，「不用冲水了」「停止冲水」不要填 off。这句话没说就留空。' },
        { paramName: 'categoryCode', paramType: 'String', required: false, paramDescription: '用户明确点名的品类编码：01=马桶（坐便器、厕所），02=浴霸，04=浴缸，06=镜柜。没点名品类就留空，不要根据设备清单猜。' },
        { paramName: 'room', paramType: 'String', required: false, paramDescription: '只填用户这句话明确说出的房间或位置，例如主卫、客卫。没说就留空。' },
        { paramName: 'deviceName', paramType: 'String', required: false, paramDescription: '只有用户完整念出设备清单里的设备号时才填，其他情况一律留空。' },
        { paramName: 'say', paramType: 'String', required: false, paramDescription: '一句不超过 15 字的日常话，说明准备做什么，例如「准备冲水」。不写设备号，不说已经完成。' },
      ],
    },
    {
      name: 'create_scene',
      description: '用户要设置一个按时间自动重复执行的设备场景时调用，例如「每天早上七点打开浴霸暖风」。马上就要执行的开关不要用这个。提醒待办、闹钟不是设备场景，不要调用。',
      examples: ['每天早上七点打开浴霸暖风', '每天晚上十点把夜灯关掉', '工作日早上六点自动冲水', '每周一早上打开脚触感应'],
      parameterExampleList: [
        { inputExample: '每天早上七点打开浴霸暖风', matchedParameters: [{ paramName: 'conditionList', paramValue: '[{"time":"07:00"}]' }, { paramName: 'actionList', paramValue: '[{"feature":"warm_air","operation":"on","categoryCode":"02"}]' }] },
        { inputExample: '每天晚上十点把夜灯关掉', matchedParameters: [{ paramName: 'conditionList', paramValue: '[{"time":"22:00"}]' }, { paramName: 'actionList', paramValue: '[{"feature":"night_light","operation":"off"}]' }] },
      ],
      callMode: 'SDK_MSG',
      inputs: [
        { paramName: 'conditionList', paramType: 'String', required: false, paramDescription: '从原话提取触发时间，填 JSON 数组字符串，例如 [{"time":"07:00"}]。没说具体时间就留空，不要向用户索要。' },
        { paramName: 'actionList', paramType: 'String', required: false, paramDescription: '要执行的设备动作，填 JSON 数组字符串，每项写 feature 和 operation，例如 [{"feature":"warm_air","operation":"on"}]。' },
        { paramName: 'say', paramType: 'String', required: false, paramDescription: '一句话说明准备创建的场景，不超过 25 字。' },
      ],
    },
    {
      name: 'open_repair',
      description: '打开报修入口，或查询已有报修的进度。只做跳转，不创建工单，也不控制设备。用户明确说报修、帮我报修，或问报修进度时调用；只是问故障怎么办、怎么回事，不要调用。',
      examples: ['我家马桶不出水了，我要报修', '马桶坏了帮我报修', '帮我查一下报修进度', '报修处理到哪了'],
      parameterExampleList: [
        { inputExample: '我家马桶不出水了，我要报修', matchedParameters: [{ paramName: 'kind', paramValue: 'report' }] },
        { inputExample: '帮我查一下报修进度', matchedParameters: [{ paramName: 'kind', paramValue: 'progress' }] },
      ],
      callMode: 'SDK_MSG',
      inputs: [
        { paramName: 'kind', paramType: 'String', required: false, paramDescription: '查进度填 progress，其他报修填 report。判断不了就填 report，不要向用户索要。' },
        { paramName: 'say', paramType: 'String', required: false, paramDescription: '一句话说明准备打开报修或查询进度。' },
      ],
    },
  ],
};
