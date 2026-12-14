// platform.js — 跨平台差异适配层。主进程其他代码禁止出现 process.platform 判断。
// Windows / macOS / Linux 的差异集中在这里：窗口层级、DPI 尺寸、托盘图标、
// 自启动方式、运行时目录、Electron 可执行文件路径。
const { app, nativeImage } = require("electron");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");

const IS_MAC = process.platform === "darwin";
const IS_WIN = process.platform === "win32";
const IS_LINUX = !IS_MAC && !IS_WIN;
const AUTO_TASK = "BabataPetAssistant";

// alwaysOnTop 的 level：macOS 用 screen-saver 才能盖过全屏应用；Windows 用 floating。
function alwaysOnTopLevel() {
  return IS_MAC ? "screen-saver" : "floating";
}

function trayIconPath() {
  const name = IS_MAC ? "trayTemplate.png" : "tray.png";
  const p = path.join(__dirname, "..", "assets", "tray", name);
  return fs.existsSync(p) ? p : undefined;
}

// macOS 菜单栏图标必须是 template image（黑+alpha，由系统按深浅色外观反色）。
function trayImage() {
  const p = trayIconPath();
  if (!p) return null;
  const img = nativeImage.createFromPath(p);
  if (IS_MAC && !img.isEmpty()) img.setTemplateImage(true);
  return img.isEmpty() ? null : img;
}

function windowSize(display, basePt) {
  // Windows 高分屏按 DPI 换算；macOS / Linux 的 Electron 坐标本身就是 DIP。
  if (IS_WIN) {
    const sf = display.scaleFactor || 1;
    return Math.round(basePt * Math.max(1, Math.min(sf, 3)));
  }
  return basePt;
}

// 运行时状态目录：开发态放工程内 runtime/（不落 C 盘，也方便取证）；
// 打包态必须放 app.getPath("userData")，因为 asar 内是只读的。
// macOS: ~/Library/Application Support/<productName>/
// Windows: %APPDATA%/<productName>/
function userDataPath(electronApp, appRoot) {
  if (electronApp.isPackaged) return electronApp.getPath("userData");
  return path.join(appRoot, "runtime");
}

function autoStartLabel() {
  if (IS_MAC) return "开机自启（登录项）";
  if (IS_WIN) return "开机自启（计划任务）";
  return "开机自启（登录项）";
}

// npm start 用的 Electron 可执行文件；打包态由系统启动 .app / .exe，不走这里。
function electronBinary(appRoot) {
  const candidates = IS_MAC
    ? [path.join(appRoot, "node_modules", "electron", "dist", "Electron.app", "Contents", "MacOS", "Electron")]
    : IS_WIN
      ? [path.join(appRoot, "node_modules", "electron", "dist", "electron.exe")]
      : [path.join(appRoot, "node_modules", "electron", "dist", "electron")];
  for (const p of candidates) if (fs.existsSync(p)) return p;
  try {
    // require("electron") 在普通 Node 进程里返回可执行文件路径
    const p = require(path.join(appRoot, "node_modules", "electron"));
    if (typeof p === "string" && fs.existsSync(p)) return p;
  } catch { /* 未安装依赖时交给 check.js 报错 */ }
  return candidates[0];
}

// Windows 用登录触发的计划任务自启（不依赖终端前台进程）；macOS / Linux 用 LoginItem。
function getAutoStart() {
  if (!IS_WIN) return app.getLoginItemSettings().openAtLogin;
  try {
    const out = execFileSync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-Command",
      `if (Get-ScheduledTask -TaskName '${AUTO_TASK}' -ErrorAction SilentlyContinue) { 'ON' } else { 'OFF' }`
    ], { encoding: "utf8", windowsHide: true, timeout: 8000 });
    return String(out).trim() === "ON";
  } catch { return false; }
}

function setAutoStart(enabled) {
  if (!IS_WIN) { app.setLoginItemSettings({ openAtLogin: enabled }); return; }
  const script = path.join(__dirname, "..", "scripts", "install-autostart.ps1");
  const project = path.join(__dirname, "..");
  try {
    if (enabled) {
      execFileSync("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
        "-File", script, "-ProjectDir", project
      ], { windowsHide: true, timeout: 25000 });
    } else {
      execFileSync("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-Command",
        `Unregister-ScheduledTask -TaskName '${AUTO_TASK}' -Confirm:$false`
      ], { windowsHide: true, timeout: 12000 });
    }
  } catch (e) {
    console.log(`[autostart] ${enabled ? "register" : "unregister"} failed: ${e.message}`);
  }
}

function screenshotSupported() {
  // 双平台统一走主进程的 app:capture（win.capturePage），无需外部命令
  return true;
}

function screenshotCommand() {
  // 保留接口占位；实际取证由 app:capture IPC 完成（跨平台一致）
  return null;
}

module.exports = {
  IS_MAC,
  IS_WIN,
  IS_LINUX,
  alwaysOnTopLevel,
  trayIconPath,
  trayImage,
  windowSize,
  userDataPath,
  autoStartLabel,
  electronBinary,
  screenshotSupported,
  screenshotCommand,
  getAutoStart,
  setAutoStart
};
