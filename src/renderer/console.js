// Floating console. Full mode: a ring for the 5-hour window, today's hourly cost bars, a cost-mix bar,
// and one compact row per session (status lamp, context ring, cost). Mini mode: a translucent pill with
// the status lights and the window ring. Details live in hover tooltips instead of on screen.
(function () {
  "use strict";
  const Pets = window.Pets;
  const bridge = window.board || window.MockBoard.create();
  const $ = (id) => document.getElementById(id);
  const list = $("list");

  const STATE_LABEL = {
    spawn: "刚上线", idle: "待命", think: "思考中", busy: "干活中", wait: "等你回复", alert: "等你批准",
    compact: "压缩上下文", done: "完成了", sleep: "睡着了", faint: "出错了", leave: "下线",
  };
  const STATE_COLOR = {
    alert: "#E4572E", wait: "#F2B134", faint: "#A32D2D", busy: "#4BA3D9", compact: "#3FA58F",
    think: "#8A6FC2", done: "#8CC63F", spawn: "#9DB4C8", idle: "#9DB4C8", sleep: "#A3A19A", leave: "#A3A19A",
  };
  const STATE_ORDER = { alert: 0, wait: 1, faint: 2, busy: 3, compact: 3, think: 4, spawn: 5, idle: 5, done: 6, sleep: 7, leave: 8 };
  const HOUR = 3600_000;
  const RING_C = 2 * Math.PI * 27;
  const PILL_C = 2 * Math.PI * 7.5;
  const CTX_C = 2 * Math.PI * 8;
  const NO_PARTICLES = { emit() {}, burst() {} };
  const SVG_NS = "http://www.w3.org/2000/svg";

  let sessions = [];
  let usage = null;
  let mode = "full";
  const rows = new Map();

  const fmtTokens = (n) => (!n ? "0" : n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "k" : String(n));
  const fmtCost = (c) => "$" + (c >= 100 ? c.toFixed(0) : c >= 10 ? c.toFixed(1) : c.toFixed(2));
  const fmtLeft = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
  const fmtTimer = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function modelName(id) {
    const m = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?/.exec(id || "");
    return m ? m[1][0].toUpperCase() + m[1].slice(1) + " " + m[2] + (m[3] ? "." + m[3] : "") : id || "";
  }
  const live = () => sessions.filter((s) => s.state !== "leave").sort((a, b) => (STATE_ORDER[a.state] ?? 9) - (STATE_ORDER[b.state] ?? 9) || (a.createdAt || 0) - (b.createdAt || 0));
  const pulseClass = (state) => (state === "alert" ? "pulse" : state === "wait" ? "slow" : "");

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }
  function svgEl(tag, attrs) {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    return e;
  }

  // ---------- status lights (header and pill) ----------
  function renderLights(container) {
    const items = live();
    while (container.children.length > items.length) container.lastChild.remove();
    while (container.children.length < items.length) {
      const d = el("i", "light");
      d.addEventListener("click", (e) => { e.stopPropagation(); if (d.dataset.id) bridge.focusPet(d.dataset.id); });
      container.append(d);
    }
    items.forEach((s, i) => {
      const d = container.children[i];
      d.dataset.id = s.id;
      d.className = "light " + pulseClass(s.state);
      d.style.setProperty("--c", STATE_COLOR[s.state] || "#A3A19A");
      d.title = `${s.project} · ${STATE_LABEL[s.state] || s.state}`;
    });
  }

  // ---------- window ring, hourly bars, cost mix ----------
  function renderHero() {
    const now = Date.now();
    const b = usage && usage.block;
    const frac = b ? Math.min(1, (now - b.start) / (5 * HOUR)) : 0;
    $("winArc").setAttribute("stroke-dasharray", RING_C);
    $("winArc").setAttribute("stroke-dashoffset", RING_C * (1 - frac));
    $("pillArc").setAttribute("stroke-dasharray", PILL_C);
    $("pillArc").setAttribute("stroke-dashoffset", PILL_C * (1 - frac));
    $("winLeft").textContent = b ? fmtLeft(b.end - now) : "--";
    $("pillLeft").textContent = b ? fmtLeft(b.end - now) : "--";
    $("winRing").title = b
      ? `5 小时窗口（估算）\n${new Date(b.start).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 开始，${new Date(b.end).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 重置\n本窗口 ${fmtCost(b.cost)} · ${fmtTokens(b.tokens)} tokens`
      : "当前没有进行中的 5 小时窗口";
    if (!usage) return;
    $("winCost").textContent = b ? fmtCost(b.cost) : "$0";
    const t = usage.today;
    $("todayCost").textContent = "今天 " + fmtCost(t.cost);
    $("pillCost").textContent = "今天 " + fmtCost(t.cost);

    const bars = $("bars");
    if (bars.children.length !== 24) {
      bars.replaceChildren();
      for (let h = 0; h < 24; h++) bars.append(el("i"));
    }
    const hours = t.hours || [];
    const max = Math.max(0.01, ...hours);
    const nowH = new Date().getHours();
    for (let h = 0; h < 24; h++) {
      const bar = bars.children[h];
      bar.style.height = Math.max(2, ((hours[h] || 0) / max) * 26) + "px";
      bar.className = h === nowH ? "now" : "";
      bar.title = `${String(h).padStart(2, "0")}:00  ${fmtCost(hours[h] || 0)}`;
    }

    const by = t.costBy || { out: 0, cr: 0, cw: 0, in: 0 };
    const total = by.out + by.cr + by.cw + by.in || 1;
    const split = $("split");
    [["out", "输出"], ["cr", "缓存读取"], ["cw", "缓存写入"], ["in", "输入"]].forEach(([k], i) => {
      split.children[i].style.width = (by[k] / total) * 100 + "%";
    });
    split.title = `今天的花费构成\n输出 ${fmtCost(by.out)} · ${fmtTokens(t.out)}\n缓存读取 ${fmtCost(by.cr)} · ${fmtTokens(t.cr)}\n缓存写入 ${fmtCost(by.cw)} · ${fmtTokens(t.cw)}\n输入 ${fmtCost(by.in)} · ${fmtTokens(t.in)}`;
  }

  // ---------- session rows ----------
  function makeRow(s) {
    const li = el("li", "row");
    const avw = el("div", "avw");
    const canvas = el("canvas", "av");
    const lamp = el("i", "lamp");
    avw.append(canvas, lamp);
    const txt = el("div", "txt");
    const name = el("b", "name");
    const task = el("span", "task");
    txt.append(name, task);
    const ring = svgEl("svg", { viewBox: "0 0 22 22", class: "cring" });
    ring.append(svgEl("circle", { class: "bg", cx: 11, cy: 11, r: 8 }));
    const arc = svgEl("circle", { class: "fg", cx: 11, cy: 11, r: 8, "stroke-dasharray": CTX_C, "stroke-dashoffset": CTX_C });
    ring.append(arc);
    const cost = el("span", "cost");
    li.append(avw, txt, ring, cost);
    li.addEventListener("click", () => bridge.focusPet(s.id));
    // A small copy of the same species and colors as the pet on the desktop.
    const sp = Pets.makeSpecies(s.type, s.colorIdx, s.root || s.id);
    sp.S = 9;
    const inst = Pets.makeCreature(sp, false);
    inst.x = 17;
    inst.gy = 32;
    return { li, canvas, ctx: canvas.getContext("2d"), lamp, name, task, ring, arc, cost, inst, sp };
  }

  function renderRows() {
    const items = live();
    if (!items.length) {
      list.replaceChildren(Object.assign(el("li", "empty"), { textContent: "还没有 agent 会话" }));
      rows.clear();
      return;
    }
    if (list.firstChild && list.firstChild.classList.contains("empty")) list.replaceChildren();
    const seen = new Set();
    items.forEach((s, i) => {
      seen.add(s.id);
      let r = rows.get(s.id);
      if (!r) { r = makeRow(s); rows.set(s.id, r); }
      r.s = s;
      if (list.children[i] !== r.li) list.insertBefore(r.li, list.children[i] || null);
      const u = usage && usage.sessions[s.id];
      r.li.className = "row st-" + s.state;
      r.lamp.className = "lamp " + pulseClass(s.state);
      r.lamp.style.setProperty("--c", STATE_COLOR[s.state] || "#A3A19A");
      r.name.textContent = s.project;
      r.task.textContent = s.task || (u && u.lastPrompt) || (u && u.title) || STATE_LABEL[s.state] || "";
      const frac = u ? Math.min(1, u.context / (u.window || 1_000_000)) : 0;
      r.arc.setAttribute("stroke-dashoffset", CTX_C * (1 - frac));
      r.ring.style.setProperty("--cc", frac > 0.8 ? "#E4572E" : frac > 0.5 ? "#F2B134" : "#4BA3D9");
      r.cost.textContent = u ? fmtCost(u.cost) : "";
      const lines = [`${s.project}${u && u.title ? " · " + u.title : ""}`, STATE_LABEL[s.state] || s.state];
      if (s.state === "alert" && s.pending) lines[1] += `：${s.pending.toolName} ${s.pending.summary || ""}（点一下去批准）`;
      else if ((s.state === "busy" || s.state === "think") && s.tool) lines[1] += `：${s.tool.name} ${s.tool.text}`;
      else if (s.state === "wait" && s.message) lines[1] += `：${s.message}`;
      const prompt = s.task || (u && u.lastPrompt);
      if (prompt) lines.push("任务：" + prompt);
      if (u) lines.push(`${modelName(u.model)} · ${fmtTokens(u.tokens)} tokens · ${fmtCost(u.cost)}`, `上下文 ${fmtTokens(u.context)} / ${fmtTokens(u.window)}（${Math.round(frac * 100)}%）`);
      if (s.turnStart && ["think", "busy", "compact", "alert", "wait"].includes(s.state)) lines.push("本轮 " + fmtTimer(Date.now() - s.turnStart));
      if (s.subagents && s.subagents.length) lines.push(`subagent ×${s.subagents.length}`);
      r.li.title = lines.join("\n");
      r.ring.setAttribute("aria-label", `上下文 ${Math.round(frac * 100)}%`);
    });
    for (const [id, r] of rows) if (!seen.has(id)) { r.li.remove(); rows.delete(id); }
  }

  function renderAll() {
    renderLights($("lights"));
    renderLights($("pillLights"));
    renderHero();
    renderRows();
    if (mode === "mini") requestPillSize();
  }

  // ---------- mini pill: drag to move, click to expand ----------
  let lastPillW = 0;
  function requestPillSize() {
    requestAnimationFrame(() => {
      const pill = $("pill");
      const prev = pill.style.inset;
      pill.style.inset = "0 auto auto 0";
      const w = Math.ceil(pill.scrollWidth) + 2;
      pill.style.inset = prev;
      if (Math.abs(w - lastPillW) > 1 && bridge.consoleMiniWidth) { lastPillW = w; bridge.consoleMiniWidth(w); }
    });
  }
  (function pillDrag() {
    const pill = $("pill");
    let start = null;
    pill.addEventListener("pointerdown", (e) => {
      if (e.target.classList.contains("light")) return;
      start = { x: e.screenX, y: e.screenY, moved: false };
      pill.setPointerCapture(e.pointerId);
      if (bridge.consoleDrag) bridge.consoleDrag("start", 0, 0);
    });
    pill.addEventListener("pointermove", (e) => {
      if (!start) return;
      const dx = e.screenX - start.x, dy = e.screenY - start.y;
      if (!start.moved && Math.hypot(dx, dy) > 3) start.moved = true;
      if (start.moved && bridge.consoleDrag) bridge.consoleDrag("move", dx, dy);
    });
    const end = (e) => {
      if (!start) return;
      const clicked = !start.moved;
      start = null;
      if (bridge.consoleDrag) bridge.consoleDrag("end", 0, 0);
      if (clicked && e.type === "pointerup") bridge.setConsoleMode("full");
    };
    pill.addEventListener("pointerup", end);
    pill.addEventListener("pointercancel", end);
  })();

  function setMode(m) {
    mode = m === "mini" ? "mini" : "full";
    document.body.classList.toggle("mini", mode === "mini");
    lastPillW = 0;
    renderAll();
  }

  // ---------- avatars, ~20 fps ----------
  let lastFrame = 0;
  function animate(nowMs) {
    requestAnimationFrame(animate);
    if (mode !== "full" || nowMs - lastFrame < 50) return;
    const dt = Math.min(0.1, (nowMs - lastFrame) / 1000);
    lastFrame = nowMs;
    const T = nowMs / 1000;
    const pr = window.devicePixelRatio || 1;
    for (const r of rows.values()) {
      const s = r.s;
      if (!s) continue;
      if (r.canvas.width !== 34 * pr) { r.canvas.width = 34 * pr; r.canvas.height = 34 * pr; }
      r.ctx.setTransform(1, 0, 0, 1, 0, 0);
      r.ctx.clearRect(0, 0, r.canvas.width, r.canvas.height);
      const st = s.state === "spawn" || s.state === "leave" ? "idle" : s.state;
      Pets.renderCreature(r.ctx, r.inst, T, dt, { st, bubble: null, stT: (Date.now() - s.stateSince) / 1000, sid: s.state + ":" + s.stateSince, cursor: null, pr, parts: NO_PARTICLES, noBubbles: true });
    }
  }

  $("toMini").addEventListener("click", () => bridge.setConsoleMode("mini"));
  bridge.onState((l) => { sessions = l; renderAll(); });
  if (bridge.onUsage) bridge.onUsage((u) => { usage = u; renderAll(); });
  bridge.onSettings((s) => { if (s && s.consoleMode) setMode(s.consoleMode); });
  setInterval(renderHero, 15_000);
  bridge.ready();
  requestAnimationFrame(animate);
})();
