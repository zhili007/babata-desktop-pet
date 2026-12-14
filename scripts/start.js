// start.js — 清掉 ELECTRON_RUN_AS_NODE 后以 GUI 模式启动 Electron（跨平台，无 env 命令依赖）
// 可执行文件路径由平台层统一解析：
//   Windows : node_modules/electron/dist/electron.exe
//   macOS   : node_modules/electron/dist/Electron.app/Contents/MacOS/Electron
//   Linux   : node_modules/electron/dist/electron
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const project = path.join(__dirname, "..");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

function resolveElectron() {
  try {
    // platform.js 只 require electron 的 app/nativeImage，在普通 Node 进程里也可安全加载
    const platform = require(path.join(project, "src", "platform.js"));
    const p = platform.electronBinary(project);
    if (p && fs.existsSync(p)) return p;
  } catch { /* 退化到下面的直接探测 */ }
  const guess = process.platform === "darwin"
    ? path.join(project, "node_modules", "electron", "dist", "Electron.app", "Contents", "MacOS", "Electron")
    : path.join(project, "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");
  return guess;
}

const exe = resolveElectron();
if (!fs.existsSync(exe)) {
  console.error("[start] 未找到 Electron 可执行文件：" + exe);
  console.error("请先运行 npm install（国内网络可设置 ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/）");
  process.exit(1);
}

const child = spawn(exe, [project], { env, stdio: "inherit", windowsHide: false });
child.on("exit", (code) => process.exit(code == null ? 1 : code));
child.on("error", (e) => { console.error("[start] 启动失败：" + e.message); process.exit(1); });
