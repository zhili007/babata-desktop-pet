// todos.js — 本地待办管理（叠加层），不修改工作台任何文件。
//
// 数据来源有三层，按此顺序合并：
//   1. 工作台 GET /api/todos 的全量待办（只读）
//   2. 工作台前端 localStorage 的完成态 wb_office3_wt_done（只读，wt-done.js）
//   3. 本项目 runtime/todos.json：本地新增待办、本地完成/恢复、删除标记（唯一写入点）
//
// 这样既能与工作台「微信待办」逐条一致，又允许在桌宠面板里完成 / 恢复 / 新增待办。
"use strict";
const fs = require("fs");
const path = require("path");

const FILE = "todos.json";
let stateDir = null;
let data = { version: 1, local: [], done: {}, doneInfo: {}, removed: {} };

function init(dir) {
  stateDir = dir;
  try {
    const o = JSON.parse(fs.readFileSync(filePath(), "utf8"));
    if (o && typeof o === "object") {
      data = {
        version: 1,
        local: Array.isArray(o.local) ? o.local : [],
        done: o.done && typeof o.done === "object" ? o.done : {},
        doneInfo: o.doneInfo && typeof o.doneInfo === "object" ? o.doneInfo : {},
        removed: o.removed && typeof o.removed === "object" ? o.removed : {}
      };
    }
  } catch { /* 首次运行用空状态 */ }
  return data;
}

function filePath() { return path.join(stateDir || ".", FILE); }

function save() {
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    const tmp = filePath() + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, filePath());
  } catch { /* 只读目录下降级为本次会话内生效 */ }
}

function clean(s, max) {
  return String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").trim().slice(0, max || 200);
}

// 合并出「未完成列表」和「已完成列表」（后者供面板勾选「显示已完成」时查看/恢复）。
function list(remoteItems, doneMap) {
  const all = [...(Array.isArray(remoteItems) ? remoteItems : []), ...data.local];
  const open = [], doneItems = [];
  const seen = new Set();
  for (const it of all) {
    const id = String(it && it.id != null ? it.id : "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (data.removed[id]) continue;
    const item = {
      id,
      title: clean(it.title || "（无标题）", 200),
      cat: clean(it.cat || "未分类", 40),
      due: /^\d{4}-\d{2}-\d{2}$/.test(it.due || "") ? it.due : "",
      assigned_to: clean(it.assigned_to || "", 40),
      src: clean(it.src || (id.startsWith("local-") ? "本地" : "工作台"), 40),
      local: id.startsWith("local-")
    };
    if (doneMap[id] || data.done[id]) {
      const info = data.doneInfo[id] || {};
      doneItems.push({
        ...item,
        title: info.title || item.title,
        due: info.due || item.due,
        cat: info.cat || item.cat,
        source: doneMap[id] ? "工作台" : "本地"
      });
    } else {
      open.push(item);
    }
  }
  return {
    items: open,
    doneItems,
    stats: {
      localAdded: data.local.filter((x) => !data.removed[x.id]).length,
      localDone: Object.keys(data.done).filter((id) => data.done[id]).length,
      remoteDone: Object.keys(doneMap || {}).filter((id) => doneMap[id]).length,
      hidden: Object.keys(data.removed).filter((id) => data.removed[id]).length
    }
  };
}

function add(input) {
  const title = clean(input && input.title, 200);
  if (!title) return { error: "标题不能为空" };
  const due = /^\d{4}-\d{2}-\d{2}$/.test(input && input.due || "") ? input.due : "";
  const item = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    cat: clean(input && input.cat, 40) || "本地",
    due,
    assigned_to: "me",
    src: "本地",
    createdAt: new Date().toISOString()
  };
  data.local.push(item);
  save();
  return { ok: true, item };
}

function markDone(id, remoteItems) {
  const key = String(id || "");
  if (!key) return { error: "缺少 id" };
  const all = [...(Array.isArray(remoteItems) ? remoteItems : []), ...data.local];
  const it = all.find((x) => String(x && x.id) === key);
  data.done[key] = true;
  data.doneInfo[key] = {
    title: it ? clean(it.title, 200) : key,
    due: it && it.due ? String(it.due) : "",
    cat: it ? clean(it.cat, 40) : "未分类",
    at: new Date().toISOString()
  };
  save();
  return { ok: true };
}

function undo(id) {
  const key = String(id || "");
  if (!key) return { error: "缺少 id" };
  delete data.done[key];
  delete data.doneInfo[key];
  delete data.removed[key];
  save();
  return { ok: true };
}

// 只有本地新增的待办可以物理删除；工作台来源的用 removed 标记隐藏（仍不写工作台）。
function remove(id) {
  const key = String(id || "");
  if (!key) return { error: "缺少 id" };
  if (key.startsWith("local-")) {
    data.local = data.local.filter((x) => x.id !== key);
    delete data.done[key];
    delete data.doneInfo[key];
  } else {
    data.removed[key] = true;
  }
  save();
  return { ok: true };
}

function clearLocalDone() {
  for (const k of Object.keys(data.done)) {
    if (!k.startsWith("local-")) continue;
    delete data.done[k]; delete data.doneInfo[k];
  }
  save();
  return { ok: true };
}

module.exports = { init, list, add, markDone, undo, remove, clearLocalDone };
