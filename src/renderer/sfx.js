// sfx.js — Web Audio 程序化音效，零音频文件、零依赖、可离线。
// 两套形象不同音色：babata=电子光脑合成音，lingshuang=清脆铃音。
// 安静模式 / 静默时段由调用方 setEnabled(false) 静音，不新造一套静默逻辑。
(() => {
  let ac = null, master = null, enabled = true, volume = 0.35, voice = "babata";

  function ensure() {
    if (ac) return ac;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ac = new C();
      master = ac.createGain();
      master.gain.value = volume;
      master.connect(ac.destination);
    } catch { ac = null; }
    return ac;
  }

  function ready() {
    const c = ensure();
    if (!c || !enabled) return null;
    if (c.state === "suspended") {
      try { c.resume(); } catch { /* 无手势时静默跳过 */ }
      return null; // 首次手势只唤醒，不在挂起态堆积音符
    }
    return c;
  }

  // 单音：频率滑落 + ADSR 简化包络；electronic 音色加轻微失谐泛音
  function tone(o) {
    const c = ready();
    if (!c) return;
    const t0 = c.currentTime + (o.delay || 0);
    const dur = o.dur || 0.12;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = o.type || (voice === "lingshuang" ? "triangle" : "square");
    osc.frequency.setValueAtTime(o.freq || 440, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + dur);
    const peak = (o.gain == null ? 0.22 : o.gain);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
    // 铃音加不谐和泛音，光脑音加低八度厚度
    if (o.overtone !== false) {
      const h = c.createOscillator(), hg = c.createGain();
      h.type = voice === "lingshuang" ? "sine" : "sawtooth";
      h.frequency.setValueAtTime((o.freq || 440) * (voice === "lingshuang" ? 2.01 : 0.5), t0);
      if (o.to) h.frequency.exponentialRampToValueAtTime(Math.max(20, o.to * (voice === "lingshuang" ? 2.01 : 0.5)), t0 + dur);
      hg.gain.setValueAtTime(0.0001, t0);
      hg.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * 0.32), t0 + 0.012);
      hg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      h.connect(hg); hg.connect(master);
      h.start(t0); h.stop(t0 + dur + 0.02);
    }
  }

  // 甩动 / 咻：带通扫频白噪
  function noise(o) {
    const c = ready();
    if (!c) return;
    const dur = o.dur || 0.26;
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = c.createBufferSource(); src.buffer = buf;
    const bp = c.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.2;
    const t0 = c.currentTime;
    bp.frequency.setValueAtTime(o.from || 500, t0);
    bp.frequency.exponentialRampToValueAtTime(o.to || 2600, t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain || 0.14, t0 + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur);
  }

  const BANK = {
    pop() { tone({ freq: 640, to: 330, dur: 0.09, gain: 0.2 }); },
    poke() { tone({ freq: 880, to: 620, dur: 0.07, gain: 0.16 }); },
    whoosh() { noise({ from: 380, to: 2800, dur: 0.28, gain: 0.13 }); },
    shake() { noise({ from: 900, to: 260, dur: 0.32, gain: 0.14 });
              tone({ freq: 300, to: 150, dur: 0.22, gain: 0.1, type: "sawtooth" }); },
    sparkle(n) {
      const base = 660 * Math.pow(1.12, Math.min(6, n || 1));
      [0, 1, 2].forEach((i) => tone({ freq: base * (1 + i * 0.26), dur: 0.1, gain: 0.13, delay: i * 0.055 }));
    },
    ding() { tone({ freq: 880, dur: 0.34, gain: 0.2 });
             tone({ freq: 1320, dur: 0.28, gain: 0.12, delay: 0.06 }); },
    chime() { [784, 988, 1318].forEach((f, i) => tone({ freq: f, dur: 0.28, gain: 0.16, delay: i * 0.09 })); },
    bounce() { tone({ freq: 240, to: 110, dur: 0.11, gain: 0.16, type: "sine", overtone: false });
               tone({ freq: 200, to: 95, dur: 0.09, gain: 0.1, type: "sine", overtone: false, delay: 0.13 }); },
    snore() { tone({ freq: 95, to: 70, dur: 0.42, gain: 0.07, type: "sawtooth", overtone: false }); },
    startle() { tone({ freq: 1000, to: 420, dur: 0.1, gain: 0.14 }); },
    alu() { [523, 659, 784].forEach((f, i) => tone({ freq: f, dur: 0.16, gain: 0.13, delay: i * 0.07 }));
            noise({ from: 1200, to: 3400, dur: 0.2, gain: 0.06 }); }
  };

  window.__sfx = {
    play(name, arg) {
      if (!enabled) return;
      const fn = BANK[name];
      if (fn) { try { fn(arg); } catch { /* 音频不可用时静默降级 */ } }
    },
    setEnabled(v) { enabled = !!v; },
    isEnabled: () => enabled,
    setVolume(v) { volume = Math.max(0, Math.min(1, Number(v) || 0)); if (master) master.gain.value = volume; },
    getVolume: () => volume,
    setVoice(id) { voice = id === "lingshuang" ? "lingshuang" : "babata"; },
    getVoice: () => voice,
    names: () => Object.keys(BANK)
  };
})();
