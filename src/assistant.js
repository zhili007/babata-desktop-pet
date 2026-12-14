// assistant.js — 巴巴塔工作助手：只读数据接入 + 定时调度（主进程）
// 只读工作台 API（地址可配置，见 workbench.js）与 Open-Meteo；绝不写业务源文件。
// 本地待办管理（完成/恢复/新增）只写本项目 runtime/todos.json，见 todos.js。
"use strict";
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const DEFAULTS = JSON.parse(fs.readFileSync(path.join(__dirname, "assistant-config.json"), "utf8"));
// 本地私有覆盖（已 gitignore）：复制 config/assistant.example.json 为 config/assistant.json 后按需修改。
// 打包态可用环境变量 BABATA_CONFIG 指向任意外部 JSON。
function loadCfg() {
  const candidates = [
    process.env.BABATA_CONFIG,
    path.join(__dirname, "..", "config", "assistant.json")
  ].filter(Boolean);
  for (const p of candidates) {
    try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(p, "utf8")) }; } catch { /* 试下一个 */ }
  }
  return { ...DEFAULTS };
}
const CFG = loadCfg();
const WMO = {
  0: "晴", 1: "大部晴朗", 2: "局部多云", 3: "阴",
  45: "雾", 48: "雾凇", 51: "小毛毛雨", 53: "毛毛雨", 55: "浓毛毛雨",
  56: "冻毛毛雨", 57: "浓冻毛毛雨", 61: "小雨", 63: "中雨", 65: "大雨",
  66: "冻雨", 67: "强冻雨", 71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒",
  80: "小阵雨", 81: "阵雨", 82: "强阵雨", 85: "阵雪", 86: "强阵雪",
  95: "雷雨", 96: "雷雨伴小冰雹", 99: "雷雨伴大冰雹"
};
const SOLAR_FEST = {
  "01-01": "元旦", "02-14": "情人节", "03-08": "妇女节", "03-12": "植树节",
  "04-01": "愚人节", "05-01": "劳动节", "05-04": "青年节", "06-01": "儿童节",
  "07-01": "建党节", "08-01": "建军节", "09-10": "教师节", "10-01": "国庆节",
  "10-31": "万圣夜", "11-11": "双十一", "12-24": "平安夜", "12-25": "圣诞节"
};

let emit = () => {};
let stateDir = null;
let state = {};
let todos = [];
let doneItems = [];
let storeStats = { localAdded: 0, localDone: 0, remoteDone: 0, hidden: 0 };
let remoteItems = [];
let workbenchOk = false;
let workbenchError = "";
let todoUpdated = "";
let rotateIdx = 0;
let lastFocusAt = Date.now();

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function hm(d = new Date()) {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
function stateFile() { return path.join(stateDir, "assistant-state.json"); }
function loadState() { try { return JSON.parse(fs.readFileSync(stateFile(), "utf8")); } catch { return {}; } }
function saveState() {
  try { fs.mkdirSync(stateDir, { recursive: true }); fs.writeFileSync(stateFile(), JSON.stringify(state, null, 2), "utf8"); } catch { /* 运行时目录不可写不阻塞桌宠 */ }
}
function marked(key) { return state[key] === today(); }
function mark(key) { state[key] = today(); saveState(); }

function inQuiet(h) {
  return (CFG.quietHours || []).some(([a, b]) => (a <= b ? (h >= a && h < b) : (h >= a || h < b)));
}
function isQuiet() { return !!state.quietManual || inQuiet(hm()); }

// ---------- 增量：幽默吐槽库与视觉反馈事件（数据文案保持原样） ----------
const characters = require("./characters");
const wtDone = require("./wt-done");   // 只读工作台前端 localStorage 完成态，与「微信待办」同口径
const workbench = require("./workbench"); // 可配置工作台连接（只读 GET）
const todoStore = require("./todos");     // 本地待办叠加层（唯一写入点：runtime/todos.json）
const quipCache = {};
function funCfg() {
  try { return JSON.parse(fs.readFileSync(path.join(stateDir, "fun-config.json"), "utf8")); } catch { return {}; }
}
function quip(cat) {
  try {
    const c = characters.get(stateDir);
    const id = c ? c.id : "babata";
    const key = `${id}/${cat}`;
    if (!(key in quipCache)) {
      const p = path.join(__dirname, "..", "assets", "quips", id, `${cat}.txt`);
      quipCache[key] = fs.readFileSync(p, "utf8").split("\n").map(s => s.trim()).filter(Boolean);
    }
    const arr = quipCache[key];
    return arr.length ? arr[(Math.random() * arr.length) | 0] : "";
  } catch { return ""; }
}
// 提醒之后单独发一条短吐槽，不拼进原文本：避免长文案变长挡住形象头部
function quipPush(cat, delay) {
  if (isQuiet() || funCfg().quipOnReminder === false) return;
  const text = quip(cat);
  if (!text) return;
  setTimeout(() => emit({ type: "bubble", text, ms: 3200 }), delay || 1200);
}
function fx(name) { emit({ type: "fx", name }); }

function getJson(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("https") ? https : http;
    const req = lib.get(url, {
      timeout: CFG.requestTimeoutMs,
      headers: { "User-Agent": "babata-pet/1.0", "Accept": "application/json" }
    }, (res) => {
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        res.resume(); return reject(new Error("HTTP " + res.statusCode));
      }
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { raw += c; });
      res.on("end", () => { try { resolve(JSON.parse(raw)); } catch { reject(new Error("bad JSON")); } });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}

// ---------- 待办 ----------
function groupTodos(items) {
  const t = today();
  const overdue = [], dueToday = [], future = [], noDue = [];
  for (const it of items || []) {
    const due = it.due || "";
    if (!due) noDue.push(it);
    else if (due < t) overdue.push(it);
    else if (due === t) dueToday.push(it);
    else future.push(it);
  }
  future.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  return { overdue, dueToday, future, noDue };
}
function priorityItems() {
  const g = groupTodos(todos);
  const mine = todos.filter((it) => it.assigned_to === "me" || it.cat === "需我处理");
  const rest = [...g.overdue, ...g.dueToday, ...g.future, ...g.noDue].filter((it) => !mine.includes(it));
  return [...mine, ...rest];
}
function panelPayload(error) {
  const g = groupTodos(todos);
  const c = workbench.config();
  return {
    todos,
    doneItems,
    updated: todoUpdated,
    groups: g,
    doneCount: storeStats.remoteDone + storeStats.localDone,
    stats: storeStats,
    workbench: { apiBase: c.apiBase, enabled: c.enabled, connected: workbenchOk },
    error: error || ""
  };
}

async function refreshTodos() {
  try {
    const d = await workbench.fetchTodos();
    // /api/todos 是全量（服务端不维护完成态）；工作台用 localStorage 的
    // wb_office3_wt_done 过滤出「微信待办」，这里复用同一份完成态再过滤，
    // 保证桌宠待办栏与工作台微信待办逐条一致，已处理的过时待办不再出现。
    const doneMap = wtDone.readDoneMap(stateDir);
    remoteItems = d.items || [];
    const merged = todoStore.list(remoteItems, doneMap);
    todos = merged.items;
    doneItems = merged.doneItems;
    storeStats = merged.stats;
    todoUpdated = d.updated || "";
    workbenchOk = d.connected !== false;
    workbenchError = d.error || "";
    state.lastSync = new Date().toISOString();
    state.lastTodoCount = todos.length;
    state.lastDoneCount = storeStats.remoteDone + storeStats.localDone;
    saveState();
    emit({ type: "badge", count: groupTodos(todos).overdue.length });
    emit({ type: "panel-data", ...panelPayload(workbenchError) });
  } catch (e) {
    // 工作台没开不弹气泡骚扰，只在面板里标记；仍保留上次成功结果与本地待办
    workbenchOk = false;
    workbenchError = "工作台未连接（" + workbench.config().apiBase + "）";
    const doneMap = wtDone.readDoneMap(stateDir);
    const merged = todoStore.list(remoteItems, doneMap);
    todos = merged.items;
    doneItems = merged.doneItems;
    storeStats = merged.stats;
    emit({ type: "panel-data", ...panelPayload(workbenchError) });
    void e;
  }
}
function broadcastPanel() {
  emit({ type: "panel-data", ...panelPayload(workbenchError) });
  emit({ type: "badge", count: groupTodos(todos).overdue.length });
}
function rotateTodo() {
  if (isQuiet()) return;
  const list = priorityItems();
  if (!list.length) {
    emit({ type: "bubble", text: "今日待办是空的。难得，我允许你发三秒呆。", ms: 4000 });
    return;
  }
  const it = list[rotateIdx % list.length];
  const idx = (rotateIdx % list.length) + 1;
  rotateIdx++;
  const due = it.due ? (it.due < today() ? ` · 已逾期 ${it.due}` : ` · 截止 ${it.due}`) : "";
  emit({
    type: "bubble", ms: Math.max(4000, CFG.todoRotateMs - 1200),
    text: `待办 ${idx}/${list.length}｜${it.title}${it.cat ? ` [${it.cat}]` : ""}${due}`
  });
}

// ---------- 11:45 铝价提取完成 → 最新含票价提醒 ----------
async function checkAlu() {
  if (marked("alu")) return;
  try {
    const d = await workbench.fetchAlu();
    const last = d.last || {};
    if (!last.date || last.date !== today()) return; // 今日抓取未完成
    mark("alu");
    const ch = Number(last.change || 0);
    const dir = ch > 0 ? "涨" : ch < 0 ? "跌" : "持平";
    emit({ type: "state", state: "greet" });
    emit({
      type: "bubble", card: true, ms: 9000,
      text: `铝价提取完成｜南海灵通（含票）${last.price} 元/吨，较上一交易日${dir}${ch ? " " + Math.abs(ch) + " 元/吨" : ""} · ${last.date} · 来源：${d.source || "大沥铝材网"}`
    });
    fx("alu");
    quipPush("alu", 1600);
    if (Math.abs(ch) >= CFG.aluAlertThreshold) {
      setTimeout(() => {
        emit({ type: "state", state: "interact" });
        emit({
          type: "bubble", card: true, ms: 9000,
          text: `铝价异动｜单日${dir} ${Math.abs(ch)} 元/吨，超过 ${CFG.aluAlertThreshold} 元阈值，报价口径记得跟着更新。`
        });
        quipPush("alu", 1200);
      }, 9500);
    }
  } catch { /* 抓取未落盘或接口失败，下一 tick 再试 */ }
}

// ---------- 天气 / 节日 ----------
async function getWeather() {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${CFG.latitude}&longitude=${CFG.longitude}`
    + `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m`
    + `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max`
    + `&timezone=${encodeURIComponent(CFG.timezone)}&forecast_days=1`;
  const d = await getJson(u);
  const c = d.current || {}, dy = d.daily || {};
  const first = (a) => (Array.isArray(a) ? a[0] : undefined);
  return {
    temp: c.temperature_2m, feels: c.apparent_temperature,
    desc: WMO[c.weather_code] || "天气未知", wind: c.wind_speed_10m,
    max: first(dy.temperature_2m_max), min: first(dy.temperature_2m_min),
    pop: first(dy.precipitation_probability_max)
  };
}
function festivalText() {
  const parts = [];
  const md = today().slice(5);
  if (SOLAR_FEST[md]) parts.push(SOLAR_FEST[md]);
  let lunar = "";
  try {
    const LJ = require("lunar-javascript");
    const lu = LJ.Lunar.fromDate(new Date());
    const so = LJ.Solar.fromDate(new Date());
    (lu.getFestivals() || []).forEach((f) => { if (!parts.includes(f)) parts.push(f); });
    (so.getFestivals() || []).forEach((f) => { if (!parts.includes(f)) parts.push(f); });
    const jq = lu.getJieQi();
    if (jq) parts.push("节气·" + jq);
    lunar = `农历${lu.getMonthInChinese()}月${lu.getDayInChinese()}`;
  } catch { /* 离线农历包不可用 → 仅公历节日，不阻断播报 */ }
  return { text: parts.join("、"), lunar };
}
async function dailyReport() {
  mark("daily");
  let w = null;
  try { w = await getWeather(); } catch { /* 天气失败降级 */ }
  const f = festivalText();
  const g = groupTodos(todos);
  let text = `早上好，${CFG.city}。`;
  if (w) text += `${w.desc} ${w.temp}℃（体感 ${w.feels}℃），今日 ${w.min}~${w.max}℃，降水概率 ${w.pop ?? 0}%。`;
  else text += "天气数据暂不可用，离线照常干活。";
  if (f.lunar) text += ` ${f.lunar}。`;
  if (f.text) text += ` 今日提醒：${f.text}。`;
  text += ` 待办 ${todos.length} 条，逾期 ${g.overdue.length} 条${g.overdue.length ? "，先清逾期" : "，节奏不错"}。`;
  emit({ type: "state", state: "greet" });
  emit({ type: "bubble", card: true, ms: 14000, text });
  fx("weather");
  quipPush("idle", 2600);
}
function firstLine(s, n = 88) {
  const t = String(s || "").replace(/[\r\n]+/g, " ").replace(/【[^】]*】/g, "").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
}
async function summary() {
  mark("summary");
  try {
    const [m, ind] = await Promise.all([
      workbench.fetchReport("morning").catch(() => null),
      workbench.fetchReport("industry").catch(() => null)
    ]);
    const a = m ? firstLine(m.content) : "晨报暂未更新";
    const b = ind ? firstLine(ind.content) : "行业报暂未更新";
    emit({ type: "bubble", card: true, ms: 10000, text: `今日简报｜晨报：${a}｜行业报：${b}` });
    quipPush("idle", 1600);
  } catch { /* 简报失败不影响其它调度 */ }
}

// ---------- 专注 / 久坐 ----------
function focusCheck() {
  if (isQuiet()) { lastFocusAt = Date.now(); return; }
  if (Date.now() - lastFocusAt >= CFG.focusIntervalMin * 60000) {
    lastFocusAt = Date.now();
    emit({ type: "bubble", ms: 5000, text: "坐太久了吧？起来走两步，待办又不会跑——但我可能会飘走。" });
    emit({ type: "state", state: "walk" });
    fx("walkTrail");
    quipPush("break", 1400);
  }
}

function scheduler() {
  const h = hm();
  if (h >= CFG.dailyReportTime && h <= "12:00" && !marked("daily")) dailyReport();
  if (h >= CFG.summaryTime && h <= "12:00" && !marked("summary")) summary();
  if (h >= CFG.aluWindowStart && h <= CFG.aluWindowEnd) checkAlu();
  focusCheck();
}

function workbenchPublic() {
  const c = workbench.config();
  return {
    apiBase: c.apiBase,
    enabled: c.enabled,
    timeoutMs: c.timeoutMs,
    endpoints: c.endpoints,
    hasAuth: Object.keys(c.headers || {}).length > 0,
    connected: workbenchOk
  };
}

async function request(channel, payload) {
  const p = payload && typeof payload === "object" ? payload : {};
  switch (channel) {
    case "todos": return panelPayload(workbenchError);
    case "refresh": await refreshTodos(); return { ok: true };
    case "alu":
      try { return await workbench.fetchAlu(); }
      catch (e) { return { error: String(e.message || e) }; }
    case "daily": await dailyReport(); return { ok: true };
    case "summary": await summary(); return { ok: true };
    case "quiet": state.quietManual = !!payload; saveState(); return { quiet: isQuiet() };
    case "status":
      return { quiet: isQuiet(), quietManual: !!state.quietManual, todoCount: todos.length,
        updated: todoUpdated, cfg: CFG, workbench: workbenchPublic() };
    // ---- 工作台连接（只读 GET，可配置地址）----
    case "workbench:get": return workbenchPublic();
    case "workbench:set": {
      const c = workbench.setConfig(p);
      wtDone.setOrigins([c.apiBase]);
      await refreshTodos();
      return { ok: true, workbench: { apiBase: c.apiBase, enabled: c.enabled } };
    }
    case "workbench:test": return await workbench.test();
    // ---- 本地待办管理（只写 runtime/todos.json）----
    case "todo:add": {
      const r = todoStore.add(p);
      if (!r.error) { await refreshTodos(); broadcastPanel(); }
      return r;
    }
    case "todo:done": {
      const r = todoStore.markDone(p.id, remoteItems);
      if (!r.error) { await refreshTodos(); broadcastPanel(); }
      return r;
    }
    case "todo:undo": {
      const r = todoStore.undo(p.id);
      if (!r.error) { await refreshTodos(); broadcastPanel(); }
      return r;
    }
    case "todo:remove": {
      const r = todoStore.remove(p.id);
      if (!r.error) { await refreshTodos(); broadcastPanel(); }
      return r;
    }
    case "todo:clear-done": {
      const r = todoStore.clearLocalDone();
      await refreshTodos(); broadcastPanel();
      return r;
    }
    default: return { error: "unknown channel" };
  }
}

function start(opts) {
  emit = opts.emit || (() => {});
  stateDir = opts.stateDir || path.join(__dirname, "..", "runtime");
  state = loadState();
  workbench.init(stateDir, CFG);
  todoStore.init(stateDir);
  wtDone.setOrigins([workbench.config().apiBase]);
  if (process.env.BABATA_BROWSER_USER_DATA) wtDone.setUserDataRoots(process.env.BABATA_BROWSER_USER_DATA.split(path.delimiter));
  refreshTodos();
  setInterval(refreshTodos, CFG.todoRefreshMs);
  setInterval(rotateTodo, CFG.todoRotateMs);
  setInterval(scheduler, CFG.schedulerTickMs);
  setTimeout(scheduler, 1500);
  setTimeout(rotateTodo, 6000);
}

module.exports = { start, request, CFG };
