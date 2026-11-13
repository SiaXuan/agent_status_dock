// The desktop "world": places one pet per agent session along the bottom of the screen,
// walks sleepy pets to the nest, sends pets that need approval to the cursor,
// and shows the hover tip and the approval card.
(function () {
  "use strict";
  const Pets = window.Pets;
  const bridge = window.board || window.MockBoard.create();
  const cv = document.getElementById("world");
  const X = cv.getContext("2d");
  const tip = document.getElementById("tip");
  const card = document.getElementById("card");

  const STATE_LABEL = {
    spawn: "刚上线", idle: "待命", think: "思考中", busy: "干活中", wait: "等你回复", alert: "等你批准",
    compact: "压缩上下文", done: "完成了", sleep: "睡着了", faint: "出错了", leave: "下线",
  };
  const ASK = { Bash: "想运行命令", Edit: "想修改文件", MultiEdit: "想修改文件", Write: "想写入文件", Read: "想读取文件", WebFetch: "想访问网页", WebSearch: "想搜索", NotebookEdit: "想修改 notebook" };
  const HOLD_MS = 700;
  const WALK_SPEED = 170;
  const RUN_SPEED = 650;

  let W = 0, H = 0, pr = 1, lastT = performance.now() / 1000;
  let cursor = { x: -9999, y: -9999 };
  let settings = { dnd: false };
  let interactive = false;
  let cardFor = null;
  let alertAnchor = null;
  let order = 0;
  const pets = new Map();
  const parts = new Pets.Particles();

  function resize() {
    pr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * pr);
    cv.height = Math.round(H * pr);
    cv.style.width = W + "px";
    cv.style.height = H + "px";
    layout();
  }
  window.addEventListener("resize", resize);

  const ground = () => H - 6;
  const nestX = () => W - 110;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const ageOf = (s) => (Date.now() - s.stateSince) / 1000;
  const isSleepy = (s) => s.state === "sleep" || (s.state === "done" && ageOf(s) > 3);

  // ---------- session sync ----------
  function sync(list) {
    const now = performance.now() / 1000;
    const seen = new Set();
    for (const s of list) {
      seen.add(s.id);
      let p = pets.get(s.id);
      if (!p) {
        const sp = Pets.makeSpecies(s.type, s.colorIdx, s.root || s.id);
        p = { id: s.id, s, sp, inst: Pets.makeCreature(sp, false), subs: new Map(), order: order++, gone: false, hit: null, nestSpot: 0 };
        pets.set(s.id, p);
        layout();
        p.inst.x = p.home;
        p.inst.gy = ground();
      }
      p.s = s;
      p.gone = false;
      const ids = new Set((s.subagents || []).map((a) => a.id));
      ids.forEach((id) => {
        if (!p.subs.has(id)) {
          const h = Pets.makeCreature(p.sp, true);
          h.x = p.inst.x;
          h.gy = p.inst.gy;
          p.subs.set(id, h);
          parts.burst(p.inst.x, p.inst.gy - p.sp.S, "spark", 5);
        }
      });
      p.subs.forEach((h, id) => { if (!ids.has(id) && !h.leaving) h.leaving = now; });
    }
    pets.forEach((p, id) => {
      if (seen.has(id)) return;
      if (p.s.state !== "leave") p.s = Object.assign({}, p.s, { state: "leave", stateSince: Date.now() });
      p.gone = true;
    });
    layout();
    if (cardFor) {
      const p = pets.get(cardFor);
      const shownPending = card.dataset.pid || "";
      const nowPending = p && p.s.pending ? p.s.pending.id : "";
      if (!p || p.gone) closeCard();
      else if (shownPending && !nowPending) closeCard();
      else if (shownPending !== nowPending) renderCard();
    }
  }

  function layout() {
    const arr = [...pets.values()].filter((p) => !p.gone).sort((a, b) => a.order - b.order);
    const usable = Math.max(200, W - 320);
    const gap = Math.min(130, usable / Math.max(1, arr.length));
    arr.forEach((p, i) => { p.home = 90 + i * gap; });
  }

  // ---------- frame ----------
  function frame(now) {
    const T = now / 1000;
    const dt = Math.min(0.05, Math.max(0, T - lastT));
    lastT = T;
    X.setTransform(1, 0, 0, 1, 0, 0);
    X.clearRect(0, 0, cv.width, cv.height);
    X.setTransform(pr, 0, 0, pr, 0, 0);

    const all = [...pets.values()];
    const sleepers = all.filter((p) => !p.gone && isSleepy(p.s)).sort((a, b) => a.order - b.order);
    sleepers.forEach((p, i) => { p.nestSpot = nestX() - i * 62; });
    if (sleepers.length) Pets.drawNest(X, nestX(), ground(), pr);

    // Only the earliest pet waiting for approval comes to the cursor; the rest queue behind it.
    const alerts = all.filter((p) => !p.gone && p.s.state === "alert").sort((a, b) => a.s.stateSince - b.s.stateSince);
    if (!alerts.length || settings.dnd) alertAnchor = null;
    else if (cursor.x > -1000 && (!alertAnchor || Math.hypot(cursor.x - alertAnchor.cx, cursor.y - alertAnchor.cy) > 260)) {
      alertAnchor = { cx: cursor.x, cy: cursor.y, x: clamp(cursor.x + 70, 60, W - 60), y: clamp(cursor.y + 85, 130, ground()) };
    }

    const hits = [];
    for (const p of all) {
      const s = p.s;
      const age = ageOf(s);
      if (p.gone && age > 1.8) { pets.delete(p.id); continue; }

      let tx = p.home, ty = ground(), fast = false;
      const qi = alerts.indexOf(p);
      if (qi >= 0 && alertAnchor) {
        tx = clamp(alertAnchor.x + qi * 74, 60, W - 60);
        ty = alertAnchor.y;
        fast = true;
      } else if (isSleepy(s)) {
        tx = p.nestSpot;
      }
      const frozen = (s.state === "spawn" && age < 2.2) || s.state === "leave" || s.state === "faint" || cardFor === p.id;
      let moving = false, running = false;
      if (!frozen) {
        const dx = tx - p.inst.x, dy = ty - p.inst.gy, d = Math.hypot(dx, dy);
        if (d > 3) {
          const speed = fast || Math.abs(dy) > 20 ? RUN_SPEED : WALK_SPEED;
          const step = Math.min(d, speed * dt);
          p.inst.x += (dx / d) * step;
          p.inst.gy += (dy / d) * step;
          moving = true;
          running = speed > WALK_SPEED;
        }
      }
      let st = s.state;
      if (moving && st !== "spawn" && st !== "leave" && st !== "faint") st = running ? "run" : "walk";
      const env = { st, bubble: s.state, stT: age, sid: s.state + ":" + s.stateSince, cursor, pr, parts };

      // Subagent hoppers bounce beside their parent and merge back into it when they finish.
      const hideSubs = (s.state === "spawn" && age < 2.2) || s.state === "leave";
      let k = 0;
      p.subs.forEach((h, id) => {
        if (h.leaving && T - h.leaving > 0.45) { p.subs.delete(id); return; }
        const side = p.inst.x < 160 ? 1 : -1;
        const target = h.leaving ? p.inst.x : p.inst.x + side * (52 + k * 34);
        h.x += (target - h.x) * Math.min(1, dt * 6);
        h.gy = p.inst.gy;
        k++;
        if (!hideSubs) Pets.renderCreature(X, h, T, dt, Object.assign({}, env, { st: st === "spawn" ? "idle" : st }));
      });
      const hit = Pets.renderCreature(X, p.inst, T, dt, env);
      p.hit = hit;
      if (hit) hits.push({ p, hit });
    }
    parts.step(dt);
    parts.draw(X, pr);
    updatePointer(hits);
    if (cardFor) positionCard();
    requestAnimationFrame(frame);
  }

  // ---------- pointer: click-through except over pets and the card ----------
  function petAt(x, y, hits) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i].hit;
      if (x > h.x - h.halfW && x < h.x + h.halfW && y > h.top && y < h.bottom + 4) return hits[i].p;
    }
    return null;
  }
  let lastHits = [];
  function updatePointer(hits) {
    lastHits = hits;
    const over = petAt(cursor.x, cursor.y, hits);
    let overCard = false;
    if (!card.hidden) {
      const r = card.getBoundingClientRect();
      overCard = cursor.x >= r.left - 4 && cursor.x <= r.right + 4 && cursor.y >= r.top - 4 && cursor.y <= r.bottom + 4;
    }
    const want = Boolean(over) || overCard;
    if (want !== interactive) {
      interactive = want;
      bridge.setInteractive(want);
    }
    showTip(over && over.id !== cardFor ? over : null);
  }

  function showTip(p) {
    if (!p || !p.hit) { tip.hidden = true; return; }
    const s = p.s;
    tip.replaceChildren();
    const line1 = document.createElement("div");
    const b = document.createElement("b");
    b.textContent = s.project;
    const meta = document.createElement("span");
    meta.className = "muted";
    meta.textContent = " · " + Pets.TYPE_LABEL[p.sp.key] + " · " + Pets.SPECIES_NAME[p.sp.key];
    line1.append(b, meta);
    const line2 = document.createElement("div");
    let text = STATE_LABEL[s.state] || s.state;
    if (s.state === "busy" && s.tool) text += "：" + s.tool.name + " " + s.tool.text;
    if (s.subagents && s.subagents.length) text += " · " + s.subagents.length + " 个 subagent";
    line2.textContent = text;
    tip.append(line1, line2);
    tip.style.left = p.hit.x + "px";
    tip.style.top = p.hit.top - 6 + "px";
    tip.hidden = false;
  }

  cv.addEventListener("pointerdown", (e) => {
    const p = petAt(e.clientX, e.clientY, lastHits);
    if (!p) { closeCard(); return; }
    if (cardFor === p.id) { closeCard(); return; }
    if (!(p.s.state === "alert" && p.s.pending)) p.inst.poke = 0.9;
    openCard(p);
  });

  // ---------- card ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function openCard(p) {
    cardFor = p.id;
    renderCard();
  }

  function closeCard() {
    cardFor = null;
    card.hidden = true;
    card.dataset.pid = "";
    card.replaceChildren();
  }

  function holdToConfirm(btn, fill, done) {
    let start = 0, raf = 0;
    const stop = () => { start = 0; cancelAnimationFrame(raf); fill.style.width = "0%"; };
    const loop = () => {
      if (!start) return;
      const k = Math.min(1, (performance.now() - start) / HOLD_MS);
      fill.style.width = k * 100 + "%";
      if (k >= 1) { stop(); done(); return; }
      raf = requestAnimationFrame(loop);
    };
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); start = performance.now(); loop(); });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, stop));
  }

  function decide(p, decision) {
    const pending = p.s.pending;
    if (!pending || pending.external) return;
    bridge.decide(p.s.id, pending.id, decision);
    if (decision === "deny") p.inst.poke = 0.9;
    else if (p.hit) parts.burst(p.hit.x, p.hit.top + 20, "spark", 7);
    closeCard();
  }

  function renderCard() {
    const p = pets.get(cardFor);
    if (!p) { closeCard(); return; }
    const s = p.s;
    const pending = s.pending;
    card.replaceChildren();
    card.dataset.pid = pending ? pending.id : "";

    const hd = el("div", "hd");
    const dot = el("span", "dot");
    dot.style.background = p.sp.c.b;
    const close = el("button", "x", "×");
    close.addEventListener("click", closeCard);
    hd.append(dot, el("b", null, s.project), el("span", "muted", "· " + Pets.TYPE_LABEL[p.sp.key] + " · " + Pets.SPECIES_NAME[p.sp.key]), close);
    card.append(hd);

    if (pending && !pending.external) {
      const label = ASK[pending.toolName] || "想调用 " + pending.toolName;
      card.append(el("div", "ask", label));
      card.append(el("pre", "cmd" + (pending.danger ? " danger" : ""), pending.summary || "（没有参数）"));
      const row = el("div", "row");
      const deny = el("button", "deny", "拒绝");
      deny.addEventListener("click", () => decide(p, "deny"));
      const allow = el("button", "allow");
      const fill = el("i", "fill");
      allow.append(fill, el("span", null, "按住允许"));
      holdToConfirm(allow, fill, () => decide(p, "allow"));
      row.append(deny, allow);
      card.append(row, el("div", "foot count", ""));
    } else if (pending && pending.external) {
      card.append(el("div", "ask", "它在原窗口等你批准"));
      if (pending.summary) card.append(el("pre", "cmd", pending.summary));
    } else {
      let text = STATE_LABEL[s.state] || s.state;
      if (s.tool && (s.state === "busy" || s.state === "think")) text += "：" + s.tool.name + " " + s.tool.text;
      card.append(el("div", "st", text));
      if (s.message) card.append(el("div", "msg", s.message));
    }
    if (s.subagents && s.subagents.length) {
      card.append(el("div", "muted small", "subagent：" + s.subagents.map((a) => a.type || "agent").join("、")));
    }
    const links = el("div", "links");
    const open = el("button", "link", "在 VS Code 打开项目");
    open.addEventListener("click", () => bridge.openProject(s.cwd));
    links.append(open);
    card.append(links);
    card.hidden = false;
    positionCard();
  }

  function positionCard() {
    const p = pets.get(cardFor);
    if (!p || !p.hit) return;
    const h = p.hit;
    const cw = card.offsetWidth || 300;
    const ch = card.offsetHeight || 160;
    // Prefer the right side of the pet so the buttons never land under the cursor that just clicked it.
    let left = h.x + h.halfW + 14;
    if (left + cw > W - 8) left = h.x - h.halfW - 14 - cw;
    const top = clamp(h.top - 10, 8, H - ch - 8);
    card.style.left = clamp(left, 8, W - cw - 8) + "px";
    card.style.top = top + "px";
    const count = card.querySelector(".count");
    const pending = p.s.pending;
    if (count && pending && pending.expiresAt) {
      const secs = Math.max(0, Math.ceil((pending.expiresAt - Date.now()) / 1000));
      count.textContent = "还剩 " + secs + " 秒，之后交回原窗口处理";
    }
  }

  // ---------- wiring ----------
  bridge.onState(sync);
  bridge.onCursor((p) => { cursor = p; });
  bridge.onSettings((s) => { settings = Object.assign({}, settings, s); });
  resize();
  bridge.ready();
  requestAnimationFrame(frame);
})();
