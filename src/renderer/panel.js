// panel.js — 待办清单窗口：分组展示 + 本地 Todo 管理 + 工作台连接配置。
// 所有写操作只经主进程 assistant:request 落到本项目 runtime/todos.json 与 runtime/workbench.json，
// 绝不写工作台或财务系统源文件。
(() => {
  const $ = (id) => document.getElementById(id);
  const list = $("list"), stat = $("stat"), msg = $("msg");
  let latest = null;
  let showDone = false;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const req = (channel, payload) => window.petAPI.assistantRequest(channel, payload);
  function note(text) { msg.textContent = text || ""; if (text) setTimeout(() => { if (msg.textContent === text) msg.textContent = ""; }, 4500); }

  function itemHtml(it, cls, done) {
    const due = it.due ? `<span class="${cls}">${esc(it.due)}</span>` : "无截止日";
    const acts = done
      ? `<button class="act" data-act="undo" data-id="${esc(it.id)}">恢复</button>`
        + (it.local ? `<button class="act" data-act="remove" data-id="${esc(it.id)}">删除</button>` : "")
      : `<button class="act" data-act="done" data-id="${esc(it.id)}">完成</button>`
        + (it.local ? `<button class="act" data-act="remove" data-id="${esc(it.id)}">删除</button>` : "");
    return `<div class="item${done ? " done" : ""}">${acts}<div class="t">${esc(it.title)}</div>`
      + `<div class="m"><span class="tag">${esc(it.cat || "未分类")}</span>${due}`
      + ` · ${esc(it.assigned_to || "")} · ${esc(it.src || "")}${done && it.source ? " · " + esc(it.source) : ""}</div></div>`;
  }

  function render(d) {
    latest = d || {};
    const todos = latest.todos || [];
    const g = latest.groups || {};
    const groups = [
      ["逾期", g.overdue, "overdue"],
      ["今日到期", g.dueToday, "due"],
      ["未来", g.future, ""],
      ["无截止日", g.noDue, ""]
    ];
    let html = "";
    for (const [name, arr, cls] of groups) {
      if (!arr || !arr.length) continue;
      html += `<div class="group">${name} <b>${arr.length}</b></div>`;
      for (const it of arr) html += itemHtml(it, cls, false);
    }
    if (showDone) {
      const done = latest.doneItems || [];
      html += `<div class="group">已完成 <b>${done.length}</b></div>`;
      for (const it of done) html += itemHtml(it, "", true);
    }
    if (!html) html = `<div class="empty">今日无待办。难得清净。</div>`;
    list.innerHTML = html;
    const w = latest.workbench || {};
    const s = latest.stats || {};
    stat.textContent = `共 ${todos.length} 条 · 逾期 ${(g.overdue || []).length} 条 · 今日到期 ${(g.dueToday || []).length} 条`
      + ` · 更新 ${latest.updated || "--"}`
      + ` · 已完成 ${latest.doneCount || 0} 条（工作台 ${s.remoteDone || 0} / 本地 ${s.localDone || 0}）`
      + ` · 本地新增 ${s.localAdded || 0} 条`
      + ` · 工作台 ${w.connected ? "已连接" : "未连接"} ${w.apiBase || ""}`
      + (latest.error ? " · " + latest.error : "");
  }

  // 事件委托：完成 / 恢复 / 删除
  list.addEventListener("click", (e) => {
    const btn = e.target.closest("button.act");
    if (!btn) return;
    const id = btn.dataset.id;
    const act = btn.dataset.act;
    const channel = { done: "todo:done", undo: "todo:undo", remove: "todo:remove" }[act];
    if (!channel) return;
    btn.disabled = true;
    req(channel, { id }).then((r) => {
      if (r && r.error) note(r.error);
      else note({ done: "已标记完成", undo: "已恢复", remove: "已删除" }[act]);
      return req("todos");
    }).then(render).catch((err) => note("操作失败：" + err.message));
  });

  function addTodo() {
    const title = $("newTitle").value.trim();
    if (!title) { note("先写个标题吧"); return; }
    req("todo:add", { title, due: $("newDue").value, cat: $("newCat").value.trim() || "本地" })
      .then((r) => {
        if (r && r.error) { note(r.error); return null; }
        $("newTitle").value = ""; $("newDue").value = "";
        note("已添加本地待办");
        return req("todos");
      })
      .then((d) => { if (d) render(d); })
      .catch((err) => note("添加失败：" + err.message));
  }
  $("add").onclick = addTodo;
  $("newTitle").addEventListener("keydown", (e) => { if (e.key === "Enter") addTodo(); });
  $("showDone").onchange = (e) => { showDone = e.target.checked; if (latest) render(latest); };
  $("clearDone").onclick = () => req("todo:clear-done").then(() => req("todos")).then(render).then(() => note("已清理本地完成标记"));

  // 工作台连接：地址只写 runtime/workbench.json；所有请求仍是 GET
  $("conn").onclick = () => {
    $("connbar").classList.toggle("hidden");
    req("workbench:get").then((w) => { $("wbUrl").value = w.apiBase || ""; });
  };
  $("wbSave").onclick = () => {
    const apiBase = $("wbUrl").value.trim();
    if (!/^https?:\/\//.test(apiBase)) { note("地址需以 http:// 或 https:// 开头"); return; }
    req("workbench:set", { apiBase }).then(() => req("todos")).then(render).then(() => note("连接地址已保存并刷新"));
  };
  $("wbTest").onclick = () => {
    req("workbench:test").then((r) => {
      note(r.connected ? `连接正常 · 读到 ${r.todoCount} 条原始待办` : `连接失败 · ${r.error || "请检查地址与服务"}`);
      return req("todos");
    }).then(render).catch((err) => note("测试失败：" + err.message));
  };

  $("refresh").onclick = () => req("refresh").then(() => req("todos")).then(render);
  $("close").onclick = () => window.petAPI.closePanel();

  req("todos").then(render).catch(() => { stat.textContent = "工作台读取失败"; });
  window.petAPI.onAssistantEvent((ev) => { if (ev && ev.type === "panel-data") render(ev); });
})();
