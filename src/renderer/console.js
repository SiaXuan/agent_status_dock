// Floating console. Full mode: a ring for the 5-hour window, today's hourly cost bars, a cost-mix bar,
// and one compact row per session (status lamp, context ring, cost). Mini mode: a translucent pill with
// a per-state summary and the window ring. States are symbols, not colors; details live in tooltips.
(function () {
  "use strict";
  // Windows gets a thin scrollbar (console.css); macOS keeps its own overlay scrollbar.
  if (/^Win/.test(navigator.platform)) document.documentElement.classList.add("win");
  const Pets = window.Pets;
  const bridge = window.board || window.MockBoard.create();
  const $ = (id) => document.getElementById(id);
  const list = $("list");

  const STATE_LABEL = {
    spawn: "刚上线", idle: "待命", think: "思考中", busy: "干活中", wait: "等你回复", alert: "等你批准",
    compact: "压缩上下文", done: "完成了", sleep: "睡着了", faint: "出错了", leave: "下线", bg: "后台运行中",
  };
  const TASK_TYPE = { shell: "命令", subagent: "agent", monitor: "监控", workflow: "流程", teammate: "队友", "cloud session": "云端会话", "mcp task": "MCP 任务" };
  // While busy, say what it is doing in the agent's own terms (set by the main process per agent).
  const doing = (s) => (s.state === "busy" && s.tool && (s.tool.label || s.tool.name)) || STATE_LABEL[s.state] || s.state;
  const STEP_STATES = ["think", "busy", "alert", "wait", "compact"];
  const AGENT_NAME = { claude: "Claude Code", codex: "Codex" };
  // States are shown as symbols, never as colors (colors belong to the pets themselves).
  const STATE_GLYPH = { alert: "!", wait: "?", faint: "×", busy: "", compact: "≋", think: "…", done: "✓", sleep: "z", spawn: "·", idle: "·", leave: "·", bg: "" };
  const CHIP_ORDER = ["alert", "wait", "faint", "busy", "compact", "think", "bg", "done", "sleep", "idle"];
  const STATE_ORDER = { alert: 0, wait: 1, faint: 2, busy: 3, compact: 3, think: 4, bg: 4, spawn: 5, idle: 5, done: 6, sleep: 7, leave: 8 };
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
  const chipState = (st) => (st === "spawn" ? "idle" : st);
  function setBadge(b, state, label) {
    const st = chipState(state);
    b.className = "badge " + st;
    b.textContent = STATE_GLYPH[st] ?? "·";
    tip(b, label || STATE_LABEL[state] || state);
  }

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

  // ---------- state summary chips (header and pill): symbol + how many sessions are in that state ----------
  function renderChips(container) {
    const groups = new Map();
    for (const s of live()) {
      const st = chipState(s.state);
      if (!groups.has(st)) groups.set(st, []);
      groups.get(st).push(s);
    }
    container.replaceChildren();
    for (const st of CHIP_ORDER) {
      const list = groups.get(st);
      if (!list) continue;
      const chip = el("span", "chip" + (st === "alert" || st === "wait" ? " go" : ""));
      const b = el("i");
      setBadge(b, st);
      chip.append(b, document.createTextNode(String(list.length)));
      const who = st === "busy" ? list.map((s) => `${s.project}（${doing(s)}）`) : list.map((s) => s.project);
      chip.dataset.tip = `${STATE_LABEL[st]}：${who.join("、")}`;
      if (st === "alert" || st === "wait") chip.addEventListener("click", (e) => { e.stopPropagation(); bridge.focusPet(list[0].id); });
      container.append(chip);
    }
  }

  // ---------- hover explanations: instant, and kept inside this small window ----------
  const tipEl = $("tip");
  function tip(node, text) { node.dataset.tip = text; }
  let tipFor = null;
  function placeTip(e) {
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let x = e.clientX + 12, y = e.clientY + 14;
    if (x + w > vw - 6) x = Math.max(6, vw - 6 - w);
    if (y + h > vh - 6) y = Math.max(6, e.clientY - 10 - h);
    tipEl.style.left = x + "px";
    tipEl.style.top = y + "px";
  }
  document.addEventListener("mouseover", (e) => {
    const node = e.target.closest && e.target.closest("[data-tip]");
    if (!node) { tipEl.classList.remove("on"); tipFor = null; return; }
    tipFor = node;
    tipEl.textContent = node.dataset.tip;
    tipEl.classList.add("on");
    placeTip(e);
  });
  document.addEventListener("mousemove", (e) => { if (tipFor) placeTip(e); });
  document.addEventListener("mouseleave", () => { tipEl.classList.remove("on"); tipFor = null; });

  const clock = (ms) => new Date(ms).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  const ago = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? "刚刚" : m < 60 ? `${m} 分钟前` : `${Math.floor(m / 60)} 小时 ${m % 60} 分前`; };

  // What each slice of the cost-mix bar is, in plain words.
  const MIX = [
    ["out", "输出", "模型写的回复、代码和思考"],
    ["cr", "缓存读取", "每轮重读的对话和文件"],
    ["cw", "缓存写入", "新进上下文的内容"],
    ["in", "输入", "没走缓存的输入"],
  ];
  const SHORT = { out: "输出", cr: "缓存读", cw: "缓存写", in: "输入" };
  $("legend").replaceChildren(...MIX.map(([k]) => {
    const name = SHORT[k];
    const it = el("span");
    const sw = el("i", "s-" + k);
    const v = el("b");
    v.id = "lg-" + k;
    it.append(sw, document.createTextNode(name + " "), v);
    return it;
  }));

  tip($("info"), "转圈 干活 · … 思考 · ? 等回复 · ! 等批准\n✓ 完成 · z 睡着 · × 出错 · ≋ 压缩");
  tip($("apiTag"), "按 API 价格折算，不是套餐扣费");

  // ---------- plan usage ring, cost lines, hourly bars, cost mix ----------
  function setRing(arc, circ, frac, level) {
    arc.setAttribute("stroke-dasharray", circ);
    arc.setAttribute("stroke-dashoffset", circ * (1 - Math.max(0, Math.min(1, frac))));
    arc.classList.toggle("warn", level === "warn");
    arc.classList.toggle("alert", level === "alert");
  }
  function renderHero() {
    const now = Date.now();
    const b = usage && usage.block;
    const plan = usage && usage.plan;
    const pw = plan && plan.windows.find((w) => w.key === "five_hour" && w.resetsAt > now);
    const ring = $("winRing").querySelector(".ring");
    if (pw) {
      const level = pw.pct >= 95 ? "alert" : pw.pct >= 80 ? "warn" : "";
      ring.classList.remove("time");
      setRing($("winArc"), RING_C, pw.pct / 100, level);
      setRing($("pillArc"), PILL_C, pw.pct / 100, level);
      $("winMain").textContent = Math.round(pw.pct) + "%";
      $("winSub").textContent = "额度已用";
      $("pillLeft").textContent = Math.round(pw.pct) + "%";
      const others = plan.windows.filter((w) => w !== pw).map((w) => `${w.label} ${Math.round(w.pct)}%`);
      tip($("winRing"), [`${clock(pw.resetsAt)} 重置`, ...others, `${ago(now - plan.fetchedAt)}更新`].join("\n"));
    } else {
      const frac = b ? (now - b.start) / (5 * HOUR) : 0;
      ring.classList.add("time");
      setRing($("winArc"), RING_C, frac, "");
      setRing($("pillArc"), PILL_C, frac, "");
      $("winMain").textContent = b ? fmtLeft(b.end - now) : "--";
      $("winSub").textContent = b ? "后重置" : "未开始";
      $("pillLeft").textContent = b ? fmtLeft(b.end - now) : "--";
      tip($("winRing"), b ? `约 ${clock(b.end)} 重置` : "最近 5 小时没有用量");
    }
    if (!usage) return;
    const t = usage.today;
    $("winCost").textContent = b ? fmtCost(b.cost) : "$0";
    $("todayCost").textContent = fmtCost(t.cost);
    $("pillCost").textContent = "今天 " + fmtCost(t.cost);
    tip($("statWin"), `${fmtTokens(b ? b.tokens : 0)} tokens`);
    tip($("statToday"), `${fmtTokens(t.tokens)} tokens`);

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
      tip(bar, `${String(h).padStart(2, "0")}:00  ${fmtCost(hours[h] || 0)}`);
    }

    const by = t.costBy || { out: 0, cr: 0, cw: 0, in: 0 };
    const tok = { out: t.out, cr: t.cr, cw: t.cw, in: t.in };
    const total = by.out + by.cr + by.cw + by.in || 1;
    const split = $("split");
    MIX.forEach(([k, name, what], i) => {
      const pct = Math.round((by[k] / total) * 100);
      split.children[i].style.width = (by[k] / total) * 100 + "%";
      const text = `${name} ${fmtCost(by[k])} · ${fmtTokens(tok[k])} tokens\n${what}`;
      tip(split.children[i], text);
      tip($("lg-" + k).parentNode, text);
      $("lg-" + k).textContent = pct + "%";
    });
  }

  // ---------- session rows ----------
  function makeRow(s) {
    const li = el("li", "row");
    const avw = el("div", "avw");
    const canvas = el("canvas", "av");
    const lamp = el("i", "badge");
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
    const bye = Object.assign(el("button", "bye"), { textContent: "×" });
    bye.setAttribute("aria-label", "下线");
    bye.addEventListener("click", (e) => { e.stopPropagation(); bridge.closeSession(s.id); });
    li.append(avw, txt, ring, cost, bye);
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
      setBadge(r.lamp, s.state, doing(s));
      r.name.textContent = s.project;
      r.task.textContent = s.task || (u && u.lastPrompt) || (u && u.title) || STATE_LABEL[s.state] || "";
      const frac = u ? Math.min(1, u.context / (u.window || 1_000_000)) : 0;
      r.arc.setAttribute("stroke-dashoffset", CTX_C * (1 - frac));
      // Neutral until the context is filling up; amber past half, red past 80%.
      r.ring.style.setProperty("--cc", frac > 0.8 ? "var(--alert)" : frac > 0.5 ? "var(--warn)" : "var(--ring)");
      r.cost.textContent = u ? fmtCost(u.cost) : "";
      const lines = [`${s.project}${u && u.title ? " · " + u.title : ""} · ${AGENT_NAME[s.source] || s.source}`, STATE_LABEL[s.state] || s.state];
      if (s.state === "alert" && s.pending) lines[1] += `：${s.pending.toolName} ${s.pending.summary || ""}`;
      else if (s.state === "busy" && s.tool) lines[1] = (s.tool.verb || s.tool.name) + (s.tool.text ? "：" + s.tool.text : "");
      else if (s.state === "wait" && s.message) lines[1] += `：${s.message}`;
      if (s.step && STEP_STATES.includes(s.state)) lines.push("步骤 " + s.step);
      const prompt = s.task || (u && u.lastPrompt);
      if (prompt) lines.push("任务：" + prompt);
      if (u) lines.push(`${modelName(u.model)} · ${fmtTokens(u.tokens)} tokens · ${fmtCost(u.cost)}`, `上下文 ${fmtTokens(u.context)} / ${fmtTokens(u.window)}（${Math.round(frac * 100)}%）`);
      if (s.turnStart && ["think", "busy", "compact", "alert", "wait"].includes(s.state)) lines.push("本轮 " + fmtTimer(Date.now() - s.turnStart));
      const bg = s.background || [];
      if (bg.length) {
        for (const t of bg.slice(0, 4)) lines.push(`后台 ${TASK_TYPE[String(t.type).toLowerCase()] || t.type || "任务"} · ${fmtTimer(Date.now() - t.since)} · ${t.label}`);
        if (bg.length > 4) lines.push(`后台另有 ${bg.length - 4} 个`);
      } else if (s.subagents && s.subagents.length) lines.push(`subagent ×${s.subagents.length}`);
      for (const c of (s.crons || []).slice(0, 2)) lines.push(`定时唤醒 ${c.schedule}${c.recurring ? "，循环" : ""}`);
      tip(r.li, lines.join("\n"));
      r.ring.setAttribute("aria-label", `上下文 ${Math.round(frac * 100)}%`);
    });
    for (const [id, r] of rows) if (!seen.has(id)) { r.li.remove(); rows.delete(id); }
  }

  function renderAll() {
    renderChips($("chips"));
    renderChips($("pillChips"));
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
      if (e.button !== 0 || e.target.closest(".chip.go")) return;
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
      Pets.renderCreature(r.ctx, r.inst, T, dt, { st, bubble: null, stT: (Date.now() - s.stateSince) / 1000, sid: s.state + ":" + s.stateSince, cursor: null, pr, parts: NO_PARTICLES, noBubbles: true, noProps: true, noTag: true });
    }
  }

  $("toMini").addEventListener("click", () => bridge.setConsoleMode("mini"));
  // The app menu, also reachable from the tray icon (which a full menu bar can hide behind the notch).
  $("menu").addEventListener("click", () => {
    const r = $("menu").getBoundingClientRect();
    bridge.openMenu(Math.round(r.left), Math.round(r.bottom + 4));
  });
  $("pill").addEventListener("contextmenu", (e) => { e.preventDefault(); bridge.openMenu(e.clientX, e.clientY); });
  bridge.onState((l) => { sessions = l; renderAll(); });
  if (bridge.onUsage) bridge.onUsage((u) => { usage = u; renderAll(); });
  bridge.onSettings((s) => { if (s && s.consoleMode) setMode(s.consoleMode); });
  setInterval(renderHero, 15_000);
  bridge.ready();
  requestAnimationFrame(animate);
})();
