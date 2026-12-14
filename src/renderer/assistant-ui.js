// assistant-ui.js — 渲染端接收工作助手事件（气泡、状态、逾期红点）
(() => {
  const badge = document.getElementById("badge");
  let lastBadge = -1;
  window.petAPI.onAssistantEvent((ev) => {
    if (!ev) return;
    if (ev.type === "bubble" && window.__pet) {
      window.__pet.bubble(ev.text, ev.ms, !!ev.card);
    } else if (ev.type === "state" && window.__pet) {
      window.__pet.setState(ev.state);
    } else if (ev.type === "badge") {
      const n = Number(ev.count || 0);
      badge.textContent = n > 9 ? "9+" : String(n);
      badge.classList.toggle("show", n > 0);
      // 逾期数上升时吐槽一次，避免每次数据刷新都念
      if (n > lastBadge && lastBadge >= 0 && window.__pet && window.__pet.quip) window.__pet.quip("overdue", 2600);
      lastBadge = n;
    } else if (ev.type === "fx") {
      // 增量：提醒类视觉反馈 + 轻音效，不改变原有气泡与状态逻辑
      const fx = window.__fx, sfx = window.__sfx;
      if (fx && typeof fx[ev.name] === "function") fx[ev.name]();
      if (sfx) {
        const map = { alu: "alu", weather: "chime", walkTrail: "sparkle" };
        if (map[ev.name]) sfx.play(map[ev.name]);
      }
    }
  });
})();
