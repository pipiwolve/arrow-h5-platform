import crypto from 'node:crypto';
import { catalogRows, controlCandidates, resolveControl, summarizeCatalog } from './device-catalog.mjs';

// 模型请求控制；业务层准备候选并保存动作；用户点选只提交请求号和设备号。
export function createDeviceController({ scenario, devices, liveDevices, gate, turn, singleMode = 'auto', ttlMs = 300_000, now = Date.now }) {
  const pending = new Map();
  const calls = new Map();
  const lastFeature = new Map();
  const copy = (value) => structuredClone(value);

  function prune() {
    for (const [key, rec] of pending) if (now() - rec.createdAt > ttlMs) pending.delete(key);
    for (const [key, rec] of calls) if (now() - rec.at > ttlMs) calls.delete(key);
    for (const [key, rec] of lastFeature) if (now() - rec.at > ttlMs) lastFeature.delete(key);
  }

  async function load(force = false) {
    const live = await liveDevices(force);
    if (!live?.ok || !Array.isArray(live.rows)) throw new Error(live?.error || '没有成功取得当前家庭设备列表，请稍后重试。');
    if (live.homeId !== undefined && Number(live.homeId) !== Number(scenario.iot.homeId)) throw new Error('设备目录所属家庭发生变化，请重新发起控制。');
    return catalogRows({ rows: live.rows, devices, commands: scenario.commands });
  }

  function failure(message, catalog) {
    return { state: 'REJECTED', catalog, spoken: message, receipt: message, cards: [
      { event: 'demo.gate', data: { decision: 'deny', level: 'X', reasons: [message] } },
    ] };
  }

  // 模型把问句、闲聊路由进了控制函数，或没填功能、动作。这不是执行失败：不下发、不出卡。
  // 云端收到函数结果后不会再让模型说话，函数结果就是最终回应，所以该说的话必须在这里直接给出。
  function notControl(action, reason, userText, catalog) {
    const feature = action?.feature || '';
    const what = scenario.commands.find((item) => item.feature === feature || item.cmd === `switch_${feature}`)?.desc || '';
    const said = String(userText || '');
    let line = '没听清你想让我做什么，可以再说一遍吗？';
    if (reason.startsWith('小冲和大冲')) {
      line = '小冲和大冲是不同功能，想小冲的话直接对我说“小冲”就行。';
    } else if (reason.startsWith('这是温度、亮度或定时')) {
      line = '温度、亮度这类设置请在箭牌App里调节。';
    } else if (reason.startsWith('这是在描述困扰')) {
      line = '需要的话直接告诉我要关闭或打开哪个功能。';
    } else if (reason.startsWith('冲水不能关闭')) {
      line = /不用|别|不要|不冲|取消|算了/.test(said) ? '好的，这次不冲水。' : '冲水只能冲，没有关闭，这次没有操作。';
    } else if (reason.startsWith('这是使用方法') && what) {
      line = `想${action.operation === 'off' ? '关' : '开'}的话，直接对我说“${action.operation === 'off' ? '关闭' : '打开'}${what}”就行。`;
    } else if (reason.startsWith('还没有明确是打开还是关闭') && what) {
      line = `你是想打开还是关闭${what}？`;
    }
    return { state: 'NOT_CONTROL', noop: true, catalog, cards: [], spoken: line, receipt: line };
  }

  // 「把它关掉」「再打开」指上一轮刚操作的功能。云端对这类句子有两种表现：填成整机电源 onoff，
  // 或者按约定只填开/关、功能留空。两种都在这里换成上一轮的功能：前一种真下发就是把设备断电。
  const BARE_FOLLOW_UP = /^(?:请|帮我|麻烦你?|那)?(?:把|将)?(?:它|这个|那个)?(?:关掉|关闭|关上|关了|打开|开启|开一下|开开|停掉|停了|停)(?:它|吧|了|呀)?[。！!～~]*$|^(?:再|也)(?:把)?(?:它|这个|那个)?(?:打开|开启|开一下|开|关掉|关闭|关)(?:吧|了)?[。！!]*$/;
  function followLast(input) {
    const action = input.action;
    const text = String(input.userText || '').trim();
    const last = lastFeature.get(input.sessionId);
    if (!last || !['', 'onoff', 'power'].includes(action.feature || '')) return action;
    if (/电源|断电|通电|整机|重启/.test(text) || !BARE_FOLLOW_UP.test(text)) return action;
    return { ...action, feature: last.feature, categoryCode: action.categoryCode || last.categoryCode };
  }

  async function execute(action, rows, context) {
    const picked = action.targets[0].deviceName;
    const row = rows.find((device) => device.deviceName === picked);
    if (!row?.onlineStatus) return failure('设备当前离线，这一次没有下发。');
    if (context.isCurrent && !context.isCurrent()) return { state: 'SUPERSEDED', superseded: true, cards: [] };
    gate.updateDevices(rows);
    const out = await turn.finish({ sessionId: context.sessionId, action, userText: context.userText, fill: 'off' });
    const result = out.cards.find((card) => card.event === 'demo.result');
    const state = result ? result.data.result : out.verdict?.decision === 'confirm' ? 'WAITING_CONFIRMATION' : 'REJECTED';
    const spoken = state === 'WAITING_CONFIRMATION' ? '这一步需要你在页面上确认后才会发给平台。' : out.receipt || out.spoken;
    return { ...out, state, spoken };
  }

  async function prepareOnce(input) {
    let summary;
    try {
      if (Number(input.action.homeId ?? scenario.iot.homeId) !== Number(scenario.iot.homeId)) return failure('请求家庭与当前家庭不一致，这一次没有下发。');
      // 只有 followLast 真的替换了功能（返回了新对象）才沿用上一轮的品类。
      // 模型自己猜的品类不能带进来，否则会缩小候选设备。
      const used = followLast(input);
      let action = resolveControl(used, input.userText, scenario.commands);
      if (used !== input.action && used.categoryCode) action = { ...action, categoryCode: used.categoryCode };
      if (input.sessionId) lastFeature.set(input.sessionId, { feature: action.feature, categoryCode: action.categoryCode, at: now() });
      const rows = await load(true);
      if (input.isCurrent && !input.isCurrent()) return { state: 'SUPERSEDED', superseded: true, cards: [] };
      const choices = controlCandidates(action, rows, input.userText);
      summary = { ...summarizeCatalog(rows), categoryCode: action.categoryCode, feature: action.feature, candidateCount: choices.length };
      if (!choices.length) return failure('当前家庭没有满足品类、功能和位置要求的设备，这一次没有下发。', summary);
      // 目录在出卡之前就已经知道哪台在线。离线的设备不进选择卡，也不让用户点了才知道开不了。
      const online = choices.filter((row) => row.onlineStatus);
      if (!online.length) {
        const names = [...new Set(choices.map((row) => row.deviceTagName))].join('、');
        return failure(`${names}现在是离线的，开不了。请检查它是否通电、联网，这一次没有下发。`, summary);
      }
      if (online.length === 1 && singleMode !== 'card') {
        const ready = { ...action, targets: action.targets.map((item) => ({ ...item, deviceName: online[0].deviceName })) };
        return { ...await execute(ready, rows, input), catalog: summary };
      }
      const requestId = 'dc_' + crypto.randomBytes(12).toString('hex');
      pending.set(requestId, {
        requestId, sessionId: input.sessionId, homeId: scenario.iot.homeId,
        action: copy(action), userText: String(input.userText || ''),
        deviceNames: online.map((row) => row.deviceName), createdAt: now(), status: 'WAITING_SELECTION',
      });
      const category = online.every((row) => row.categoryCode === online[0].categoryCode) ? online[0].category : '设备';
      const spoken = `找到 ${online.length} 台符合条件的${category}，请在页面选择一台。`;
      return {
        state: 'WAITING_SELECTION', requestId, catalog: summary, spoken, receipt: spoken,
        cards: [{ event: 'demo.choose', data: {
          requestId, choiceId: requestId, homeId: scenario.iot.homeId,
          count: online.length, categoryCode: action.categoryCode, category,
          choices: copy(online), say: spoken,
        } }],
      };
    } catch (error) {
      if (error.code === 'NOT_CONTROL') return notControl(input.action, error.message, input.userText, summary);
      return failure(error.message, summary);
    }
  }

  function prepare(input) {
    prune();
    const key = input.callId ? `${input.sessionId}:${input.turnGen || 0}:${input.callId}` : '';
    if (key && calls.has(key)) return calls.get(key).promise.then((out) => ({ ...copy(out), replayed: true }));
    const promise = prepareOnce(input);
    if (key) calls.set(key, { at: now(), promise });
    return promise;
  }

  async function choose({ sessionId, requestId, deviceName }) {
    const rec = pending.get(requestId);
    if (!rec || now() - rec.createdAt > ttlMs) return { status: 410, body: { error: '选择请求已过期，请重新发起。' } };
    if (rec.sessionId !== sessionId) return { status: 403, body: { error: '选择请求不属于当前会话。' } };
    if (rec.status !== 'WAITING_SELECTION') return { status: 409, body: { error: '这张选择卡已处理，请不要重复提交。' } };
    if (Number(rec.homeId) !== Number(scenario.iot.homeId)) return { status: 409, body: { error: '家庭已切换，请重新发起。' } };
    if (!rec.deviceNames.includes(deviceName)) return { status: 400, body: { error: '所选设备不在这张卡片的候选列表内。' } };
    rec.status = 'CHECKING';
    try {
      const rows = await load(true);
      const candidates = controlCandidates(rec.action, rows, rec.userText);
      if (!candidates.some((row) => row.deviceName === deviceName)) {
        rec.status = 'REJECTED';
        return failure('设备目录已更新，所选设备不再满足条件，请重新发起。');
      }
      const action = { ...copy(rec.action), targets: rec.action.targets.map((item) => ({ ...item, deviceName })) };
      const out = await execute(action, rows, rec);
      rec.status = out.state;
      return { ...out, requestId };
    } catch (error) {
      rec.status = 'WAITING_SELECTION';
      return { status: 503, body: { error: error.message } };
    }
  }

  return { prepare, choose };
}
