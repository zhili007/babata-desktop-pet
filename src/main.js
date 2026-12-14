// main.js — 桌宠主进程：窗口、托盘、持久化、门禁记录。
// 平台差异一律调 platform.js，本文件零 process.platform 判断。
const { app, BrowserWindow, Tray, Menu, ipcMain, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const platform = require("./platform");
const assistant = require("./assistant");
const characters = require("./characters");
const workbench = require("./workbench");

// 运行时数据（配置/日志/截图/状态）：开发态放工程内 runtime/，打包态放系统 userData。
// 一律由 platform.js 决定，避免 asar 内写入或把状态写进 C 盘。
const APP_ROOT = path.join(__dirname, "..");
app.setPath("userData", platform.userDataPath(app, APP_ROOT));

const BASE_SIZE = 180; // 256@2x 显示为 128pt
const STATE_FILE = "pet-state.json";
const FUN_FILE = "fun-config.json";
const GATE_LOG = ".gate.log";

let win = null;
let tray = null;
let panelWin = null;
let gateReady = false;
let g1Timer = null;
const G1_TIMEOUT_MS = 10000; // renderer 一直不发 ready，10s 后判 FAIL，别让"没通过"被当成"还没好"
let settings = { alwaysOnTop: true, clickThrough: true, quiet: false };
let funCfg = { sound: true, volume: 0.35, fun: true, quipOnReminder: true,
  autoPose: true, poseIntervalMinSec: 12, poseIntervalMaxSec: 28 };
let activeChar = null;
// 权威窗口边长（DIP）。所有 setBounds 都显式带回它，杜绝 Windows 高分屏下
// 只传 x/y 时 DIP↔物理像素反复换算造成的尺寸累加（拖动/甩飞/走动每帧都会触发）。
let petSize = 0;
let petSizePt = BASE_SIZE;
// 渲染端心跳：长时间运行后若输入通道卡死（表现为能看见、但拖不动/点不动），
// 由主进程自动重载渲染层恢复，不需要用户手动重启桌宠。
let lastHeartbeat = Date.now();
const HEARTBEAT_TIMEOUT_MS = 25000;

// ---------- 持久化 ----------
function statePath() {
  return path.join(app.getPath("userData"), STATE_FILE);
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), "utf8"));
  } catch {
    return {};
  }
}

let saveTimer = null;
function saveState(patch) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const cur = loadState();
    const next = { ...cur, ...patch };
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    fs.writeFileSync(statePath(), JSON.stringify(next, "utf8"), "utf8");
  }, 500);
}

// ---------- 增量：解压玩法配置（仍放 D 盘 runtime/，不落 C 盘） ----------
function funPath() { return path.join(app.getPath("userData"), FUN_FILE); }
function loadFun() {
  try { return { ...funCfg, ...JSON.parse(fs.readFileSync(funPath(), "utf8")) }; }
  catch { return { ...funCfg }; }
}
function saveFun(patch) {
  funCfg = { ...funCfg, ...(patch || {}) };
  try {
    fs.mkdirSync(path.dirname(funPath()), { recursive: true });
    fs.writeFileSync(funPath(), JSON.stringify(funCfg, null, 2), "utf8");
  } catch { /* 配置不可写不阻塞桌宠 */ }
  if (win) win.webContents.send("fun:changed", funCfg);
  if (tray) tray.setContextMenu(buildTrayMenu());
  return funCfg;
}
// 静默时段 / 免打扰：与 assistant.js 的 isQuiet() 同口径，供音效自动静音
function isQuietNow() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "assistant-config.json"), "utf8"));
    const d = new Date();
    const h = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const hours = (cfg.quietHours || []).some(([a, b]) => (a <= b ? (h >= a && h < b) : (h >= a || h < b)));
    const st = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "assistant-state.json"), "utf8"));
    return !!st.quietManual || hours;
  } catch { return false; }
}

// ---------- 门禁记录 ----------
function gateLog(line) {
  try {
    fs.appendFileSync(path.join(app.getPath("userData"), GATE_LOG), line + "\n", "utf8");
  } catch { /* 日志不可写也不影响运行 */ }
  console.log(line);
}

// ---------- 窗口 ----------
function createWindow() {
  const display = screen.getPrimaryDisplay();
  const size = platform.windowSize(display, BASE_SIZE);
  const saved = loadState();
  const wa = display.workArea;

  // 权威尺寸：优先用持久化的边长，否则用基准尺寸；后续所有 setBounds 都以其为准
  petSize = Number(saved.width) || size;
  petSizePt = Number(saved.sizePt) || BASE_SIZE;

  // 计算初始位置；若保存位置不在任何显示器内（如显示器已断开），回退到主屏右下角
  let x = Number.isFinite(saved.x) ? saved.x : wa.x + wa.width - size - 40;
  let y = Number.isFinite(saved.y) ? saved.y : wa.y + wa.height - size - 20;
  const onAnyScreen = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return x >= a.x - size && x < a.x + a.width && y >= a.y - size && y < a.y + a.height;
  });
  if (!onAnyScreen) { x = wa.x + wa.width - size - 40; y = wa.y + wa.height - size - 20; }

  win = new BrowserWindow({
    width: saved.width || size,
    height: saved.height || size,
    x,
    y,
    transparent: true,
    frame: false,
    hasShadow: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: settings.alwaysOnTop,
    focusable: false, // 不抢焦点：绝不打断打字办公
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  win.setAlwaysOnTop(settings.alwaysOnTop, platform.alwaysOnTopLevel());
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(false);
  win.webContents.on("render-process-gone", (_e, details) => {
    gateLog(`[watchdog] render-process-gone reason=${details.reason}, reloading`);
    lastHeartbeat = Date.now();
    try { win.reload(); } catch {}
  });
  win.loadFile(path.join(__dirname, "renderer", "index.html"));

  // G3 自检：ready 后 2s
  setTimeout(() => {
    const b = win.getBounds();
    const inScreen = screen.getAllDisplays().some((d) => {
      const wa2 = d.workArea;
      return b.x >= wa2.x - b.width && b.x < wa2.x + wa2.width &&
             b.y >= wa2.y - b.height && b.y < wa2.y + wa2.height;
    });
    const checks = {
      visible: win.isVisible(),
      alwaysOnTop: win.isAlwaysOnTop(),
      notFocusable: !win.isFocusable(),
      inScreen
    };
    const pass = Object.values(checks).every(Boolean);
    gateLog(`[gate] G3 ${pass ? "PASS" : "FAIL"} ${JSON.stringify(checks)}`);
  }, 2000);

  win.on("moved", () => {
    const b = win.getBounds();
    saveState({ x: b.x, y: b.y });
  });
  // 兜底：任何非预期的尺寸漂移（DPI 换算误差等）都立刻拉回权威边长
  win.on("resized", () => {
    const b = win.getBounds();
    if (petSize && (Math.abs(b.width - petSize) > 1 || Math.abs(b.height - petSize) > 1)) {
      win.setBounds(fixedBounds());
    }
  });
}

// 所有 setBounds 一律传完整 Rectangle（含 width/height）。
// 根因：Windows 125%/150% 缩放下只传 x/y 时，Electron 每次要 DIP↔物理像素换算，
// 误差被累加进窗口尺寸；拖动/甩飞/走动每帧调用 moveBy，几十秒就能把宠物"吹大"。
function fixedBounds(patch) {
  const b = win.getBounds();
  const p = patch || {};
  return {
    x: p.x == null ? b.x : p.x,
    y: p.y == null ? b.y : p.y,
    width: petSize,
    height: petSize
  };
}

// 托盘/右键「移动位置」：不依赖拖动也能换地方，坐标始终落在主屏工作区内。
// 走 fixedBounds 保证与拖动共用同一权威边长，不会重新引入尺寸漂移。
function movePetTo(where) {
  if (!win || !petSize) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const m = 24;
  let x = wa.x + (wa.width - petSize) / 2;
  let y = wa.y + (wa.height - petSize) / 2;
  if (where.includes("left")) x = wa.x + m;
  if (where.includes("right")) x = wa.x + wa.width - petSize - m;
  if (where.includes("top")) y = wa.y + m;
  if (where.includes("bottom")) y = wa.y + wa.height - petSize - m;
  win.setBounds(fixedBounds({ x: Math.round(x), y: Math.round(y) }));
}
// 手动兜底：即时重载渲染层（比退出重启快，且不丢窗口位置/尺寸）
function restartPet() {
  if (!win) return;
  lastHeartbeat = Date.now();
  gateLog("[gate] manual reload");
  try { win.reload(); } catch {}
}
function positionSubmenu() {
  return {
    label: "移动位置",
    submenu: [
      { label: "左上角", click: () => movePetTo("top-left") },
      { label: "右上角", click: () => movePetTo("top-right") },
      { label: "左下角", click: () => movePetTo("bottom-left") },
      { label: "右下角（默认）", click: () => movePetTo("bottom-right") },
      { label: "屏幕中央", click: () => movePetTo("center") }
    ]
  };
}

// ---------- 工作台连接（只读 GET，地址运行时可配置） ----------
async function testWorkbench() {
  const r = await assistant.request("workbench:test");
  if (win) win.webContents.send("assistant:event", {
    type: "bubble", card: true, ms: 6000,
    text: r.connected
      ? `工作台已连接｜${r.apiBase} · 读到 ${r.todoCount} 条原始待办`
      : `工作台未连接｜${r.apiBase} · ${r.error || "请检查地址与服务"}`
  });
  return r;
}
function workbenchSubmenu() {
  return {
    label: "工作台连接",
    submenu: [
      { label: "打开待办清单（可完成 / 新增）", click: () => showPanel() },
      { label: "测试连接", click: () => testWorkbench() },
      { label: "立即刷新数据", click: () => assistant.request("refresh") },
      { type: "separator" },
      { label: `当前地址：${workbench.config().apiBase}`, enabled: false }
    ]
  };
}

// ---------- 待办面板（点击形象展开） ----------
function readQuietManual() {
  try {
    const p = path.join(app.getPath("userData"), "assistant-state.json");
    return !!JSON.parse(fs.readFileSync(p, "utf8")).quietManual;
  } catch { return false; }
}

function createPanel() {
  if (panelWin) return panelWin;
  panelWin = new BrowserWindow({
    width: 380, height: 560,
    transparent: false, frame: false,
    resizable: false, skipTaskbar: true,
    alwaysOnTop: true, focusable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  panelWin.setAlwaysOnTop(true, platform.alwaysOnTopLevel());
  panelWin.loadFile(path.join(__dirname, "renderer", "panel.html"));
  panelWin.on("closed", () => { panelWin = null; });
  return panelWin;
}

function placePanel() {
  if (!win || !panelWin) return;
  const b = win.getBounds();
  const wa = screen.getPrimaryDisplay().workArea;
  let x = b.x - 390;
  let y = b.y - 40;
  if (x < wa.x) x = b.x + b.width + 10;
  if (x + 380 > wa.x + wa.width) x = wa.x + wa.width - 390;
  if (y < wa.y) y = wa.y;
  if (y + 560 > wa.y + wa.height) y = wa.y + wa.height - 570;
  panelWin.setBounds({ x, y, width: 380, height: 560 });
}

function showPanel() {
  const p = createPanel();
  if (!p.isVisible()) { placePanel(); p.showInactive(); }
}

function togglePanel() {
  const p = createPanel();
  if (p.isVisible()) p.hide();
  else showPanel();
}

// ---------- 托盘 ----------
function makeTrayIcon() {
  // 无图标资源时，用代码内嵌的橙色圆点作为托盘图标（避免 macOS 缺失图标崩溃）
  const { nativeImage } = require("electron");
  const S = 32, cx = (S - 1) / 2, cy = (S - 1) / 2, r = 13;
  const buf = Buffer.alloc(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy <= r * r) {
        buf[i] = 255; buf[i + 1] = 150; buf[i + 2] = 40; buf[i + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBuffer(buf, { width: S, height: S });
}

// 切换形象：持久化 + 重载渲染层（按新包加载帧、台词与 look 帧）
function switchCharacter(id) {
  const c = characters.set(app.getPath("userData"), id);
  if (!c) return;
  activeChar = c;
  if (tray) {
    tray.setToolTip(c.displayName + "工作助手");
    tray.setContextMenu(buildTrayMenu());
  }
  if (win) win.reload();
  gateLog(`[gate] character switched to ${c.id} (${c.displayName})`);
}

function characterSubmenu() {
  return {
    label: "切换助手形象",
    submenu: characters.list().map((c) => ({
      label: c.displayName,
      type: "radio",
      checked: !!activeChar && activeChar.id === c.id,
      click: () => switchCharacter(c.id)
    }))
  };
}

// 姿态子菜单：只列当前形象包声明的姿态，切换走与动画状态机同一套 setState
function poseSubmenu() {
  const poses = (activeChar && activeChar.poses) || [];
  if (!poses.length) return null;
  return {
    label: "切换姿态",
    submenu: [
      ...poses.map((p) => ({
        label: p.label,
        click: () => { if (win) win.webContents.send("pet:pose", p.state); }
      })),
      { type: "separator" },
      { label: "恢复默认待机", click: () => { if (win) win.webContents.send("pet:pose", "idle"); } }
    ]
  };
}

function withPose(menu) {
  const p = poseSubmenu();
  if (!p) return menu;
  return [...menu, { type: "separator" }, p];
}

function buildTrayMenu() {
  return Menu.buildFromTemplate(withPose([
    { label: "显示 / 隐藏", click: () => (win.isVisible() ? win.hide() : win.show()) },
    { type: "separator" },
    {
      label: "窗口置顶",
      type: "checkbox",
      checked: settings.alwaysOnTop,
      click: (item) => {
        settings.alwaysOnTop = item.checked;
        win.setAlwaysOnTop(item.checked, platform.alwaysOnTopLevel());
        saveState({ settings });
      }
    },
    {
      label: "鼠标穿透（空白处）",
      type: "checkbox",
      checked: settings.clickThrough,
      click: (item) => {
        settings.clickThrough = item.checked;
        win.webContents.send("click-through-changed", item.checked);
        saveState({ settings });
      }
    },
    {
      label: "安静模式（少冒泡）",
      type: "checkbox",
      checked: settings.quiet,
      click: (item) => {
        settings.quiet = item.checked;
        win.webContents.send("quiet-changed", item.checked);
        saveState({ settings });
      }
    },
    {
      label: platform.autoStartLabel(),
      type: "checkbox",
      checked: platform.getAutoStart(),
      click: (item) => platform.setAutoStart(item.checked)
    },
    {
      label: "静默时段 / 免打扰",
      type: "checkbox",
      checked: readQuietManual(),
      click: (item) => assistant.request("quiet", item.checked)
    },
    { type: "separator" },
    positionSubmenu(),
    workbenchSubmenu(),
    { label: "重启桌宠（修复拖不动）", click: () => restartPet() },
    { label: "打开待办清单", click: () => showPanel() },
    { label: "抽个今日运势", click: () => { if (win) win.webContents.send("fun:fortune"); } },
    { label: "立即刷新数据", click: () => assistant.request("refresh") },
    { label: "重播今日播报", click: () => assistant.request("daily") },
    { label: "今日简报", click: () => assistant.request("summary") },
    { type: "separator" },
    {
      label: "音效",
      type: "checkbox",
      checked: funCfg.sound,
      click: (item) => saveFun({ sound: item.checked })
    },
    {
      label: "解压玩法",
      submenu: [
        {
          label: "启用新互动 / 粒子",
          type: "checkbox",
          checked: funCfg.fun,
          click: (item) => saveFun({ fun: item.checked })
        },
        {
          label: "提醒末尾吐槽",
          type: "checkbox",
          checked: funCfg.quipOnReminder,
          click: (item) => saveFun({ quipOnReminder: item.checked })
        },
        { type: "separator" },
        {
          label: "姿态自动轮换",
          type: "checkbox",
          checked: funCfg.autoPose,
          click: (item) => saveFun({ autoPose: item.checked })
        },
        {
          label: "轮换间隔",
          submenu: [
            { label: "快 8–16s", type: "radio", checked: funCfg.poseIntervalMinSec === 8,
              click: () => saveFun({ poseIntervalMinSec: 8, poseIntervalMaxSec: 16 }) },
            { label: "正常 12–28s", type: "radio", checked: funCfg.poseIntervalMinSec === 12,
              click: () => saveFun({ poseIntervalMinSec: 12, poseIntervalMaxSec: 28 }) },
            { label: "慢 25–50s", type: "radio", checked: funCfg.poseIntervalMinSec === 25,
              click: () => saveFun({ poseIntervalMinSec: 25, poseIntervalMaxSec: 50 }) }
          ]
        },
        { type: "separator" },
        {
          label: "音量",
          submenu: [
            { label: "轻", type: "radio", checked: funCfg.volume === 0.2, click: () => saveFun({ volume: 0.2 }) },
            { label: "中", type: "radio", checked: funCfg.volume === 0.35, click: () => saveFun({ volume: 0.35 }) },
            { label: "响", type: "radio", checked: funCfg.volume === 0.6, click: () => saveFun({ volume: 0.6 }) }
          ]
        }
      ]
    },
    { type: "separator" },
    characterSubmenu(),
    {
      label: `尺寸（当前 ${petSizePt}）`,
      submenu: [
        { label: "小 140", type: "radio", checked: petSizePt === 140, click: () => resizePet(140) },
        { label: "中 180", type: "radio", checked: petSizePt === 180, click: () => resizePet(180) },
        { label: "大 220", type: "radio", checked: petSizePt === 220, click: () => resizePet(220) },
        { type: "separator" },
        { label: "缩小一级（-20）", click: () => resizePet(petSizePt - 20) },
        { label: "放大一级（+20）", click: () => resizePet(petSizePt + 20) },
        { label: "恢复默认（180）", click: () => resizePet(180) }
      ]
    },
    { type: "separator" },
    { label: "退出", click: () => app.quit() }
  ]));
}

function createTray() {
  const icon = platform.trayImage() || makeTrayIcon();
  tray = new Tray(icon);
  tray.setToolTip(((activeChar && activeChar.displayName) || "巴巴塔") + "工作助手");
  tray.setContextMenu(buildTrayMenu());
}

// 右键宠物本体弹出的快捷菜单（由渲染端坐标触发）
function showPetContextMenu(x, y) {
  if (!win) return;
  const menu = Menu.buildFromTemplate(withPose([
    { label: "隐藏 / 显示", click: () => (win.isVisible() ? win.hide() : win.show()) },
    { label: "睡觉 / 唤醒", click: () => win.webContents.send("pet:sleep") },
    { label: "抽个今日运势", click: () => win.webContents.send("fun:fortune") },
    positionSubmenu(),
    { label: "重启桌宠（修复拖不动）", click: () => restartPet() },
    { type: "separator" },
    characterSubmenu(),
    { type: "separator" },
    { label: "退出", click: () => app.quit() }
  ]));
  menu.popup({ x, y });
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.on("renderer-ready", (_e, payload) => {
    gateReady = true;
    if (g1Timer) { clearTimeout(g1Timer); g1Timer = null; }
    gateLog(`[gate] G1 PASS frames=${JSON.stringify(payload && payload.frames)}`);
    // renderer 就绪后补一次数据推送，避免启动早期的 badge/panel-data 事件丢失
    assistant.request("refresh");
    // G4 取证：抓宠物窗口内容留档（不依赖外部桌面截屏权限）
    setTimeout(async () => {
      try {
        const img = await win.capturePage();
        const p = path.join(app.getPath("userData"), "g4-evidence.png");
        fs.writeFileSync(p, img.toPNG());
        gateLog("[gate] G4 capture saved " + p);
      } catch (e) { gateLog("[gate] G4 capture FAIL " + e.message); }
    }, 3500);
  });
  ipcMain.on("pet:heartbeat", () => { lastHeartbeat = Date.now(); });
  ipcMain.on("renderer-error", (_e, payload) => {
    gateReady = true; // 有明确结论了，不再触发超时兜底
    if (g1Timer) { clearTimeout(g1Timer); g1Timer = null; }
    gateLog(`[gate] G1 FAIL ${JSON.stringify(payload)}`);
  });
  ipcMain.on("window:moveBy", (_e, dx, dy) => {
    if (!win) return;
    const b = win.getBounds();
    win.setBounds(fixedBounds({
      x: Math.round(b.x + dx),
      y: Math.round(b.y + dy)
    }));
  });
  ipcMain.handle("window:getMoveBounds", () => {
    const d = screen.getPrimaryDisplay();
    return { win: win.getBounds(), work: d.workArea };
  });
  ipcMain.on("window:setSize", (_e, pt) => resizePet(pt));
  // 与托盘「移动位置」共用同一实现，供取证/后续扩展调用
  ipcMain.on("window:moveTo", (_e, where) => movePetTo(String(where || "center")));
  // 按逻辑边长（pt）设置宠物窗口正方尺寸并持久化；缩小宠物就走这里
  function resizePet(pt) {
    if (!win) return;
    const val = Math.max(100, Math.min(320, Number(pt) || BASE_SIZE));
    const d = screen.getPrimaryDisplay();
    const s = platform.windowSize(d, val);
    petSizePt = val;
    petSize = s;
    win.setBounds(fixedBounds());
    saveState({ width: s, height: s, sizePt: val });
    gateLog(`[gate] pet size ${val}pt -> ${s}dip`);
    if (tray) tray.setContextMenu(buildTrayMenu());
  }
  let ignoreOn = false;
  let cursorOnPet = false;   // 光标是否落在形象轮廓内（渲染端 Alpha 掩码判定后上报）
  function setIgnoreMouse(on) {
    if (!win || ignoreOn === on) return;
    ignoreOn = on;
    if (on) win.setIgnoreMouseEvents(true, { forward: true });
    else win.setIgnoreMouseEvents(false);
  }
  ipcMain.on("click-through:apply", (_e, on) => setIgnoreMouse(!!on));
  // 光标状态上报：轮廓内必须让窗口可点，否则透明窗口的 CSS 光标不会被绘制（表现为"光标消失"）
  ipcMain.on("cursor:set", (_e, on) => {
    cursorOnPet = !!on;
    if (cursorOnPet && ignoreOn) setIgnoreMouse(false);
  });
  ipcMain.on("pet:contextmenu", (_e, x, y) => showPetContextMenu(x, y));
  // 工作助手层：只读请求 + 待办面板
  ipcMain.handle("assistant:request", (_e, channel, payload) => assistant.request(channel, payload));
  // 兼容旧接口：面板也可用 send 语义触发（如 todo:done / workbench:set）
  ipcMain.on("assistant:panel-action", (_e, action, payload) => assistant.request(action, payload));
  ipcMain.on("assistant:open-panel", () => togglePanel());
  ipcMain.on("assistant:close-panel", () => { if (panelWin) panelWin.hide(); });
  ipcMain.handle("settings:get", () => settings);
  // 解压玩法配置：读 / 写 / 主动抽签由托盘触发，配置变更广播给渲染端
  ipcMain.handle("fun:get", () => ({ ...funCfg, quietNow: isQuietNow() }));
  ipcMain.handle("fun:set", (_e, patch) => saveFun(patch));
  // 多形象：列表 / 当前 / 切换
  ipcMain.handle("character:get", () => activeChar);
  ipcMain.handle("character:list", () => characters.list());
  ipcMain.handle("character:set", (_e, id) => {
    switchCharacter(id);
    return activeChar;
  });
  // 全局光标环视：按手册 000=上 / 090=屏右 / 180=下 / 270=屏左，16 档 22.5°
  let lastLookIndex = -2;
  let lastQuiet = null;
  setInterval(() => {
    // 自愈：心跳超时说明渲染层已不处理输入（window 还在、鼠标却拖不动），重载一次即可恢复
    if (win && Date.now() - lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
      lastHeartbeat = Date.now();
      gateLog("[watchdog] renderer heartbeat lost, reloading");
      try { win.reload(); } catch (e) { gateLog("[watchdog] reload FAIL " + e.message); }
      return;
    }
    if (!win || !win.isVisible() || !activeChar || !activeChar.look) return;
    try {
      // 静默时段变化即时通知渲染端，音效自动静音
      const q = isQuietNow();
      if (q !== lastQuiet) { lastQuiet = q; win.webContents.send("fun:quiet", q); }
      const p = screen.getCursorScreenPoint();
      const b = win.getBounds();
      // 兜底：光标在窗口矩形内时必须可点，避免个别会话下 forward 不转发 mousemove 导致锁死；
      // 缩小命中区由渲染端 Alpha 掩码守卫负责，主进程只保证窗口不会完全点不动。
      // 轮廓内额外强制一次：即使渲染端的 click-through 消息迟到，也保证 CSS 手型光标能被绘制。
      if ((ignoreOn && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height)
          || (cursorOnPet && ignoreOn)) {
        setIgnoreMouse(false);
      }
      const dx = p.x - (b.x + b.width / 2);
      const dy = p.y - (b.y + b.height / 2);
      let index = -1;
      if (Math.hypot(dx, dy) >= 40) {
        const deg = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
        index = Math.round(deg / 22.5) % 16;
      }
      if (index !== lastLookIndex) {
        lastLookIndex = index;
        win.webContents.send("look:direction", { index, degrees: index < 0 ? 0 : index * 22.5 });
      }
    } catch { /* 光标 API 偶发不可用不影响主流程 */ }
  }, 220);
  ipcMain.handle("app:onboarded", () => !!loadState().onboarded);
  ipcMain.on("app:onboarded", () => saveState({ onboarded: true }));
  // G4 取证：截取宠物窗口存到 userData，返回路径（双平台通用，替代外部截图命令）
  ipcMain.handle("app:capture", async () => {
    if (!win) return null;
    try {
      const img = await win.capturePage();
      const p = path.join(app.getPath("userData"), "pet-capture.png");
      fs.writeFileSync(p, img.toPNG());
      return p;
    } catch {
      return null;
    }
  });
}

// ---------- 应用生命周期 ----------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    // 恢复上次的设置（置顶/穿透/安静），让 config.json 的 persist.settings 名副其实
    const savedSettings = loadState().settings;
    if (savedSettings && typeof savedSettings === "object") {
      settings = { ...settings, ...savedSettings };
    }
    funCfg = loadFun();
    activeChar = characters.get(app.getPath("userData"));
    gateLog(`[gate] app starting ${app.getVersion()} character=${activeChar ? activeChar.id : "none"}`);
    registerIpc();
    createWindow();
    createTray();
    assistant.start({
      stateDir: app.getPath("userData"),
      emit: (payload) => {
        if (win) win.webContents.send("assistant:event", payload);
        if (panelWin) panelWin.webContents.send("assistant:event", payload);
      }
    });
    g1Timer = setTimeout(() => {
      if (!gateReady) {
        gateLog("[gate] G1 FAIL timeout 10s：renderer 没有发 renderer-ready。"
          + "优先查三处：assets/pet 下帧是否为空、config.json 的状态名与目录名是否一致、渲染进程控制台是否报错");
      }
    }, G1_TIMEOUT_MS);
  });

  app.on("window-all-closed", () => {
    // 桌宠常驻：关窗不退出，从托盘退出
  });
}
