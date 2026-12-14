// renderer.js — 帧动画引擎 + 状态机 + 气泡 + 拖拽 + 多形象 + 指针环视。零框架。
// 逐帧动画采用硬切（参考 Codex 宠物 v2 契约：确定性播放、无淡入淡出、无整只旋转伪造方向）。
(() => {
  const cfgUrl = new URL("./config.json", location.href);
  const imgA = document.getElementById("frameA");
  const imgB = document.getElementById("frameB");
  const petEl = document.getElementById("pet");
  const bubbleEl = document.getElementById("bubble");
  let showLayer = imgA, hideLayer = imgB;

  let config = null;
  let character = null;
  const frames = {};      // state -> [Image...]
  const lookFrames = [];  // 16 方向环视帧
  const lines = {};       // state -> [string...]
  let state = "idle";
  let frameIdx = 0;
  let lastFrameAt = 0;
  let walkRemain = 0;
  let sleepSince = 0;
  let lastBubbleAt = 0;
  let lastExpressionAt = 0;
  let sleepEnteredAt = 0;
  let quiet = false;
  let walkDir = 1;
  let lookIndex = -2, lookShown = false, lookTimer = null;
  const reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // ---------- 增量：解压玩法（吐槽库 / 配置 / 反馈辅助） ----------
  const QUIP_CATS = ["idle", "poke_head", "poke_body", "poke_wing", "combo", "shake",
    "fortune", "break", "alu", "overdue", "startle", "gaze", "land", "expression"];
  const quips = {};
  let fun = { sound: true, volume: 0.35, fun: true, quipOnReminder: true,
    autoPose: true, poseIntervalMinSec: 12, poseIntervalMaxSec: 28 };
  let quietAuto = false;   // 静默时段 / 免打扰（与 assistant.js 同口径）
  let comboCount = 0, lastClickAt = 0;
  let lastShakeAt = 0, lastTrailAt = 0, lastVel = null;
  let petTimer = null, hoverSince = 0;
  let gazeSince = 0, lastGazeAt = 0, lastStartleAt = 0, lastLookAt = 0;
  let lastWheelAt = 0;
  let bubbleLockUntil = 0;   // 玩法文案保护期：状态回落时的自动台词不覆盖刚弹出的吐槽/签文
  const BASE_EXPR_CYCLE = ["greet", "interact", "sleep", "idle"];
  // 姿态状态由形象包的 animations.pose 标记推导：灵霜包没有姿态时自动剔除，不影响原有循环
  let EXPR_CYCLE = BASE_EXPR_CYCLE;
  let POSE_STATES = [];

  async function loadQuips() {
    const pack = `../../assets/quips/${character.id}`;
    for (const c of QUIP_CATS) {
      try {
        const res = await fetch(new URL(`${pack}/${c}.txt`, location.href));
        if (res.ok) quips[c] = (await res.text()).split("\n").map(s => s.trim()).filter(Boolean);
      } catch { /* 缺一类不影响其它玩法 */ }
    }
  }
  function applyFun(f) {
    if (!f) return;
    fun = { ...fun, ...f };
    applyAudio();
    scheduleAutoPose();   // 开关/间隔变更后立刻按新配置重排下一次轮换
  }
  function applyAudio() {
    if (window.__sfx) {
      window.__sfx.setVoice(character ? character.id : "babata");
      window.__sfx.setVolume(fun.volume);
      window.__sfx.setEnabled(!!fun.sound && !quiet && !quietAuto);
    }
    if (window.__fx) window.__fx.setEnabled(!!fun.fun && !quiet);
  }
  function playSfx(name, arg) {
    if (fun.sound && !quiet && !quietAuto && window.__sfx) window.__sfx.play(name, arg);
  }
  function doFx(name, arg) {
    if (fun.fun && !quiet && window.__fx && typeof window.__fx[name] === "function") window.__fx[name](arg);
  }
  function qpick(cat) {
    const a = quips[cat];
    return a && a.length ? a[(Math.random() * a.length) | 0] : "";
  }
  function quipBubble(cat, ms) {
    const t = qpick(cat);
    if (t && !quiet) {
      bubbleLockUntil = performance.now() + (ms || 3000);
      showBubble(t, ms || 3000);
    }
  }
  function squash(y, ms) {
    if (!petEl || pressing) return;
    petEl.style.transition = `transform ${ms || 140}ms ease`;
    petEl.style.transform = `scale(0.6) scaleY(0.92) translateY(${y || 3}px)`;
    setTimeout(() => { if (petEl && !pressing) petEl.style.transform = ""; }, (ms || 140) + 40);
  }
  function glide(v) {
    if (!v || Math.hypot(v.x, v.y) < 3 || !fun.fun || quiet) return;
    let vx = v.x * 0.55, vy = v.y * 0.55, n = 0;
    const step = () => {
      if (n++ > 14 || pressing) return;
      vx *= 0.82; vy *= 0.82;
      if (Math.hypot(vx, vy) < 0.6) return;
      window.petAPI.moveBy(vx, vy);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function drawFortune() {
    if (!fun.fun || quiet || quietAuto) return;
    const raw = qpick("fortune");
    if (!raw) return;
    const [rank, text] = raw.split("|");
    doFx("fortune", rank || "上上签");
    playSfx("chime");
    bubbleLockUntil = performance.now() + 5200;
    setState("greet");
    showBubble(`今日摸鱼签｜${text || raw}`, 5200);
  }

  // ---------- 素材加载与 G1 运行时校验 ----------
  async function loadAll() {
    const states = Object.keys(config.animations);
    const report = {};
    let ok = true;
    const cw = character.canvas.width, ch = character.canvas.height;
    const pack = `../../assets/characters/${character.id}`;
    for (const st of states) {
      const list = [];
      let i = 0;
      while (true) {
        const url = new URL(`${pack}/pet/${st}/frame_${String(i).padStart(3, "0")}.png`, location.href);
        try {
          const img = await loadImage(url.href);
          if (!img.naturalWidth || img.naturalWidth <= 0) throw new Error("naturalWidth=0");
          if (img.naturalWidth !== cw || img.naturalHeight !== ch) {
            throw new Error(`size ${img.naturalWidth}x${img.naturalHeight}!=${cw}x${ch}`);
          }
          list.push(img);
          i++;
          if (i > 64) break;
        } catch { break; }
      }
      if (list.length === 0) {
        const fb = await loadImage(new URL("../../assets/fallback/pet.svg", location.href).href);
        list.push(fb);
        ok = false;
        report[st] = "fallback";
      } else {
        report[st] = list.length;
      }
      frames[st] = list;
    }
    const lang = (config && config.language) || "zh";
    const bubbleSuffix = lang === "en" ? "_en" : "";
    for (const st of states) {
      try {
        const res = await fetch(new URL(`${pack}/bubbles/${st}${bubbleSuffix}.txt`, location.href));
        if (res.ok) lines[st] = (await res.text()).split("\n").map(s => s.trim()).filter(Boolean);
      } catch { /* 无台词也可运行 */ }
    }
    // 16 方向环视帧（灵霜为真实眼球/头部方向帧；巴巴塔为姿态归并帧）
    const nLook = (character.look && character.look.frames) || 0;
    if (character.look && character.look.mode === "frames") {
      for (let i = 0; i < nLook; i++) {
        try { lookFrames.push(await loadImage(new URL(`${pack}/look/frame_${String(i).padStart(3, "0")}.png`, location.href).href)); }
        catch { break; }
      }
    }
    await loadQuips();
    if (ok) window.petAPI.rendererReady({ frames: report, character: character.id, look: lookFrames.length, configVersion: config.version });
    else window.petAPI.rendererError({ frames: report, reason: "some states missing, fallback engaged" });
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("load fail"));
      img.src = url;
    });
  }

  // ---------- 硬切帧（无 crossfade） ----------
  function showFrame(img) {
    if (!img) return;
    if (showLayer.src === img.src) return;
    showLayer.src = img.src;
    showLayer.style.opacity = 1;
    hideLayer.style.opacity = 0;
    hideLayer.classList.add("hidden");
  }

  // ---------- 状态机 ----------
  function setState(next) {
    const spec = config.animations[next];
    if (!spec) return;
    if (state !== next) {
      state = next;
      frameIdx = 0;
      lastFrameAt = 0;
      lookShown = false;
      if (petEl) petEl.style.transform = "";
      if (next === "walk") walkRemain = 2000 + Math.random() * 3000;
      if (next === "idle") sleepSince = performance.now();
      if (next === "sleep") { sleepEnteredAt = performance.now(); if (performance.now() >= bubbleLockUntil) showBubble("Zzz…"); }
      else if (lines[next] && lines[next].length && performance.now() >= bubbleLockUntil) showBubble(pick(lines[next]));
    }
  }

  const PRIORITY = { greet: 4, interact: 4, drop: 3, drag: 2, walk: 1, idle: 0, sleep: -1 };
  function canInterrupt(cur, next) {
    if (cur === next) return true;
    // 姿态优先级与 drag 同级：能被 drop / greet / interact 打断，拖动也能正常接管，
    // 但不会被 idle / walk 的低频行为冲掉，保证"切换后看得清"。
    return (PRIORITY[next] ?? 0) >= (PRIORITY[cur] ?? 2);
  }

  function tick(now) {
    const spec = config.animations[state];
    const interval = 1000 / (spec.fps || 4);
    // 静态状态：只在进入状态时显示第一帧，之后绝不换帧
    if (spec.static) {
      if (lastFrameAt === 0) { lastFrameAt = now; showFrame(frames[state][0]); }
    } else if (now - lastFrameAt >= interval) {
      lastFrameAt = now;
      showFrame(frames[state][frameIdx]);
      frameIdx++;
      if (frameIdx >= frames[state].length) {
        if (spec.loop) frameIdx = 0;
        else setState(spec.next || "idle");
      }
    }

    const behaviors = config.behaviors || {};
    if (state === "walk") {
      const speed = (config.animations.walk.moveSpeed || 60) / (1000 / 16);
      window.petAPI.moveBy(walkDir * speed, 0);
      walkRemain -= 16;
      if (fun.fun && Math.random() < 0.12) doFx("walkTrail");
      maybeBounce().then((hit) => { if (hit) walkDir *= -1; });
      if (walkRemain <= 0) setState("idle");
    }
    if (state === "idle" && behaviors.idleTimeoutSec) {
      if (now - sleepSince > behaviors.idleTimeoutSec * 1000) setState("sleep");
    }
    if (state === "sleep" && behaviors.sleepAutoWakeSec) {
      if (now - sleepEnteredAt > behaviors.sleepAutoWakeSec * 1000) setState("idle");
    }
    const idleBubbleMs = (behaviors.idleBubbleSec ?? 8) * 1000;
    if (state === "idle" && !quiet && idleBubbleMs > 0 && now - lastBubbleAt > idleBubbleMs && lines.idle && lines.idle.length) {
      showBubble(pick(lines.idle));
      lastBubbleAt = now;
    }
    // 低频表情动作：静态待机也偶尔抬手/眨眼一次，短促且不循环
    const exprMs = (behaviors.expressionIntervalSec ?? 38) * 1000;
    if (state === "idle" && !quiet && exprMs > 0 && now - lastExpressionAt > exprMs) {
      lastExpressionAt = now;
      const pool = fun.fun ? ["greet", "interact", "greet"] : ["greet"];
      const st = pool[(Math.random() * pool.length) | 0];
      setState(st);
      if (fun.fun) {
        doFx(st === "interact" ? "poke" : "pet", st === "interact" ? "body" : undefined);
        playSfx(st === "interact" ? "poke" : "sparkle", 1);
        const q = qpick("expression");
        if (q) showBubble(q, 2600);
      }
    }
    // 长时间凝视：同一环视方向持续 4s 触发一次得意反应（低频、不循环）
    if (fun.fun && state === "idle" && !quiet && !quietAuto) {
      if (lookIndex >= 0) { if (!gazeSince) gazeSince = now; }
      else gazeSince = 0;
      if (gazeSince && now - gazeSince > 4000 && now - lastGazeAt > 20000) {
        lastGazeAt = now;
        doFx("pet"); playSfx("pop"); quipBubble("gaze", 2800);
      }
    }
    if (state === "idle" && !reducedMotion && behaviors.walkProbPerMinute) {
      if (Math.random() < behaviors.walkProbPerMinute / (60 * 1000 / 16)) setState("walk");
    }
    scheduleTick();
  }

  async function maybeBounce() {
    const { win, work } = await window.petAPI.getMoveBounds();
    const hitLeft = win.x <= work.x + 2;
    const hitRight = win.x + win.width >= work.x + work.width - 2;
    return (walkDir < 0 && hitLeft) || (walkDir > 0 && hitRight);
  }

  // ---------- 指针 16 方向环视 ----------
  function restoreBase() {
    if (!lookShown) return;
    lookShown = false;
    if (frames[state] && frames[state][0]) showFrame(frames[state][0]);
  }
  if (window.petAPI.onLookDirection) {
    window.petAPI.onLookDirection((d) => {
      const idx = d && typeof d.index === "number" ? d.index : -1;
      if (idx === lookIndex) return;
      const prev = lookIndex;
      const now = performance.now();
      // 光标快速掠过：方向在 260ms 内跳变 ≥4 档 → 惊吓反应（6s 冷却）
      if (fun.fun && !quiet && !quietAuto && state === "idle" && idx >= 0 && prev >= 0
          && lastLookAt && now - lastLookAt < 260 && Math.abs(idx - prev) >= 4
          && now - lastStartleAt > 6000) {
        lastStartleAt = now;
        doFx("startle"); playSfx("startle"); quipBubble("startle", 2600);
      }
      lastLookAt = now;
      lookIndex = idx;
      clearTimeout(lookTimer);
      if (idx < 0 || !lookFrames.length) { restoreBase(); return; }
      if (state !== "idle" && state !== "sleep") return;
      const img = lookFrames[idx] || lookFrames[0];
      if (img) { showFrame(img); lookShown = true; }
      lookTimer = setTimeout(restoreBase, 2600);
    });
  }

  // ---------- 气泡 ----------
  let bubbleTimer = null;
  const usedLines = [];
  function pick(arr) {
    if (usedLines.length >= arr.length) usedLines.length = 0;
    let idx;
    do { idx = Math.floor(Math.random() * arr.length); } while (usedLines.includes(idx) && arr.length > 1);
    usedLines.push(idx);
    return arr[idx];
  }
  function showBubble(text, ms, card) {
    if (!config || !config.bubble || !config.bubble.enabled) return;
    bubbleEl.textContent = text;
    bubbleEl.classList.toggle("card", !!card);
    bubbleEl.classList.add("show");
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubbleEl.classList.remove("show"), ms || config.bubble.showMs || 2500);
  }

  // ---------- 拖拽与点击（focusable:false 下走 ipc 移窗） ----------
  let pressing = false, moved = false, lastPos = null;
  let pressOriginInside = true;   // 按下点是否严格落在轮廓内（决定单击能否打开面板）
  const DRAG_THRESHOLD = 4;
  let clickCycle = 0;

  document.addEventListener("mousedown", (e) => {
    const strict = hitPet(e);
    if (outlineHit && !strict && !hitPetNear(e)) return;   // 只认形象轮廓，空白大框不响应
    pressOriginInside = strict;
    pressing = true; moved = false; lastPos = { x: e.screenX, y: e.screenY };
    if (petEl) petEl.classList.add("pressed");
  });
  window.addEventListener("mousemove", (e) => {
    if (!pressing) return;
    const dx = e.screenX - lastPos.x, dy = e.screenY - lastPos.y;
    if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      moved = true;
      if (canInterrupt(state, "drag")) setState("drag");
      document.body.classList.add("dragging");
    }
    if (moved) {
      window.petAPI.moveBy(dx, dy);
      // 甩飞 / 星轨拖尾：只加反馈，不改 dragMode 分流与硬切帧逻辑
      const sp = Math.hypot(dx, dy);
      const now = performance.now();
      if (fun.fun && !quiet) {
        if (sp > 26 && now - lastShakeAt > 900) {
          lastShakeAt = now;
          doFx("shake"); playSfx("shake"); quipBubble("shake", 2600);
        }
        if (sp > 8 && now - lastTrailAt > 60 && window.__fx) {
          lastTrailAt = now;
          window.__fx.trail(window.innerWidth * 0.5, window.innerHeight * 0.66, "star");
        }
      }
      lastVel = { x: dx, y: dy };
      // 无连续飞行帧的形象：固定一张飞行姿态 + 克制的平滑倾斜，不切帧、不淡入淡出
      if (character && character.dragMode === "tilt" && petEl) {
        const tilt = Math.max(-7, Math.min(7, dx * 0.4));
        petEl.style.transform = `scale(0.6) rotate(${tilt}deg)`;
        const want = dx >= 0 ? frames.drag[1] : frames.drag[0];
        if (want) showFrame(want);
      }
      lastPos = { x: e.screenX, y: e.screenY };
    }
  });
  window.addEventListener("mouseup", async () => {
    if (!pressing) return;
    pressing = false;
    if (petEl) { petEl.classList.remove("pressed"); petEl.style.transform = ""; }
    document.body.classList.remove("dragging");
    if (moved) {
      setState("drop");
      if (fun.fun && !quiet) {
        doFx("land"); playSfx("bounce");
        // 落地弹两下（仅 CSS transform，不切帧）
        if (petEl) {
          petEl.style.transition = "transform 150ms ease";
          petEl.style.transform = "scale(0.6) translateY(-6px)";
          setTimeout(() => { if (petEl && !pressing) petEl.style.transform = "scale(0.6) translateY(2px)"; }, 150);
          setTimeout(() => { if (petEl && !pressing) petEl.style.transform = ""; }, 310);
        }
        glide(lastVel);
      }
      lastVel = null;
    } else {
      // 从发光羽缘（放宽区）按下但没有拖动时，只当作空按：不弹面板、不计连击，
      // 保证"单击只认轮廓"的既有语义不被拖动容差破坏。
      if (!pressOriginInside) return;
      const now = performance.now();
      comboCount = (now - lastClickAt < 900) ? comboCount + 1 : 1;
      lastClickAt = now;
      playSfx("pop");
      if (fun.fun && comboCount >= 3 && !quiet) {
        doFx("combo", comboCount);
        playSfx("sparkle", comboCount);
        quipBubble("combo", 2800);
      }
      setTimeout(async () => {
        if (state === "drag" || state === "drop") return;
        window.petAPI.openPanel();
        const isSleep = state === "sleep";
        if (isSleep) setState("greet");
        else if (canInterrupt(state, "interact") && frames.interact) {
          setState("interact");
          const arr = lines.interact || lines.idle || [];
          if (arr.length && performance.now() >= bubbleLockUntil) showBubble(arr[clickCycle++ % arr.length]);
        } else if (lines.idle) showBubble(pick(lines.idle));
      }, 250);
    }
  });
  // 双击循环表情（玩法关闭时回退原 sleep/greet 二元行为）
  document.addEventListener("dblclick", (e) => {
    if (outlineHit && !hitPet(e)) return;
    if (!fun.fun) { setState(state === "sleep" ? "greet" : "sleep"); return; }
    const next = EXPR_CYCLE[(EXPR_CYCLE.indexOf(state) + 1) % EXPR_CYCLE.length];
    setState(next);
    if (next === "greet") { doFx("pet"); playSfx("sparkle", 1); }
    else if (next === "interact") { doFx("poke", "body"); playSfx("poke"); }
    else if (next === "sleep") { doFx("sleepy"); playSfx("snore"); }
    else { doFx("land"); playSfx("pop"); }
    if (next !== "idle") { const q = qpick("expression"); if (q && !quiet) showBubble(q, 2600); }
  });

  // 滚轮戳部位：上=头 / 中=翼 / 下=身，不改单击语义
  document.addEventListener("wheel", (e) => {
    if (outlineHit && !hitPet(e)) return;
    if (!fun.fun || quiet || quietAuto) return;
    const now = performance.now();
    if (now - lastWheelAt < 260) return;
    lastWheelAt = now;
    const r = showLayer.getBoundingClientRect();
    const rel = r.height ? (e.clientY - r.top) / r.height : 0.5;
    const zone = rel < 0.38 ? "head" : rel > 0.72 ? "body" : "wing";
    doFx("poke", zone);
    playSfx("poke");
    if (canInterrupt(state, "interact")) setState("interact");
    quipBubble("poke_" + zone, 2800);
    squash(2, 120);
    e.preventDefault();
  }, { passive: false });

  // ---------- 贴合轮廓的命中区（Alpha 掩码）+ 空白处穿透 ----------
  let outlineHit = false;
  let hovering = false;
  window.petAPI.getSettings().then((s) => {
    setOutlineHit(!!(s && s.clickThrough));
    if (s && s.quiet) quiet = true;
  });
  window.petAPI.onClickThroughChanged((on) => setOutlineHit(on));
  window.petAPI.onQuietChanged((on) => { quiet = on; applyAudio(); });
  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (outlineHit && !hitPet(e)) return;
    window.petAPI.contextMenu(e.screenX, e.screenY);
  });
  window.petAPI.onPetSleep(() => { setState(state === "sleep" ? "idle" : "sleep"); });

  // 姿态切换（托盘 / 右键菜单）：与其它状态一样走 setState + 硬切帧 + 该状态台词
  function applyPose(st) {
    if (!config || !config.animations[st]) return;
    restoreBase();
    bubbleLockUntil = 0;          // 切换姿态时台词必须立刻可见，不被抽签/吐槽保护期吞掉
    setState(st);
    if (st !== "idle" && lines[st] && lines[st].length) showBubble(pick(lines[st]), 3200);
    doFx(st === "idle" ? "land" : "pet");
    playSfx(st === "idle" ? "pop" : "sparkle", 1);
    scheduleAutoPose();           // 手动选定后重新计时，保证看够一个完整间隔
  }
  if (window.petAPI.onPose) window.petAPI.onPose(applyPose);

  // ---------- 姿态自动轮换（随机间隔，无需手动操作） ----------
  let poseTimer = null;
  // 只在"安静"状态里轮换：拖动/落地/走动/播报/互动期间绝不抢占，
  // 也不覆盖抽签/吐槽的文案保护期。
  function poseRotatable() {
    return POSE_STATES.length > 0 && !pressing && !document.body.classList.contains("dragging")
      && (state === "idle" || state === "sleep" || POSE_STATES.includes(state))
      && performance.now() >= bubbleLockUntil;
  }
  function rotatePose() {
    if (!fun.autoPose || !poseRotatable()) return false;
    const pool = POSE_STATES.filter((s) => s !== state);
    if (!pool.length) return false;
    const next = pool[(Math.random() * pool.length) | 0];
    restoreBase();
    // 免打扰时段只做静默姿态切换：借用台词保护期压住 setState 的自动台词
    if (quiet || quietAuto) bubbleLockUntil = performance.now() + 1500;
    setState(next);               // 与手动切换完全同一套：硬切帧 + 该姿态台词
    if (fun.fun && !quiet && !quietAuto) { doFx("pet"); playSfx("sparkle", 1); }
    return true;
  }
  function scheduleAutoPose() {
    clearTimeout(poseTimer);
    poseTimer = null;
    if (!fun.autoPose || !POSE_STATES.length) return;
    const min = Math.max(3, Number(fun.poseIntervalMinSec) || 12);
    const max = Math.max(min + 1, Number(fun.poseIntervalMaxSec) || 28);
    const ms = (min + Math.random() * (max - min)) * 1000;
    poseTimer = setTimeout(() => {
      rotatePose();
      scheduleAutoPose();         // 无论本次是否可轮换，都排下一次，避免定时器断链
    }, ms);
  }

  function setOutlineHit(on) {
    outlineHit = on;
    clearTimeout(petTimer);
    if (on) {
      hovering = false;
      hoverSince = 0;
      document.body.classList.remove("hovering");
      if (window.petAPI.setCursor) window.petAPI.setCursor(false);
      window.petAPI.applyClickThrough(true);   // 启动即为轮廓外穿透
    } else {
      hovering = true;
      hoverSince = performance.now();
      petTimer = setTimeout(petHead, 1200);
      document.body.classList.add("hovering");
      if (window.petAPI.setCursor) window.petAPI.setCursor(true);
      if (petEl) petEl.classList.remove("grab-hint");
      window.petAPI.applyClickThrough(false);
    }
  }
  // F1：光标在形象轮廓内停留 1.2s → 被摸头（下压回弹 + 星屑/爱心 + 软音效）
  function petHead() {
    if (!fun.fun || quiet || quietAuto || pressing || !hovering) return;
    if (state === "drag" || state === "drop" || state === "walk") return;
    doFx("pet"); playSfx("pop");
    squash(3, 140);
    quipBubble("poke_head", 2800);
  }
  document.addEventListener("mousemove", (e) => {
    if (pressing) return;
    const on = outlineHit ? hitPet(e) : true;
    if (on === hovering) return;          // 只在跨轮廓边界时发 IPC，避免刷屏
    hovering = on;
    document.body.classList.toggle("hovering", on);
    // 上报轮廓内光标状态：主进程保证窗口可点，透明窗口才会绘制 CSS 手型光标
    if (window.petAPI.setCursor) window.petAPI.setCursor(on);
    if (petEl) petEl.classList.toggle("grab-hint", on);
    if (outlineHit) window.petAPI.applyClickThrough(!on); // 轮廓外整窗穿透，贴合形象本身
    clearTimeout(petTimer);
    if (on) { hoverSince = performance.now(); petTimer = setTimeout(petHead, 1200); }
    else hoverSince = 0;
  });

  const MASK = 128;
  let maskData = null, maskSrc = "";
  function ensureMask() {
    if (!showLayer.complete || !showLayer.naturalWidth) return null;
    if (maskSrc === showLayer.src && maskData) return maskData;
    const c = document.createElement("canvas");
    c.width = c.height = MASK;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, MASK, MASK);
    ctx.drawImage(showLayer, 0, 0, MASK, MASK);
    maskData = ctx.getImageData(0, 0, MASK, MASK).data;
    maskSrc = showLayer.src;
    return maskData;
  }
  function hitPet(e) {
    const data = ensureMask();
    if (!data) return true;               // 首帧未就绪时保守放行，避免窗口锁死
    const r = showLayer.getBoundingClientRect();
    const cw = showLayer.naturalWidth, ch = showLayer.naturalHeight;
    // object-fit: contain 下的真实内容矩形（灵霜 192x208 与窗口比例不同）
    const scale = Math.min(r.width / cw, r.height / ch);
    const dw = cw * scale, dh = ch * scale;
    const ox = r.left + (r.width - dw) / 2, oy = r.top + (r.height - dh) / 2;
    const px = (e.clientX - ox) / scale, py = (e.clientY - oy) / scale;
    if (px < 0 || py < 0 || px >= cw || py >= ch) return false;
    const mx = Math.min(MASK - 1, Math.floor(px / cw * MASK));
    const my = Math.min(MASK - 1, Math.floor(py / ch * MASK));
    return data[(my * MASK + mx) * 4 + 3] > 40;   // 忽略半透明发光边缘，贴合轮廓
  }
  // 拖动发起容差：轮廓外一圈（约 10px）的发光羽缘也允许按下并拖动。
  // 只放宽 mousedown 的发起判定，悬停手型 / 单击面板 / 右键仍用上面的严格 hitPet，
  // 因此既解决"按在边缘拖不动"，又不退回大透明框可点的旧问题。
  function hitPetNear(e) {
    if (hitPet(e)) return true;
    for (const [ox, oy] of [[-10, 0], [10, 0], [0, -10], [0, 10], [-8, -8], [8, -8], [-8, 8], [8, 8]]) {
      if (hitPet({ clientX: e.clientX + ox, clientY: e.clientY + oy })) return true;
    }
    return false;
  }

  // ---------- 调度：静态/睡眠降频 ----------
  function scheduleTick() {
    const spec = config.animations[state];
    if (state === "sleep" || (spec && spec.static)) setTimeout(() => tick(performance.now()), 400);
    else requestAnimationFrame(tick);
  }

  // ---------- 启动 ----------
  Promise.all([
    fetch(cfgUrl).then(r => r.json()),
    window.petAPI.getCharacter ? window.petAPI.getCharacter() : Promise.resolve(null)
  ]).then(async ([c, char]) => {
    config = c;
    character = char || {
      id: "babata", canvas: { width: 512, height: 512 },
      look: { mode: "frames", frames: 16 }, dragMode: "frames", animations: {}
    };
    // 形象包可覆盖动画参数（帧率、静态与否）；带 pose 标记的状态即该形象的姿态动作
    for (const [st, patch] of Object.entries(character.animations || {})) {
      config.animations[st] = { ...(config.animations[st] || {}), ...patch };
    }
    POSE_STATES = Object.keys(config.animations).filter((st) => config.animations[st].pose);
    EXPR_CYCLE = [...BASE_EXPR_CYCLE.slice(0, 3), ...POSE_STATES, "idle"];
    lastExpressionAt = performance.now();
    await loadAll();
    if (window.petAPI.getFun) {
      window.petAPI.getFun().then((f) => { applyFun(f); quietAuto = !!f.quietNow; applyAudio(); });
      window.petAPI.onFunChanged(applyFun);
      window.petAPI.onFunQuiet((q) => { quietAuto = !!q; applyAudio(); scheduleAutoPose(); });
      window.petAPI.onFortune(drawFortune);
    } else applyAudio();
    setState("greet");
    scheduleAutoPose();           // 启动即排第一次随机间隔轮换
    scheduleTick();
    // 渲染端心跳：主进程 25s 未收到即判定输入通道卡死并自动重载（用户无感恢复拖动）
    if (window.petAPI.heartbeat) {
      window.petAPI.heartbeat();
      // window.__wbNoHeartbeat 仅供 watchdog 自愈取证时模拟"渲染端停止上报"
      setInterval(() => { try { if (!window.__wbNoHeartbeat) window.petAPI.heartbeat(); } catch {} }, 5000);
    }
    if (config.bubble && config.bubble.enabled && window.petAPI.markOnboarded) window.petAPI.markOnboarded();
  });

  // 工作助手层接口
  window.__pet = {
    bubble: (text, ms, card) => showBubble(text, ms, card),
    setState: (st) => { if (config && config.animations[st]) setState(st); },
    pose: (st) => applyPose(st),
    getPoses: () => POSE_STATES.slice(),
    rotatePose: () => rotatePose(),
    autoPose: () => ({ enabled: !!fun.autoPose, min: fun.poseIntervalMinSec, max: fun.poseIntervalMaxSec }),
    getState: () => state,
    quip: (cat, ms) => quipBubble(cat, ms),
    fx: (name, arg) => doFx(name, arg),
    sfx: (name, arg) => playSfx(name, arg)
  };
})();
