// wt-done.js — 只读同步工作台「微信待办」的完成态，零外部依赖。
//
// 背景：工作台 app/workbench.html 把勾选完成的待办 id 记在浏览器 localStorage
//   key = wb_office3_wt_done (origin http://127.0.0.1:8900)，
//   渲染时 open = items.filter(x => !done[x.id])。
// /api/todos 返回的是全量 29 条（build_todos 明确注释「完成态由前端 localStorage 覆盖，不在后端维护」），
// 所以桌宠若直接读全量就会把已处理的历史待办也放进待办栏。
//
// 本模块只读 Chrome/Edge 的 Local Storage/leveldb，不改工作台任何文件、不发网络请求：
//   .ldb (SSTable): footer -> index block -> data blocks -> 前缀共享 entries
//   .log (WAL)    : record -> WriteBatch -> PUT/DELETE
// 自带 snappy 解压与 varint 解析，避免引入 plyvel/snappy 等原生依赖。
// 任何异常都降级为「沿用上次成功结果」，绝不阻塞桌宠。
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");

const KEY = "wb_office3_wt_done";
const DEFAULT_ORIGIN = "http://127.0.0.1:8900";
const KEY_BUF = Buffer.from(KEY, "utf8");
let origins = [Buffer.from(DEFAULT_ORIGIN, "utf8")];
const MAGIC = Buffer.from("57fb808b247547db", "hex");

let cache = {};
let cacheStamp = 0;       // 上次成功解析所用文件的 mtimeMs
let cacheFile = "";
let cachePath = "";
let extraRoots = [];

// 工作台地址可配置（workbench.js），localStorage 的 key 里带 origin，跟着一起换。
function setOrigins(list) {
  const arr = (Array.isArray(list) ? list : [list]).filter(Boolean).map((s) => {
    try { return new URL(String(s)).origin; } catch { return String(s); }
  });
  origins = [...new Set([...arr, DEFAULT_ORIGIN])].map((s) => Buffer.from(s, "utf8"));
  return origins.map((b) => b.toString());
}

// 浏览器 User Data 根目录可显式指定（macOS 上尤其有用），不指定时按平台自动探测。
function setUserDataRoots(list) {
  extraRoots = Array.isArray(list) ? list.filter((s) => typeof s === "string" && s) : [];
}

function varint(b, i) {
  let n = 0, s = 0;
  while (i < b.length) {
    const x = b[i++];
    n += (x & 0x7f) * Math.pow(2, s);
    s += 7;
    if (!(x & 0x80)) return [n, i];
    if (s > 63) break;
  }
  return [0, i];
}

function snappy(b) {
  const [n] = varint(b, 0);
  let i = varint(b, 0)[1];
  const out = [];
  while (i < b.length) {
    const t = b[i++], k = t & 3;
    if (k === 0) {
      let ln = t >> 2;
      if (ln < 60) ln += 1;
      else {
        const nb = ln - 59;
        ln = 1;
        for (let j = 0; j < nb; j++) ln += b[i + j] * Math.pow(256, j);
        i += nb;
      }
      for (let j = 0; j < ln && i < b.length; j++) out.push(b[i++]);
    } else {
      let ln, off;
      if (k === 1) { ln = 4 + ((t >> 2) & 7); off = ((t >> 5) << 8) | b[i++]; }
      else if (k === 2) { ln = 1 + (t >> 2); off = b[i] | (b[i + 1] << 8); i += 2; }
      else { ln = 1 + (t >> 2); off = (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; i += 4; }
      if (off <= 0 || off > out.length) return Buffer.alloc(0);
      for (let j = 0; j < ln; j++) out.push(out[out.length - off]);
    }
  }
  return Buffer.from(out.slice(0, n));
}

// LevelDB block：entries(shared, nonshared, vlen, keysuffix, value) + restart array + num_restarts
function blockEntries(body) {
  if (body.length < 4) return [];
  const num = body.readUInt32LE(body.length - 4);
  const end = body.length - 4 - 4 * num;
  if (end <= 0 || end > body.length) return [];
  const out = [];
  let i = 0, prev = Buffer.alloc(0);
  while (i < end - 3) {
    const [sh, i0] = varint(body, i);
    const [ns, i1] = varint(body, i0);
    const [vl, i2] = varint(body, i1);
    if (!ns || i2 + ns + vl > end) break;
    const key = Buffer.concat([prev.slice(0, sh), body.slice(i2, i2 + ns)]);
    const val = body.slice(i2 + ns, i2 + ns + vl);
    out.push([key, val]);
    prev = key;
    i = i2 + ns + vl;
  }
  return out;
}

function isTarget(key) {
  return origins.some((o) => key.includes(o)) && key.includes(KEY_BUF);
}
// Chrome localStorage value：\x01 = Latin1/UTF-8，\x00 = UTF-16LE
function decodeValue(v) {
  if (!v.length) return null;
  const raw = v[0] === 0
    ? Buffer.from(v.slice(1).toString("utf16le"), "utf8")
    : v.slice(v[0] === 1 ? 1 : 0);
  const s = raw.toString("utf8").trim();
  if (s[0] !== "{") return null;
  try {
    const o = JSON.parse(s);
    return o && typeof o === "object" ? o : null;
  } catch { return null; }
}

function readLdb(b) {
  if (b.length < 48 || !b.slice(-8).equals(MAGIC)) return null;
  const ft = b.slice(-48);
  let i = 0;
  i = varint(ft, i)[1]; i = varint(ft, i)[1];          // metaindex handle
  const [io, i2] = varint(ft, i);
  const [isz] = varint(ft, i2);
  if (!isz || io + isz + 5 > b.length) return null;
  const comp = b[io + isz];
  const ibody = comp === 1 ? snappy(b.slice(io, io + isz)) : b.slice(io, io + isz);
  let found = null;
  for (const [, v] of blockEntries(ibody)) {
    const [o, j] = varint(v, 0);
    const [sz] = varint(v, j);
    if (!sz || o + sz + 1 > b.length) continue;
    const c = b[o + sz];
    const body = c === 1 ? snappy(b.slice(o, o + sz)) : b.slice(o, o + sz);
    for (const [key, val] of blockEntries(body)) {
      if (!isTarget(key)) continue;
      const m = decodeValue(val);
      if (m) found = m;      // 同一文件内取最后一次出现的完整值
    }
  }
  return found;
}

// WAL：32KB block，record = crc(4) + len(2,LE) + type(1) + payload
function readLog(b) {
  let batch = Buffer.alloc(0), found = null;
  const BLOCK = 32768;
  for (let off = 0; off + 7 <= b.length; ) {
    const inBlock = off % BLOCK;
    if (BLOCK - inBlock < 7) { off += BLOCK - inBlock; batch = Buffer.alloc(0); continue; }
    const len = b.readUInt16LE(off + 4);
    const type = b[off + 6];
    const payload = b.slice(off + 7, Math.min(off + 7 + len, b.length));
    if (type === 1) batch = payload;
    else if (type === 2) batch = payload;
    else if (type === 3) batch = Buffer.concat([batch, payload]);
    else if (type === 4) batch = Buffer.concat([batch, payload]);
    else { batch = Buffer.alloc(0); off += 7 + len; continue; }
    off += 7 + len;
    if (type === 1 || type === 4) {
      const r = parseBatch(batch);
      if (r) found = r;
      batch = Buffer.alloc(0);
    }
  }
  return found;
}
// WriteBatch：seq(8) + count(4) + [ type(1) + varint keylen + key + (PUT: varint vallen + value) ]
function parseBatch(b) {
  if (b.length < 12) return null;
  const count = b.readUInt32LE(8);
  let i = 12, found = null;
  for (let c = 0; c < count && i < b.length; c++) {
    const t = b[i++];
    const [kl, i0] = varint(b, i);
    const key = b.slice(i0, i0 + kl);
    i = i0 + kl;
    if (t === 1) {
      const [vl, i1] = varint(b, i);
      const val = b.slice(i1, i1 + vl);
      i = i1 + vl;
      if (isTarget(key)) { const m = decodeValue(val); if (m) found = m; }
    }
  }
  return found;
}

// 各平台浏览器 User Data 根目录。macOS 的 Chrome/Edge 在 ~/Library/Application Support 下，
// Windows 在 %LOCALAPPDATA%，Linux 在 ~/.config。可用环境变量或 setUserDataRoots() 覆盖。
function defaultRoots() {
  const home = os.homedir();
  if (process.platform === "darwin") {
    const sup = path.join(home, "Library", "Application Support");
    return [
      path.join(sup, "Microsoft Edge", "User Data"),
      path.join(sup, "Google", "Chrome", "User Data"),
      path.join(sup, "Google", "Chrome Canary", "User Data"),
      path.join(sup, "com.tencent.QQBrowser", "User Data")
    ];
  }
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    return [
      path.join(local, "Microsoft", "Edge", "User Data"),
      path.join(local, "Google", "Chrome", "User Data"),
      path.join(local, "Tencent", "QQBrowser", "User Data")
    ];
  }
  const cfg = path.join(home, ".config");
  return [path.join(cfg, "microsoft-edge"), path.join(cfg, "google-chrome"), path.join(cfg, "chromium")];
}

function leveldbDirs() {
  const envRoots = (process.env.BABATA_BROWSER_USER_DATA || "")
    .split(path.delimiter).map((s) => s.trim()).filter(Boolean);
  const roots = [...new Set([...extraRoots, ...envRoots, ...defaultRoots()])];
  const dirs = [];
  for (const root of roots) {
    let profiles;
    try { profiles = fs.readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const p of profiles) {
      if (!p.isDirectory()) continue;
      const d = path.join(root, p.name, "Local Storage", "leveldb");
      try { if (fs.statSync(d).isDirectory()) dirs.push(d); } catch {}
    }
    // 直接指定到 "Local Storage/leveldb" 的情况
    try { if (path.basename(root) === "leveldb" && fs.statSync(root).isDirectory()) dirs.push(root); } catch {}
  }
  return [...new Set(dirs)];
}

function candidateFiles() {
  const out = [];
  for (const d of leveldbDirs()) {
    let names;
    try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      if (!/\.(ldb|log)$/.test(n)) continue;
      const p = path.join(d, n);
      try {
        const s = fs.statSync(p);
        out.push({ p, m: s.mtimeMs, size: s.size });
      } catch {}
    }
  }
  return out.sort((a, b) => b.m - a.m);
}

function readDoneMap(runtimeDir) {
  cachePath = runtimeDir || cachePath;
  // 启动先载入上次成功结果，浏览器临时锁文件时仍保持同步状态
  if (!Object.keys(cache).length && cachePath) {
    try { cache = JSON.parse(fs.readFileSync(path.join(cachePath, "wt-done-cache.json"), "utf8")); } catch {}
  }
  const files = candidateFiles();
  if (!files.length) return cache;
  const newest = files[0].m;
  if (cacheStamp && newest <= cacheStamp && cacheFile && files.some((f) => f.p === cacheFile)) return cache;
  // 按 mtime 倒序：done map 每次整体覆盖写，最新含该 key 的文件即完整状态
  for (const f of files) {
    if (f.size > 64 * 1024 * 1024) continue;
    let b;
    try { b = fs.readFileSync(f.p); } catch { continue; }
    let m = null;
    try { m = f.p.endsWith(".log") ? readLog(b) : readLdb(b); } catch { continue; }
    if (m && Object.keys(m).length) {
      cache = m; cacheStamp = f.m; cacheFile = f.p;
      if (cachePath) {
        try { fs.writeFileSync(path.join(cachePath, "wt-done-cache.json"), JSON.stringify(m), "utf8"); } catch {}
      }
      return cache;
    }
  }
  cacheStamp = newest;   // 本次已扫过，没有更新就不再重复解析
  return cache;
}

module.exports = { readDoneMap, setOrigins, setUserDataRoots, KEY, DEFAULT_ORIGIN };
