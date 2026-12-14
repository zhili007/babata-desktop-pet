// workbench.js — 可配置的工作台连接（严格只读）。
//
// 设计约束：
//   1. 只发 GET，不提供任何写工作台 / 财务系统源文件的接口；
//   2. 连接信息可运行时配置，保存在本项目自己的 runtime/workbench.json（已 gitignore）；
//   3. 工作台没开时全部降级，不抛错、不弹气泡骚扰用户。
"use strict";
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const FILE = "workbench.json";
const DEFAULTS = {
  enabled: true,
  apiBase: "http://127.0.0.1:8900",
  timeoutMs: 6000,
  endpoints: {
    todos: "/api/todos",
    alu: "/api/alu",
    morningReport: "/api/morning-report",
    industryReport: "/api/industry-report"
  },
  headers: {}
};

let stateDir = null;

function init(dir, seed) {
  stateDir = dir;
  if (seed && seed.apiBase) DEFAULTS.apiBase = seed.apiBase;
  if (seed && seed.requestTimeoutMs) DEFAULTS.timeoutMs = seed.requestTimeoutMs;
}

function filePath() { return path.join(stateDir || ".", FILE); }

function readLocal() {
  try {
    const o = JSON.parse(fs.readFileSync(filePath(), "utf8"));
    return o && typeof o === "object" ? o : {};
  } catch { return {}; }
}

// 环境变量优先级最高，便于 CI / 临时切换而不落盘。
function config() {
  const local = readLocal();
  const cfg = {
    ...DEFAULTS,
    ...local,
    endpoints: { ...DEFAULTS.endpoints, ...(local.endpoints || {}) },
    headers: { ...DEFAULTS.headers, ...(local.headers || {}) }
  };
  if (process.env.BABATA_WORKBENCH_URL) cfg.apiBase = process.env.BABATA_WORKBENCH_URL;
  if (process.env.BABATA_WORKBENCH_TOKEN) cfg.headers = { ...cfg.headers, Authorization: `Bearer ${process.env.BABATA_WORKBENCH_TOKEN}` };
  try { cfg.apiBase = String(cfg.apiBase).replace(/\/+$/, ""); } catch { cfg.apiBase = DEFAULTS.apiBase; }
  return cfg;
}

// 只允许更新白名单字段，避免把任意对象写进配置。
function setConfig(patch) {
  const cur = config();
  const p = patch && typeof patch === "object" ? patch : {};
  const next = { ...readLocal() };
  if (typeof p.apiBase === "string" && p.apiBase.trim()) next.apiBase = p.apiBase.trim().replace(/\/+$/, "");
  if (typeof p.enabled === "boolean") next.enabled = p.enabled;
  if (Number.isFinite(Number(p.timeoutMs)) && Number(p.timeoutMs) >= 1000) next.timeoutMs = Number(p.timeoutMs);
  if (p.endpoints && typeof p.endpoints === "object") {
    const e = {};
    for (const k of Object.keys(DEFAULTS.endpoints)) {
      if (typeof p.endpoints[k] === "string" && p.endpoints[k].startsWith("/")) e[k] = p.endpoints[k];
    }
    if (Object.keys(e).length) next.endpoints = { ...(next.endpoints || {}), ...e };
  }
  if (p.headers && typeof p.headers === "object") {
    const h = {};
    for (const [k, v] of Object.entries(p.headers)) if (typeof v === "string") h[k] = v;
    next.headers = h;
  }
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(filePath(), JSON.stringify(next, null, 2), "utf8");
  } catch { /* 只读目录下仅本次会话生效 */ }
  void cur;
  return config();
}

function endpoint(name) {
  const c = config();
  return c.apiBase + (c.endpoints[name] || DEFAULTS.endpoints[name] || "");
}

// 仅 GET。显式拒绝非 http(s) 协议，防止配置误填造成任意文件读取。
function getJson(urlStr) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { return reject(new Error("invalid url")); }
    if (u.protocol !== "http:" && u.protocol !== "https:") return reject(new Error("unsupported protocol"));
    const lib = u.protocol === "https:" ? https : http;
    const c = config();
    const req = lib.get(u.href, {
      timeout: c.timeoutMs,
      headers: { "User-Agent": "babata-desktop-pet/1.1", "Accept": "application/json", ...c.headers }
    }, (res) => {
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        res.resume(); return reject(new Error("HTTP " + res.statusCode));
      }
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { raw += chunk; if (raw.length > 4 * 1024 * 1024) req.destroy(new Error("payload too large")); });
      res.on("end", () => { try { resolve(JSON.parse(raw)); } catch { reject(new Error("bad JSON")); } });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}

async function fetchTodos() {
  const c = config();
  if (!c.enabled) return { items: [], updated: "", connected: false, error: "工作台连接已停用" };
  const d = await getJson(endpoint("todos"));
  return { items: Array.isArray(d.items) ? d.items : [], updated: d.updated || "", connected: true };
}

async function fetchAlu() { return getJson(endpoint("alu")); }
async function fetchReport(name) { return getJson(endpoint(name === "industry" ? "industryReport" : "morningReport")); }

async function test() {
  const c = config();
  const out = { apiBase: c.apiBase, enabled: c.enabled, connected: false };
  if (!c.enabled) { out.error = "连接已停用"; return out; }
  try {
    const r = await fetchTodos();
    out.connected = true;
    out.todoCount = r.items.length;
  } catch (e) {
    out.error = String(e.message || e);
  }
  return out;
}

module.exports = { init, config, setConfig, endpoint, getJson, fetchTodos, fetchAlu, fetchReport, test };
