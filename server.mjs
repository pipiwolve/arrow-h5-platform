// 箭牌智家 · BRTC H5 平台版
//
//   浏览器  --进房参数-->  BRTC（语音 / ASR / TTS，由官方 SDK 承接）
//        \--字幕与授权帧-->  本服务：激活、摘动作、安全闸门、IoT、审计
//
// AK/SK 与 lickey 只留在本进程。页面拿不到账号密钥。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { SCENARIO, DEVICES, ROOT, FIXTURE_NAME } from './scenario.mjs';
import { loadEnv } from './src/env.mjs';
import { createStore } from './src/store.mjs';
import { createAudit, redact } from './src/audit.mjs';
import { createJournal } from './src/journal.mjs';
import { createIotClient } from './src/iot-client.mjs';
import { createGate } from './src/policy.mjs';
import { createSessions } from './src/session.mjs';
import { createTurn } from './src/turn.mjs';
import { createDeviceController } from './src/device-controller.mjs';
import { catalogRows, summarizeCatalog } from './src/device-catalog.mjs';
import { actionFromCall, classifyFrame, extractAction, functionResultFrame, visibleAgent } from './src/frames.mjs';
import { topicImage, topicModel, topicView } from './src/topic.mjs';
import { buildHomeDevicesVar, buildRole, visibleReply } from './src/roster.mjs';
import { createGateway } from './mock/iot-gateway.mjs';
import { setVariablesFrame } from './src/aiagent.mjs';
import { untruthfulClaim } from './src/truthful.mjs';
import { cardOutcome, cardsFromTag, parseTag, parseTagText } from './src/tags.mjs';

const ENV = loadEnv(ROOT);
const PORT = Number(ENV.PORT || 8900);
const IOT_MODE = ENV.IOT_MODE || 'mock';
const IOT_PORT = Number(ENV.IOT_PORT || 18901);
const DEVICE_ROUTE = ENV.DEVICE_ROUTE === 'local' ? 'local' : 'cloud';
// on = 本机补槽收窄（默认）；off = 纯云端，只校验；card = 云端填的那台排第一，出卡让人点。
const FILL_MODE = ['off', 'card'].includes(ENV.DEVICE_FILL) ? ENV.DEVICE_FILL : 'on';
// variables = 走百度原生动态变量 config.variables + [SET]:[VARIABLES]；roster = 旧模式（每轮 [T] 末尾硬拼【家庭设备】）
const CONTEXT_MODE = ENV.CONTEXT_MODE === 'roster' ? 'roster' : 'variables';
const PUBLIC_DIR = path.join(ROOT, 'public');
// 可选：上线前在实例级验证新模板 / 新人设，不改控制台里的应用绑定。
//   CFG_FUNCTION_TEMPLATE_ID=1147  CFG_ROLE_PROMPT_FILE=docs/人设/角色.txt
// 两个都不配时，完全使用控制台里的应用配置。
const INSTANCE_OVERRIDES = {
  functionTemplateId: Number(ENV.CFG_FUNCTION_TEMPLATE_ID) || '',
  rolePrompt: ENV.CFG_ROLE_PROMPT_FILE ? fs.readFileSync(path.resolve(ROOT, ENV.CFG_ROLE_PROMPT_FILE), 'utf8') : '',
};

const brtc = {
  appid: ENV.BRTC_APPID || '',
  ak: ENV.BRTC_AK || '',
  sk: ENV.BRTC_SK || '',
  licKey: ENV.BRTC_LICKEY || '',
  devId: ENV.BRTC_DEVID || 'DEVID-ARROW-H5-0001',
  apiHost: ENV.BRTC_API_HOST || 'https://rtc-aiagent.baidubce.com',
  instanceType: ENV.BRTC_INSTANCE_TYPE || 'VoiceChat',
  direct: ENV.BRTC_DIRECT !== '0',
};

const STATE_DIR = ENV.STATE_DIR ? path.resolve(ROOT, ENV.STATE_DIR) : ROOT;
fs.mkdirSync(STATE_DIR, { recursive: true });
const stateStore = createStore({ file: path.join(STATE_DIR, 'state.json') });
const audit = createAudit(createStore({ file: path.join(STATE_DIR, 'audit.jsonl') }));
const journal = createJournal(createStore({ file: path.join(STATE_DIR, 'cards.jsonl') }));
const gate = createGate({ scenario: SCENARIO, devices: DEVICES.devices });

let gateway = null;
if (IOT_MODE === 'mock') {
  const { createGateway } = await import('./mock/iot-gateway.mjs');
  gateway = createGateway({
    commands: SCENARIO.commands,
    fixture: DEVICES,
    log: (kind, msg) => console.log(`[iot:${kind}] ${msg}`),
  });
}

const iot = createIotClient({
  baseUrl: IOT_MODE === 'mock' ? `http://127.0.0.1:${IOT_PORT}` : ENV.IOT_BASE_URL,
  token: IOT_MODE === 'mock' ? (ENV.IOT_TOKEN || 'demo-token') : ENV.IOT_TOKEN,
  appPlatform: SCENARIO.iot.appPlatform,
  deviceSystemPlatform: SCENARIO.iot.deviceSystemPlatform,
});

const LIVE_TTL = 20_000;
let liveCache = { at: 0, rows: null, ok: false, error: null, ms: 0 };

async function liveDevices(force = false) {
  if (!force && liveCache.homeId === SCENARIO.iot.homeId && liveCache.ok && liveCache.rows && Date.now() - liveCache.at < LIVE_TTL) return liveCache;
  const started = Date.now();
  try {
    const list = await iot.deviceList(SCENARIO.iot.homeId);
    const rows = Array.isArray(list.response?.data) ? list.response.data : [];
    const accepted = list.ok && list.response?.success !== false
      && [200, 10000].includes(Number(list.response?.code));
    liveCache = {
      homeId: SCENARIO.iot.homeId, at: Date.now(), rows, ok: !!accepted,
      error: accepted ? null : list.error || list.response?.msg || '设备列表查询未成功',
      ms: list.ms ?? (Date.now() - started),
    };
  } catch (e) {
    liveCache = {
      homeId: SCENARIO.iot.homeId, at: Date.now(), rows: [], ok: false,
      error: String(e.message || e), ms: Date.now() - started,
    };
  }
  return liveCache;
}

function deviceRows(live) {
  if (DEVICE_ROUTE === 'cloud') return catalogRows({ rows: live.rows, devices: DEVICES.devices, commands: SCENARIO.commands });
  const seen = new Set();
  const rows = [];
  const push = (d, onlineStatus) => {
    if (!d?.deviceName || seen.has(d.deviceName)) return;
    seen.add(d.deviceName);
    const fix = DEVICES.devices.find((x) => x.deviceName === d.deviceName) || {};
    rows.push({
      deviceName: d.deviceName,
      categoryCode: d.categoryCode || fix.categoryCode || '',
      deviceTagName: d.deviceTagName || fix.deviceTagName || '',
      onlineStatus: onlineStatus ? 1 : 0,
      room: fix.room || '',
    });
  };
  for (const d of live.rows || []) push(d, d.onlineStatus);
  for (const d of DEVICES.devices) push(d, 0);
  return rows;
}

const sessions = createSessions({ brtc, scenario: SCENARIO, store: stateStore });
const turn = createTurn({
  scenario: SCENARIO, devices: DEVICES.devices, gate, iot, audit, liveDevices,
});
const deviceController = createDeviceController({
  scenario: SCENARIO, devices: DEVICES.devices, gate, turn, liveDevices,
  singleMode: ENV.DEVICE_SINGLE === 'card' ? 'card' : 'auto',
});

// 同一轮里标签可能以两种形式各来一次：单独的 [E]:[TAG_MSG] 帧 + [A] 正文里内嵌的同一段 JSON，
// 两处的 message 可能有空白/标点差异，所以按 会话 + 类型 + cmd 在 6 秒内去重（一轮只会有一张建议/报修卡）。
const TAG_DEDUPE_MS = 6_000;
const recentTags = new Map();
function tagKey(sessionId, tag) {
  return `${sessionId}:${tag.type}:${tag.control?.cmd || ''}`;
}
function pruneRecentTags(now = Date.now()) {
  for (const [key, at] of recentTags) if (now - at > TAG_DEDUPE_MS) recentTags.delete(key);
  if (recentTags.size > 200) recentTags.delete(recentTags.keys().next().value);
}
async function settleTag({ sessionId, raw, userText, answerText, source }) {
  const tag = parseTag(raw);
  if (!tag) return { tag: null, cards: [], duplicate: false };
  pruneRecentTags();
  const key = tagKey(sessionId, tag);
  if (recentTags.has(key)) return { tag, cards: [], duplicate: true };
  const out = cardsFromTag(tag, { scenario: SCENARIO, userText, answerText });
  await audit.append({
    kind: 'tag.message', actor: 'app-user', sessionId, level: 'L', source,
    userText: String(userText || '').slice(0, 120), ...(out.audit || {}),
  });
  if (out.cards.length) {
    recentTags.set(key, Date.now());
    await journal.appendTurn({ sessionId, turnId: 't_' + Date.now(), cards: out.cards });
  }
  return { tag, cards: out.cards, duplicate: false, reason: out.audit?.reason || '' };
}

// 本轮已经由标签卡片承担结果（报修卡 / 控制建议卡）。
// 页面把卡片当作这一轮的用户可见结果，[A] 正文要和它对齐，不能两套逻辑各说各话：
//   - 正文与卡片话术逐字一致：正文留空，只显示卡片（语音仍由房间播一次）；
//   - 正文还在声称「已为您提交」「已为您执行」：换成卡片的标准话术，页面停掉原播报后只播这一句；
//   - 有卡片的一轮不再走「这一步我还没有做」的兜底。
const CARD_TURN_MS = 15_000;
const recentCards = new Map();
const cardWaiters = new Map();
function cardKey(sessionId, turnGen) {
  return `${sessionId || ''}:${Number(turnGen) || 0}`;
}
function wakeCardWaiters(key) {
  const list = cardWaiters.get(key) || [];
  cardWaiters.delete(key);
  for (const wake of list) wake();
}
function noteCard(sessionId, turnGen, cards) {
  const outcome = cardOutcome(cards);
  if (!outcome) return null;
  const key = cardKey(sessionId, turnGen);
  recentCards.set(key, { at: Date.now(), ...outcome });
  if (recentCards.size > 200) recentCards.delete(recentCards.keys().next().value);
  wakeCardWaiters(key);
  return outcome;
}
function cardForTurn(sessionId, turnGen) {
  const key = cardKey(sessionId, turnGen);
  const rec = recentCards.get(key);
  if (!rec) return null;
  if (Date.now() - rec.at > CARD_TURN_MS) {
    recentCards.delete(key);
    return null;
  }
  return rec;
}
/** 等函数调用或标签卡片跟上来（有的模型会先说一句再调用）；任一到达立即返回，不白等 1.5 秒。 */
function waitForHandled(sessionId, turnGen, ms) {
  if (sessions.hadFunction(sessionId, turnGen) || cardForTurn(sessionId, turnGen)) return Promise.resolve(true);
  const key = cardKey(sessionId, turnGen);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const list = (cardWaiters.get(key) || []).filter((fn) => fn !== finish);
      if (list.length) cardWaiters.set(key, list); else cardWaiters.delete(key);
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      const list = (cardWaiters.get(key) || []).filter((fn) => fn !== finish);
      if (list.length) cardWaiters.set(key, list); else cardWaiters.delete(key);
      resolve(false);
    }, ms);
    cardWaiters.set(key, [...(cardWaiters.get(key) || []), finish]);
  });
}
/** 只差空白/标点时算同一句：用来判断正文是不是在复述卡片话术。 */
function sameSpoken(a, b) {
  const norm = (value) => String(value || '').replace(/[\s，。！？、；：,.!?;:~～“”"'‘’]+/g, '');
  const left = norm(a);
  return Boolean(left) && left === norm(b);
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function credentialsReady() {
  return Boolean(brtc.appid && brtc.ak && brtc.sk && brtc.licKey);
}

const STARTER_BY_CMD = {
  switch_watering: (name) => `${name}冲一下水`,
  switch_night_light: (name) => `打开${name}夜灯`,
  switch_warm_air: (name) => `打开${name}暖风`,
  switch_auto_closing: (name) => `打开${name}自动翻盖`,
  switch_auto_oiling_porcelain: (name) => `${name}自动润瓷有什么用`,
};

// 首页推荐词只推荐现在办得成的事：按在线设备的适配能力生成，离线设备和会被误触发的句子不上首页。
// IoT 慢或不可用时不能拖慢页面加载：最多等 1.5 秒，拿不到就用写死的推荐词。
async function starters() {
  const live = await Promise.race([liveDevices(), new Promise((resolve) => setTimeout(() => resolve(null), 1500))]);
  const rows = live?.ok ? deviceRows(live).filter((row) => row.onlineStatus) : [];
  const byDevice = new Map();
  for (const row of rows) {
    const short = row.deviceTagName && row.deviceTagName.length <= 4 ? row.deviceTagName : row.category;
    const list = (row.capability || []).map((cmd) => STARTER_BY_CMD[cmd]?.(short) || '').filter(Boolean);
    if (list.length) byDevice.set(row.deviceName, [...new Set(list)]);
  }
  const picked = [];
  for (let i = 0; i < 4 && picked.length < 5; i++) {
    for (const list of byDevice.values()) if (list[i] && picked.length < 5) picked.push(list[i]);
  }
  if (!picked.length) return SCENARIO.starters.map((item) => (typeof item === 'string' ? item : item.text)).filter(Boolean);
  return [...picked, '我家里有哪些设备', '马桶不出水了，要报修'].slice(0, 6);
}

const routes = {
  async 'GET /api/config'() {
    return {
      brand: SCENARIO.brand,
      starters: await starters(),
      ready: credentialsReady(),
      missing: ['BRTC_APPID', 'BRTC_AK', 'BRTC_SK', 'BRTC_LICKEY'].filter((k) => !ENV[k]),
      iotMode: IOT_MODE,
      iotHost: IOT_MODE === 'mock' ? `127.0.0.1:${IOT_PORT}` : (ENV.IOT_BASE_URL || ''),
      sayhi: SCENARIO.agent.sayhi || '',
      fixture: FIXTURE_NAME,
      homeId: SCENARIO.iot.homeId,
      voice: true,
      deviceRoute: DEVICE_ROUTE,
      contextMode: CONTEXT_MODE,
      singleDeviceMode: ENV.DEVICE_SINGLE === 'card' ? 'card' : 'auto',
      deviceFill: FILL_MODE,
      deviceCard: FILL_MODE === 'card',
      topic: Boolean(ENV.TOPIC_API_KEY && ENV.TOPIC_ADAPTER_URL),
      rag: {
        enabled: Array.isArray(SCENARIO.rag?.kbIds) && SCENARIO.rag.kbIds.length > 0,
        id: SCENARIO.rag?.id || 'productKb',
        kbCount: (SCENARIO.rag?.kbIds || []).length,
        topK: SCENARIO.rag?.topK || 3,
      },
      tags: true,
    };
  },

  async 'GET /api/roster'() {
    const live = await liveDevices(true);
    const homeDevices = buildHomeDevicesVar({ scenario: SCENARIO, devices: DEVICES.devices, live });
    return {
      mode: CONTEXT_MODE,
      text: buildRole({ scenario: SCENARIO, devices: DEVICES.devices, live }),
      variables: { home_devices: homeDevices },
      setFrame: setVariablesFrame({ home_devices: homeDevices }),
    };
  },

  async 'POST /api/session'(req) {
    if (!credentialsReady()) {
      return { status: 400, body: { error: 'BRTC 四件套未配齐，见 .env.example' } };
    }
    const { title } = await readBody(req);
    let variables;
    if (CONTEXT_MODE === 'variables') {
      const live = await liveDevices(true);
      variables = {
        home_devices: buildHomeDevicesVar({ scenario: SCENARIO, devices: DEVICES.devices, live }),
      };
    }
    const opened = await sessions.open({ title, variables, overrides: INSTANCE_OVERRIDES });
    return {
      ...opened,
      contextMode: CONTEXT_MODE,
      ...(variables ? { variables, setVariablesFrame: setVariablesFrame(variables) } : {}),
    };
  },

  async 'GET /api/session'(req, _res, url) {
    const id = url.searchParams.get('id');
    if (id) {
      const rec = sessions.get(id);
      return rec
        ? { id: rec.id, title: rec.title, lic: rec.lic, instanceId: rec.instanceId }
        : { status: 404, body: { error: '会话不存在' } };
    }
    return { sessions: await sessions.list() };
  },

  async 'POST /api/session/lic'(req) {
    const { sessionId, frame } = await readBody(req);
    const kind = classifyFrame(frame).kind;
    if (kind !== 'lic-must') return { status: 400, body: { error: '只接受 [E]:[LIC]:[MUST] 帧' } };
    const out = sessions.activate(sessionId);
    if (!out.ok) return { status: 404, body: out };
    return out;
  },

  async 'POST /api/session/lic-result'(req) {
    const { sessionId, frame } = await readBody(req);
    const kind = classifyFrame(frame).kind;
    if (kind === 'lic-pass') {
      const session = await sessions.markLic(sessionId, 'pass');
      return session
        ? { session, passed: true }
        : { status: 404, body: { error: '会话不存在或已结束', passed: false } };
    }
    if (kind === 'lic-fail') return { session: await sessions.markLic(sessionId, 'fail'), passed: false, error: frame };
    return { status: 400, body: { error: '不是授权结果帧' } };
  },

  async 'POST /api/session/stop'(req) {
    const { sessionId } = await readBody(req);
    const out = await sessions.close(sessionId);
    return out.ok ? out : { status: 404, body: out };
  },

  async 'POST /api/frame'(req) {
    const { sessionId, frame, finalText, userText, turnGen: bodyTurn } = await readBody(req);
    const parsed = classifyFrame(frame);
    if (parsed.kind === 'function') {
      if (!parsed.call) return { parsed: { kind: 'function', ignored: true }, cards: [] };
      const action = actionFromCall(parsed.call);
      if (!action) {
        // 回执里的话会被云端直接播给用户，所以只能写给用户看的话，不能写函数名。
        const reply = functionResultFrame({
          sessionId: parsed.call.sessionId,
          result: 'error',
          message: '这个功能我这边还做不了。',
        });
        return { parsed: { kind: 'function', name: parsed.call.name }, reply, cards: [] };
      }
      const latestText = String(sessions.get(sessionId)?.lastUserText || '').trim();
      if (parsed.call.userText && latestText && parsed.call.userText !== latestText) {
        return { superseded: true, state: 'SUPERSEDED', cards: [] };
      }
      const spoken = String(parsed.call.userText || userText || latestText).trim();
      const turnGen = Number.isFinite(Number(bodyTurn)) ? Number(bodyTurn) : sessions.currentTurn(sessionId);
      const isCurrent = () => !turnGen || sessions.currentTurn(sessionId) === turnGen;
      sessions.noteFunction(sessionId, turnGen);
      wakeCardWaiters(cardKey(sessionId, turnGen));
      if (!isCurrent()) return { superseded: true, cards: [] };
      const finished = DEVICE_ROUTE === 'cloud' && action.action === 'device.control'
        ? await deviceController.prepare({
          sessionId, action, userText: spoken, turnGen, isCurrent,
          callId: crypto.createHash('sha256').update(String(frame)).digest('hex'),
        })
        : await turn.finish({ sessionId, action, userText: spoken, fill: FILL_MODE });
      if (turnGen && sessions.currentTurn(sessionId) !== turnGen) {
        return { parsed: { kind: 'function', name: parsed.call.name }, superseded: true, cards: [] };
      }
      if (finished.cards?.length) {
        await journal.appendTurn({ sessionId, turnId: 't_' + Date.now(), cards: finished.cards });
      }
      const decision = finished.verdict?.decision;
      const executed = [...(finished.cards || [])].reverse().find((c) => c.event === 'demo.result');
      const accepted = executed
        ? executed.data?.result === 'SUCCEEDED'
        : finished.state === 'WAITING_SELECTION' || decision === 'confirm' || action.action === 'repair.open';
      const reply = functionResultFrame({
        sessionId: parsed.call.sessionId,
        result: accepted ? 'ok' : 'error',
        message: finished.receipt || finished.spoken || (finished.verdict?.reasons || []).join('；'),
        speak: decision === 'confirm'
          ? '这一步需要你在页面上确认后才会发给平台。'
          : (finished.receipt || finished.spoken || (accepted ? '' : (finished.verdict?.reasons || []).join('；'))),
      });
      return redact({
        parsed: { kind: 'function', name: parsed.call.name },
        action, reply, cards: finished.cards, state: finished.state,
        requestId: finished.requestId, catalog: finished.catalog, spoken: finished.spoken,
        replayed: !!finished.replayed,
      });
    }
    // 流式中间态只回分类，不进闸门。一轮结束时页面把最终 [A] 再交一次。
    if (parsed.partial || parsed.kind !== 'agent') {
      return { parsed: { kind: parsed.kind, text: parsed.text || '', partial: !!parsed.partial } };
    }
    // 标签 JSON（{"XCUSTOM":...}）从回答正文里摘掉：正文只留给人看的文本，标签走标签卡片。
    const { tag: inlineTag, clean: noTag } = parseTagText(String(finalText || parsed.text || ''));
    const text = noTag;
    const { action, clean } = extractAction(text);
    const asked = String(userText || '').trim();
    if (asked) sessions.noteUserText(sessionId, asked);
    const turnGen = Number.isFinite(Number(bodyTurn)) ? Number(bodyTurn) : sessions.currentTurn(sessionId);
    // 正文内嵌的标签先兜底出卡并记到本轮：后面正文的归类要认得它，卡片不能因为正文声称已完成就被丢掉。
    let cards = [];
    if (inlineTag) {
      const settled = await settleTag({ sessionId, raw: inlineTag, userText: asked, answerText: text, source: 'answer' });
      if (settled.cards.length) {
        cards = [...settled.cards];
        noteCard(sessionId, turnGen, settled.cards);
      }
    }
    // 助手没调用函数却声称正在操作：这一轮没见过函数调用或卡片，回复里却在说「正在帮你打开」。
    // 等 1.5 秒看有没有函数调用或标签卡片跟上来（有的模型会先说一句再调用）；任一到达就立即继续。
    const claim = untruthfulClaim(clean);
    if (claim && !sessions.hadFunction(sessionId, turnGen) && !cardForTurn(sessionId, turnGen)) {
      await waitForHandled(sessionId, turnGen, 1500);
    }
    const card = cardForTurn(sessionId, turnGen);
    if (claim && !sessions.hadFunction(sessionId, turnGen) && !card) {
      await audit.append({ kind: 'untruthful.claim', actor: 'app-user', sessionId, level: 'L', decision: 'DENY', result: 'REJECTED', text: clean.slice(0, 120) });
      return redact({ parsed: { kind: 'agent', text: '', partial: false }, untruthful: true, say: claim, cards: [] });
    }
    // 本轮已经出过卡片（报修 / 建议），模型正文还在声称已完成：以卡片的标准话术为准，
    // 页面会停掉原播报后只播这一句，卡片和正文不再各说各话。
    if (claim && card) {
      const say = card.say || claim;
      await audit.append({ kind: 'card.corrected', actor: 'app-user', sessionId, level: 'L', decision: 'ALLOW', result: 'CORRECTED', text: clean.slice(0, 120), say });
      return redact({ parsed: { kind: 'agent', text: say, partial: false }, corrected: true, say, cards });
    }
    // 云端设备控制只接受 Function Call；问答中的示例 JSON 不触发 IoT。
    const allowedAction = DEVICE_ROUTE === 'cloud' && action?.action === 'device.control' ? null : action;
    const finished = await turn.finish({ sessionId, action: allowedAction, userText: asked, fill: FILL_MODE });
    if (turnGen && sessions.currentTurn(sessionId) !== turnGen) {
      return { parsed: { kind: 'agent', text: '', partial: false }, superseded: true, cards: [] };
    }
    if (finished.cards?.length) {
      await journal.appendTurn({ sessionId, turnId: 't_' + Date.now(), cards: finished.cards });
      cards = [...finished.cards, ...cards];
    }
    const spoken = String(finished.spoken || '').trim();
    // 卡片已经逐字显示了同一句（例如建议卡的问题）：只留卡片，不再画重复的文字气泡。
    if (card && sameSpoken(clean, card.say)) {
      return redact({ parsed: { kind: 'agent', text: '', partial: false }, action, cards, image: null });
    }
    const shown = visibleAgent(visibleReply(clean, userText));
    const image = topicImage(shown) ? await latestTopicImage(asked) : null;
    return redact({
      parsed: { kind: 'agent', text: shown || spoken, partial: false },
      action, cards, image,
    });
  },

  // 标签消息兜底与卡片生成：页面收到 [E]:[TAG_MSG] 帧后原样交过来；是否弹卡由 src/tags.mjs 决定。
  async 'POST /api/tag'(req) {
    const { sessionId, frame, tag, userText, answerText } = await readBody(req);
    const raw = tag ?? frame;
    const rec = sessions.get(sessionId);
    const asked = String(userText || rec?.lastUserText || '').trim();
    const answer = String(answerText || '').trim();
    const settled = await settleTag({ sessionId, raw, userText: asked, answerText: answer, source: 'tag' });
    if (settled.cards.length) noteCard(sessionId, sessions.currentTurn(sessionId), settled.cards);
    return redact({
      ok: true,
      accepted: settled.cards.length > 0,
      duplicate: settled.duplicate,
      reason: settled.reason || '',
      cards: settled.cards,
    });
  },

  async 'POST /api/topic'(req) {
    const { text } = await readBody(req);
    const model = topicModel(text);
    if (!model) return { status: 400, body: { error: '不是数据统计话题' } };
    if (!ENV.TOPIC_API_KEY || !ENV.TOPIC_ADAPTER_URL) {
      return { status: 400, body: { error: '数据统计适配层未配置' } };
    }
    const res = await fetch(ENV.TOPIC_ADAPTER_URL, {
      signal: AbortSignal.timeout(160_000),
      method: 'POST',
      headers: {
        Authorization: `Bearer ${ENV.TOPIC_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: String(text || '') }],
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { status: res.status, body: { error: body.error?.message || `适配层 HTTP ${res.status}` } };
    }
    const answer = body.choices?.[0]?.message?.content || '';
    const view = topicView(answer);
    return { model, text: view.say, html: view.html };
  },

  async 'POST /api/turn'(req) {
    const { sessionId, userText } = await readBody(req);
    if (!sessions.get(sessionId)) return { status: 404, body: { error: '会话不存在或已结束' } };
    if (userText) sessions.noteUserText(sessionId, userText);
    return { turnGen: sessions.beginTurn(sessionId) };
  },

  async 'POST /api/intent'(req) {
    if (DEVICE_ROUTE === 'cloud') return { status: 409, body: { error: '设备控制由云端 Function Call 识别，请通过 Agent 发送原句。' } };
    const { sessionId, text, turnGen: bodyTurn } = await readBody(req);
    const userText = String(text || '').trim();
    if (!userText) return { status: 400, body: { error: '没有要处理的话' } };
    const turnGen = Number.isFinite(Number(bodyTurn)) ? Number(bodyTurn) : sessions.currentTurn(sessionId);
    const action = {
      action: 'device.control',
      targets: [{ deviceName: '', cmd: '', param: '', value: '' }],
    };
    const finished = await turn.finish({ sessionId, action, userText, fill: FILL_MODE });
    const superseded = !!(turnGen && sessions.currentTurn(sessionId) !== turnGen);
    if (finished.cards?.length) {
      await journal.appendTurn({ sessionId, turnId: 't_' + Date.now(), cards: finished.cards });
    }
    const card = finished.cards?.[0];
    const say = card?.event === 'demo.choose'
      ? '有多台设备符合，选一台再下发。'
      : card?.event === 'demo.gate' && card.data?.decision === 'confirm'
        ? '这一步需要你在页面上确认后才会发给平台。'
        : (finished.spoken || finished.receipt || '');
    return redact({ superseded, cards: finished.cards || [], say });
  },

  async 'POST /api/choose'(req) {
    const { sessionId, action, deviceName, userText, choiceId, requestId } = await readBody(req);
    if (!deviceName) return { status: 400, body: { error: '还没有选择设备' } };
    if (DEVICE_ROUTE === 'cloud' || String(requestId || choiceId || '').startsWith('dc_')) {
      const out = await deviceController.choose({ sessionId, requestId: requestId || choiceId, deviceName });
      if (out.status) return out;
      if (out.cards?.length) await journal.appendResolve({ sessionId, pendingId: requestId || choiceId, decision: 'select', out });
      return redact(out);
    }
    const id = String(choiceId || '');
    if (id) {
      if (chosenOnce.has(id)) return { status: 409, body: { error: '这张选择卡已经下发过' } };
      chosenOnce.add(id);
    }
    const name = String(deviceName);
    const filled = {
      ...action,
      targets: (action?.targets || []).map((item) => ({ ...item, deviceName: item.deviceName || name })),
      actionList: (action?.actionList || []).map((item) => ({ ...item, deviceName: item.deviceName || name })),
    };
    // 用户已经点过设备，直接过闸，不再走补槽和收窄，否则会二次出卡。
    return redact(await turn.finish({ sessionId, action: filled, userText: userText || name, fill: 'off' }));
  },

  async 'POST /api/confirm'(req) {
    const { sessionId, pendingId, decision } = await readBody(req);
    const out = await turn.confirm({ sessionId, pendingId, decision });
    if (!out.ok) return { status: 400, body: out };
    await journal.appendResolve({ sessionId, pendingId, decision, out });
    return redact(out);
  },

  async 'GET /api/devices'(_req, _res, url) {
    const live = await liveDevices(url.searchParams.get('fresh') === '1');
    return {
      homeId: SCENARIO.iot.homeId,
      ok: live.ok,
      error: live.error,
      ms: live.ms,
      devices: deviceRows(live),
      ...summarizeCatalog(deviceRows(live)),
    };
  },

  async 'GET /api/audit'() {
    return { items: await audit.tail(80) };
  },

  async 'GET /api/cards'(req, _res, url) {
    const id = url.searchParams.get('sessionId');
    return { items: id ? await journal.bySession(id) : [] };
  },
};

async function proxyTopicImage(res, id) {
  if (!ENV.TOPIC_ADAPTER_URL) return sendJson(res, 404, { error: '图片不存在' });
  const root = ENV.TOPIC_ADAPTER_URL.replace(/\/v1\/chat\/completions\/?$/, '');
  const upstream = await fetch(`${root}/v1/images/${encodeURIComponent(id)}`).catch(() => null);
  if (!upstream?.ok) return sendJson(res, 404, { error: '图片不存在' });
  const bytes = Buffer.from(await upstream.arrayBuffer());
  res.writeHead(200, {
    'Content-Type': upstream.headers.get('content-type') || 'image/png',
    'Cache-Control': 'private, max-age=300',
  });
  res.end(bytes);
}

async function latestTopicImage(ask) {
  if (!ENV.TOPIC_API_KEY || !ENV.TOPIC_ADAPTER_URL || !ask) return null;
  const root = ENV.TOPIC_ADAPTER_URL.replace(/\/v1\/chat\/completions\/?$/, '');
  const found = await fetch(`${root}/v1/images/latest?ask=${encodeURIComponent(ask)}`, {
    headers: { Authorization: `Bearer ${ENV.TOPIC_API_KEY}` },
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!found?.ok) return null;
  const body = await found.json().catch(() => ({}));
  if (!body.id) return null;
  return { url: `/api/topic/image/${encodeURIComponent(body.id)}`, name: body.name || '' };
}

function matchRoute(method, pathname) {
  return routes[`${method} ${pathname}`] || null;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, ''));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    sendJson(res, 404, { error: 'not found' });
    return;
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=604800',
  });
  fs.createReadStream(file).pipe(res);
}

const chosenOnce = new Set();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const imageId = url.pathname.match(/^\/api\/topic\/image\/([^/]+)$/)?.[1];
  if (req.method === 'GET' && imageId) return proxyTopicImage(res, decodeURIComponent(imageId));
  const handler = matchRoute(req.method, url.pathname);
  if (!handler) return serveStatic(req, res, url.pathname);
  try {
    const out = await handler(req, res, url);
    if (out && Object.prototype.hasOwnProperty.call(out, 'status')) return sendJson(res, out.status, out.body);
    sendJson(res, 200, out ?? {});
  } catch (e) {
    console.error('[http]', req.method, url.pathname, e.message);
    sendJson(res, 500, { error: String(e.message || e) });
  }
});

function listen() {
  server.listen(PORT, () => {
    const ready = credentialsReady() ? '四件套已配置' : '四件套未配齐，页面可开，通话会提示缺项';
    console.log(`[arrow-h5] http://127.0.0.1:${PORT}  IoT=${IOT_MODE} fixture=${FIXTURE_NAME}  ${ready}`);
  });
}

if (gateway) {
  gateway.listen(IOT_PORT, '127.0.0.1', () => {
    console.log(`[iot] mock http://127.0.0.1:${IOT_PORT}`);
    listen();
  });
} else {
  listen();
}
