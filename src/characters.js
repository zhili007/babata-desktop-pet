// characters.js — 形象包注册表与当前形象持久化。
// 只读 assets/characters/*/character.json；当前选择写 runtime/character.json。
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "assets", "characters");
const STATE_FILE = "character.json";

function list() {
  const out = [];
  try {
    for (const d of fs.readdirSync(ROOT, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      try {
        const c = JSON.parse(fs.readFileSync(path.join(ROOT, d.name, "character.json"), "utf8"));
        out.push({
          id: c.id,
          displayName: c.displayName || c.id,
          description: c.description || "",
          canvas: c.canvas || { width: 512, height: 512 },
          dragMode: c.dragMode || "frames",
          look: c.look || { mode: "frames", frames: 16 },
          animations: c.animations || {},
          poses: c.poses || []
        });
      } catch { /* 跳过不合法的包 */ }
    }
  } catch { /* 目录不存在时返回空 */ }
  return out;
}

function get(stateDir, id) {
  const all = list();
  let cur = null;
  try { cur = JSON.parse(fs.readFileSync(path.join(stateDir, STATE_FILE), "utf8")).id; } catch { /* 首次运行 */ }
  return all.find((c) => c.id === (id || cur)) || all[0] || null;
}

function set(stateDir, id) {
  const c = list().find((x) => x.id === id);
  if (!c) return null;
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, STATE_FILE), JSON.stringify({ id }, "utf8"), "utf8");
  return c;
}

module.exports = { list, get, set };
