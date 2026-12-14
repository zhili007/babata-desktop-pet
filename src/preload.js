// preload.js — 最小暴露面，contextIsolation 开启。
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("petAPI", {
  rendererReady: (payload) => ipcRenderer.send("renderer-ready", payload),
  rendererError: (payload) => ipcRenderer.send("renderer-error", payload),
  moveBy: (dx, dy) => ipcRenderer.send("window:moveBy", dx, dy),
  getMoveBounds: () => ipcRenderer.invoke("window:getMoveBounds"),
  setSize: (pt) => ipcRenderer.send("window:setSize", pt),
  moveTo: (where) => ipcRenderer.send("window:moveTo", where),
  applyClickThrough: (on) => ipcRenderer.send("click-through:apply", on),
  getSettings: () => ipcRenderer.invoke("settings:get"),
  onClickThroughChanged: (cb) => ipcRenderer.on("click-through-changed", (_e, v) => cb(v)),
  getOnboarded: () => ipcRenderer.invoke("app:onboarded"),
  markOnboarded: () => ipcRenderer.send("app:onboarded"),
  onQuietChanged: (cb) => ipcRenderer.on("quiet-changed", (_e, v) => cb(v)),
  contextMenu: (x, y) => ipcRenderer.send("pet:contextmenu", x, y),
  onPetSleep: (cb) => ipcRenderer.on("pet:sleep", () => cb()),

  // 工作助手层：主进程单向推事件，渲染端按需请求
  onAssistantEvent: (cb) => ipcRenderer.on("assistant:event", (_e, v) => cb(v)),
  assistantRequest: (channel, payload) => ipcRenderer.invoke("assistant:request", channel, payload),
  openPanel: () => ipcRenderer.send("assistant:open-panel"),
  closePanel: () => ipcRenderer.send("assistant:close-panel"),
  panelAction: (action, payload) => ipcRenderer.send("assistant:panel-action", action, payload),

  // 多形象 + 指针环视
  getCharacter: () => ipcRenderer.invoke("character:get"),
  getCharacters: () => ipcRenderer.invoke("character:list"),
  setCharacter: (id) => ipcRenderer.invoke("character:set", id),
  onLookDirection: (cb) => ipcRenderer.on("look:direction", (_e, v) => cb(v)),

  // 增量：解压玩法配置 / 静默时段 / 托盘抽签
  getFun: () => ipcRenderer.invoke("fun:get"),
  setFun: (patch) => ipcRenderer.invoke("fun:set", patch),
  onFunChanged: (cb) => ipcRenderer.on("fun:changed", (_e, v) => cb(v)),
  onFunQuiet: (cb) => ipcRenderer.on("fun:quiet", (_e, v) => cb(v)),
  onFortune: (cb) => ipcRenderer.on("fun:fortune", () => cb()),

  // 姿态切换（托盘 / 右键菜单）与轮廓内光标状态上报
  onPose: (cb) => ipcRenderer.on("pet:pose", (_e, v) => cb(v)),
  setCursor: (on) => ipcRenderer.send("cursor:set", on),
  heartbeat: () => ipcRenderer.send("pet:heartbeat")
});
