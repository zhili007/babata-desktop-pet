// fx.js — 透明 Canvas 粒子/飘字层。独立于帧动画与气泡，不影响现有 CSS 规则。
// 设计约束：短生命周期（<=1.2s）、reduced-motion 自动关闭、无外部依赖、无网络请求。
(() => {
  const canvas = document.getElementById("fx");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  let W = 0, H = 0, dpr = 1, raf = null, enabled = !reduced;
  const parts = [];
  const texts = [];

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener("resize", resize);

  const PALETTE = {
    star: ["#ffd60a", "#fff4b0", "#ff9f0a"],
    heart: ["#ff2d55", "#ff7a9c", "#ffb3c6"],
    sweat: ["#8fdcff", "#c9f0ff"],
    zzz: ["#b9d4ff", "#e3ecff"],
    confetti: ["#ff2d55", "#ff7a00", "#ffd60a", "#12d8fa", "#b06cff", "#5cff9d"],
    halo: ["#7ce8ff", "#b9f4ff"],
    coin: ["#ffd60a", "#ffb300", "#fff2a8"],
    arrow: ["#ff4d4f", "#5cff9d"]
  };

  function spawn(type, x, y, n, opt) {
    if (!enabled) return;
    const o = opt || {};
    const colors = PALETTE[type] || PALETTE.star;
    for (let i = 0; i < n; i++) {
      const a = o.angle != null ? o.angle + (Math.random() - 0.5) * (o.spread || 1.2)
                                : Math.random() * Math.PI * 2;
      const sp = (o.speed || 1) * (0.5 + Math.random());
      parts.push({
        type,
        x: x + (Math.random() - 0.5) * (o.jitter || 10),
        y: y + (Math.random() - 0.5) * (o.jitter || 10),
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - (o.lift || 0.5),
        g: o.gravity == null ? 0.035 : o.gravity,
        life: 0,
        max: o.life || 700 + Math.random() * 450,
        size: o.size || 2.5 + Math.random() * 2.5,
        color: colors[(Math.random() * colors.length) | 0],
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 0.18
      });
    }
    kick();
  }

  function floatText(text, x, y, opt) {
    if (!enabled) return;
    const o = opt || {};
    texts.push({
      text, x, y: y || H * 0.42,
      life: 0, max: o.life || 950,
      color: o.color || "#ff7a00",
      size: o.size || 20,
      drift: o.drift == null ? -0.35 : o.drift
    });
    kick();
  }

  function glyph(p, k) {
    const s = p.size * (1 - k * 0.45);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot + p.vr * k * 10);
    ctx.globalAlpha = 1 - k;
    ctx.fillStyle = p.color;
    switch (p.type) {
      case "star": {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 ? s * 0.38 : s;
          const a = i * Math.PI / 4;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath(); ctx.fill();
        break;
      }
      case "heart": {
        ctx.beginPath();
        ctx.moveTo(0, s * 0.35);
        ctx.bezierCurveTo(-s, -s * 0.35, -s * 0.5, -s, 0, -s * 0.45);
        ctx.bezierCurveTo(s * 0.5, -s, s, -s * 0.35, 0, s * 0.35);
        ctx.fill();
        break;
      }
      case "sweat": {
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 0.55, s * 0.9, 0, 0, 6.28);
        ctx.fill();
        break;
      }
      case "zzz": {
        ctx.font = `${Math.round(s * 3)}px "PetHand", cursive`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("z", 0, 0);
        break;
      }
      case "confetti": {
        ctx.fillRect(-s * 0.4, -s * 0.9, s * 0.8, s * 1.8);
        break;
      }
      case "halo": {
        ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1, s * 0.35);
        ctx.beginPath(); ctx.ellipse(0, 0, s * 3 * (1 + k), s * 1.2 * (1 + k), 0, 0, 6.28); ctx.stroke();
        break;
      }
      case "coin": {
        ctx.beginPath(); ctx.arc(0, 0, s, 0, 6.28); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, s * 0.6, 0, 6.28); ctx.stroke();
        break;
      }
      case "arrow": {
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.6); ctx.lineTo(s, -s * 0.2); ctx.lineTo(s * 0.38, -s * 0.2);
        ctx.lineTo(s * 0.38, s * 1.4); ctx.lineTo(-s * 0.38, s * 1.4);
        ctx.lineTo(-s * 0.38, -s * 0.2); ctx.lineTo(-s, -s * 0.2);
        ctx.closePath(); ctx.fill();
        break;
      }
      default: {
        ctx.beginPath(); ctx.arc(0, 0, s, 0, 6.28); ctx.fill();
      }
    }
    ctx.restore();
  }

  let last = 0;
  function frame(t) {
    const dt = last ? Math.min(48, t - last) : 16;
    last = t;
    ctx.clearRect(0, 0, W, H);
    let alive = false;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life >= p.max) { parts.splice(i, 1); continue; }
      alive = true;
      p.x += p.vx * dt / 16;
      p.y += p.vy * dt / 16;
      p.vy += p.g * dt / 16;
      p.vx *= 0.99;
      glyph(p, p.life / p.max);
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const q = texts[i];
      q.life += dt;
      if (q.life >= q.max) { texts.splice(i, 1); continue; }
      alive = true;
      const k = q.life / q.max;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1 - k) * 2.2);
      ctx.font = `${q.size}px "PetHand", cursive`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.92)";
      ctx.strokeText(q.text, q.x, q.y + q.drift * q.life * 0.35);
      ctx.fillStyle = q.color;
      ctx.fillText(q.text, q.x, q.y + q.drift * q.life * 0.35);
      ctx.restore();
    }
    raf = alive ? requestAnimationFrame(frame) : null;
  }
  function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }

  // 便捷预设：都以窗口中心偏下（形象所在）为发射原点
  const C = () => ({ x: W * 0.5, y: H * 0.68 });
  window.__fx = {
    burst(type, n, opt) { const c = C(); const o = opt || {}; spawn(type, o.x == null ? c.x : o.x, o.y == null ? c.y : o.y, n || 10, o); },
    trail(x, y, type) { spawn(type || "star", x, y, 2, { speed: 0.5, life: 520, jitter: 6, size: 2 }); },
    text: floatText,
    setEnabled(v) { enabled = !!v && !reduced; },
    isEnabled: () => enabled,
    // 玩法预设
    pet() { spawn("heart", C().x, H * 0.55, 6, { speed: 1.1, lift: 0.9, size: 3 }); spawn("star", C().x, H * 0.55, 5, { speed: 1.4 }); },
    combo(n) { spawn("star", C().x, H * 0.5, 8 + n * 2, { speed: 1.8, lift: 1.1 });
               floatText(`x${n} 摸鱼连击`, W * 0.5, H * 0.3, { color: "#ff2d55", size: 20 }); },
    shake() { spawn("star", C().x, H * 0.6, 12, { speed: 2.2, gravity: 0.02, life: 900 }); },
    land() { spawn("halo", C().x, H * 0.86, 3, { speed: 0.2, life: 620, size: 3 });
             spawn("star", C().x, H * 0.84, 6, { angle: -Math.PI / 2, spread: 2.2, speed: 1.3 }); },
    poke(zone) { const c = C(); const y = zone === "head" ? H * 0.5 : zone === "wing" ? H * 0.62 : H * 0.7;
                 spawn(zone === "wing" ? "star" : "halo", c.x, y, 6, { speed: 1.1 }); },
    fortune(rank) { for (let i = 0; i < 3; i++) setTimeout(() => spawn("confetti", W * (0.25 + Math.random() * 0.5), H * 0.16, 10, { speed: 2.1, gravity: 0.06, life: 1100 }), i * 110);
                floatText(rank || "上上签", W * 0.5, H * 0.24, { color: "#ffd60a", size: 24 }); },
    startle() { spawn("sweat", W * 0.66, H * 0.48, 4, { speed: 1.3, lift: 0.2 }); },
    sleepy() { spawn("zzz", W * 0.64, H * 0.48, 3, { speed: 0.5, lift: 0.5, gravity: 0.005, life: 1100, size: 3 }); },
    alu() { spawn("coin", W * 0.5, H * 0.55, 9, { speed: 1.5, lift: 1.0 });
            spawn("arrow", W * 0.5, H * 0.55, 2, { speed: 1.1, life: 900 }); },
    weather() { spawn("star", W * 0.5, H * 0.3, 8, { speed: 1.0, lift: 0.4, color: null }); },
    walkTrail() { spawn("star", W * 0.5, H * 0.82, 2, { speed: 0.4, life: 480, size: 2 }); }
  };
})();
