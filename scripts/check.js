#!/usr/bin/env node
// check.js — 零依赖结构自检：clone 后 / 打包前跑 `npm run check`。
// 校验素材帧、状态配置、许可证文档、JS 语法与本地待办模块的基本行为。
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (m) => { pass++; console.log("  PASS " + m); };
const bad = (m) => { fail++; console.log("  FAIL " + m); };
const exists = (p) => fs.existsSync(path.join(ROOT, p));
const check = (m, cond) => (cond ? ok(m) : bad(m));

function pngSize(p) {
  const b = fs.readFileSync(p);
  if (b.length < 24 || b.toString("ascii", 1, 4) !== "PNG") return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

console.log("[1/6] 必备文件");
for (const f of ["package.json", "package-lock.json", "src/main.js", "src/preload.js",
  "src/platform.js", "src/assistant.js", "src/workbench.js", "src/todos.js", "src/wt-done.js",
  "src/assistant-config.json", "src/renderer/index.html", "src/renderer/renderer.js",
  "src/renderer/config.json", "src/renderer/panel.html", "src/renderer/panel.js",
  "src/renderer/fonts/MaShanZheng-Regular.ttf", "assets/fallback/pet.svg",
  "assets/tray/tray.png", "assets/tray/trayTemplate.png",
  "scripts/start.js", "scripts/install-autostart.ps1", "electron-builder.config.js",
  "LICENSE", "NOTICE.md", "README.md", "CHANGELOG.md", "CONTRIBUTING.md",
  "docs/INSTALL-USE.md", "docs/FAQ.md", "docs/ARCHITECTURE.md",
  "config/workbench.example.json", ".gitignore", ".gitattributes"]) {
  check(f, exists(f));
}

console.log("[2/6] 形象包与状态帧");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "src/renderer/config.json"), "utf8"));
const states = Object.keys(cfg.animations);
const charRoot = path.join(ROOT, "assets/characters");
let frameCount = 0;
for (const id of fs.readdirSync(charRoot)) {
  const cpath = path.join(charRoot, id, "character.json");
  if (!fs.existsSync(cpath)) continue;
  const c = JSON.parse(fs.readFileSync(cpath, "utf8"));
  check(`${id} character.json id 一致`, c.id === id);
  const expected = new Set(states.concat((c.poses || []).map((p) => p.state)));
  for (const st of expected) {
    const dir = path.join(charRoot, id, "pet", st);
    const f0 = path.join(dir, "frame_000.png");
    check(`${id}/${st} 有 frame_000.png`, fs.existsSync(f0));
    if (!fs.existsSync(f0)) continue;
    const sz = pngSize(f0);
    check(`${id}/${st} 尺寸 ${c.canvas.width}x${c.canvas.height}`,
      !!sz && sz.w === c.canvas.width && sz.h === c.canvas.height);
    frameCount += fs.readdirSync(dir).filter((f) => /^frame_\d+\.png$/.test(f)).length;
  }
  const look = (c.look && c.look.frames) || 0;
  if (look) {
    let n = 0;
    for (let i = 0; i < look; i++) if (fs.existsSync(path.join(charRoot, id, "look", `frame_${String(i).padStart(3, "0")}.png`))) n++;
    check(`${id} 环视帧 ${look} 帧齐全`, n === look);
    frameCount += n;
  }
  const bdir = path.join(charRoot, id, "bubbles");
  check(`${id} 台词文件存在`, fs.existsSync(path.join(bdir, "idle.txt")));
  const qdir = path.join(ROOT, "assets/quips", id);
  check(`${id} 吐槽库存在`, fs.existsSync(qdir) && fs.readdirSync(qdir).length >= 5);
}
check("帧资源总数 >= 90", frameCount >= 90);
console.log(`  (共 ${frameCount} 张 PNG 帧)`);

console.log("[3/6] JS 语法");
const jsFiles = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "runtime" || e.name === "release") continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".js")) jsFiles.push(p);
  }
})(path.join(ROOT, "src"));
for (const f of ["scripts/start.js", "scripts/check.js", "electron-builder.config.js"]) jsFiles.push(path.join(ROOT, f));
let syntaxFail = 0;
for (const f of jsFiles) {
  try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
  catch (e) { syntaxFail++; bad("语法 " + path.relative(ROOT, f) + ": " + String(e.stderr || e.message).slice(0, 160)); }
}
check(`${jsFiles.length} 个 JS 文件语法检查`, syntaxFail === 0);

console.log("[4/6] 配置一致性");
const acfg = JSON.parse(fs.readFileSync(path.join(ROOT, "src/assistant-config.json"), "utf8"));
const wb = JSON.parse(fs.readFileSync(path.join(ROOT, "config/workbench.example.json"), "utf8"));
check("assistant-config.apiBase 与示例工作台地址一致", acfg.apiBase === wb.apiBase);
check("必要调度字段齐全", ["todoRefreshMs", "todoRotateMs", "schedulerTickMs", "quietHours", "requestTimeoutMs"]
  .every((k) => k in acfg));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
check("package.json main 指向 src/main.js", pkg.main === "src/main.js");
check("package.json 许可证为 MIT", pkg.license === "MIT");

console.log("[5/6] 模块行为（纯 Node，不启 Electron）");
try {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "babata-check-"));
  const todos = require(path.join(ROOT, "src/todos.js"));
  todos.init(tmp);
  const a = todos.add({ title: "自检待办", due: "2026-12-31" });
  check("本地待办可新增", !!a.ok && !!a.item.id);
  let l = todos.list([{ id: "r1", title: "工作台待办" }], {});
  check("合并远程 + 本地共 2 条", l.items.length === 2);
  todos.markDone(a.item.id, [{ id: "r1", title: "工作台待办" }]);
  l = todos.list([{ id: "r1", title: "工作台待办" }], { r1: true });
  check("完成态过滤生效（只剩 0 条未完成、2 条已完成）", l.items.length === 0 && l.doneItems.length === 2);
  todos.undo(a.item.id);
  l = todos.list([{ id: "r1", title: "工作台待办" }], { r1: true });
  check("恢复待办生效", l.items.length === 1);
  const workbench = require(path.join(ROOT, "src/workbench.js"));
  workbench.init(tmp, { apiBase: "http://127.0.0.1:8900", requestTimeoutMs: 6000 });
  check("工作台默认地址正确", workbench.config().apiBase === "http://127.0.0.1:8900");
  workbench.setConfig({ apiBase: "http://localhost:9999/" });
  check("工作台地址可配置且去尾斜杠", workbench.endpoint("todos") === "http://localhost:9999/api/todos");
  const wt = require(path.join(ROOT, "src/wt-done.js"));
  check("wt-done 可按工作台地址切换 origin", wt.setOrigins(["http://localhost:9999"]).includes("http://localhost:9999"));
  fs.rmSync(tmp, { recursive: true, force: true });
} catch (e) { bad("模块行为异常: " + e.message); }

console.log("[6/6] 结论");
console.log(`  PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
