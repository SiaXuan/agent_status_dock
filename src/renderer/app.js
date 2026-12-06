// One overlay per display. Each overlay simulates the pets that main assigned to its display:
// they roam (the right half of the primary display by default, or around the spot you threw them to),
// sleep in the nest, run to the cursor when they need approval, and can be dragged and thrown,
// including onto another display. With "line up" on, they stand in a column along the right edge instead.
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
    compact: "压缩上下文", done: "完成了", sleep: "睡着了", faint: "出错了", leave: "下线", bg: "后台运行中",
  };
  // Background task types as Claude Code names them.
  const TASK_TYPE = { shell: "命令", subagent: "agent", monitor: "监控", workflow: "流程", teammate: "队友", "cloud session": "云端会话", "mcp task": "MCP 任务" };
  function runFor(since) {
    const m = Math.floor((Date.now() - since) / 60000);
    return m < 1 ? "不到 1 分钟" : m < 60 ? `${m} 分钟` : `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
  }
  // Duration before the label, so a long command cut off at the card's edge still shows it.
  const bgLine = (t) => `${TASK_TYPE[String(t.type).toLowerCase()] || t.type || "任务"} · ${runFor(t.since)} · ${t.label}`;
  // While busy, say what it is doing in the agent's own terms (set by the main process per agent).
  const doing = (s) => (s.state === "busy" && s.tool && (s.tool.label || s.tool.name)) || STATE_LABEL[s.state] || s.state;
  const ASK = { apply_patch: "想修改文件", Bash: "想运行命令", Edit: "想修改文件", MultiEdit: "想修改文件", Write: "想写入文件", Read: "想读取文件", WebFetch: "想访问网页", WebSearch: "想搜索", NotebookEdit: "想修改 notebook" };
  const STEP_STATES = ["think", "busy", "alert", "wait", "compact"];
  const blocking = (s) => s.state === "alert" || (s.state === "wait" && !!(s.pending && s.pending.kind));
  const HOLD_MS = 700;
  const WANDER_SPEED = 70;
  const TRAVEL_SPEED = 160;
  const RUN_SPEED = 650;
  const BOTTOM_CLEARANCE = 150;
  const DRAG_THRESHOLD = 5;

  let W = 0, H = 0, pr = 1, lastT = performance.now() / 1000;
  let world = { displayId: null, primary: true, origin: { x: 0, y: 0 }, displays: [] };
  let cursor = { x: -9999, y: -9999 };
  let settings = { dnd: false };
  let avoid = null;
  let interactive = false;
  let cardFor = null;
  let cardAwaySince = 0;
  let alertAnchor = null;
  let order = 0;
  let lastHits = [];
  let drag = null; // carried pet, from main: { id, grabDx, grabDy }
  let press = null; // pointer pressed on a pet in this overlay
  let sessions = new Map();
  const pets = new Map();
  const arrivals = new Map();
  const ghosts = new Map();
  const parts = new Pets.Particles();
  // Browser preview only, for poking at state.
  if (!window.board) {
    window.__agentBoard = {
      pets,
      get press() { return press; },
      get hits() { return lastHits.map((h) => ({ id: h.p.id, ...h.hit })); },
      // Same as main telling this overlay "pet id arrives at (x, y) with this velocity".
      arrive: (a) => { const p = pets.get(a.id); if (p) applyArrival(p, a); },
    };
  }

  function resize() {
    pr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * pr);
    cv.height = Math.round(H * pr);
    cv.style.width = W + "px";
    cv.style.height = H + "px";
  }
  window.addEventListener("resize", resize);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const ageOf = (s) => (Date.now() - s.stateSince) / 1000;
  const isSleepy = (s) => s.state === "sleep" || (s.state === "done" && ageOf(s) > 3);
  const mine = (s) => world.displayId == null || s.display == null || s.display === world.displayId;

  // ---------- where pets may stand (y is the feet line) ----------
  function screenBounds() {
    return { x0: 40, x1: W - 40, y0: 110, y1: H - 6 };
  }
  function defaultRegion() {
    const y1 = Math.max(170, H - BOTTOM_CLEARANCE);
    if (!world.primary) return { x0: 60, x1: W - 60, y0: Math.min(170, H * 0.3), y1 };
    const x0 = Math.max(W * 0.5, 180) + 30;
    return { x0, x1: Math.max(x0 + 40, W - 60), y0: Math.min(170, H * 0.3), y1 };
  }
  // A pet you threw somewhere keeps to the area around where it landed.
  function region(p) {
    if (!p || !p.home) return defaultRegion();
    const b = screenBounds();
    return { x0: clamp(p.home.x - 170, b.x0, b.x1), x1: clamp(p.home.x + 170, b.x0, b.x1), y0: clamp(p.home.y - 110, b.y0, b.y1), y1: clamp(p.home.y + 110, b.y0, b.y1) };
  }
  // A pet standing at (x, y) covers roughly [x-50, x+50] x [y-100, y]; keep that off the console.
  function blocked(x, y, marginX = 50) {
    if (!avoid) return false;
    return x > avoid.x - marginX && x < avoid.x + avoid.w + marginX && y > avoid.y - 10 && y < avoid.y + avoid.h + 105;
  }
  function inside(r, pt) {
    return pt.x >= r.x0 - 1 && pt.x <= r.x1 + 1 && pt.y >= r.y0 - 1 && pt.y <= r.y1 + 1;
  }
  // Closest spot to (x, y) that isn't under the console: just left of it, right of it, or below it.
  function nearestFree(x, y) {
    if (!blocked(x, y)) return { x, y };
    const b = screenBounds();
    const candidates = [
      { x: avoid.x - 60, y },
      { x: avoid.x + avoid.w + 60, y },
      { x, y: avoid.y + avoid.h + 115 },
      { x: avoid.x - 60, y: clamp(avoid.y + avoid.h + 115, b.y0, b.y1) },
    ]
      .map((c) => ({ x: clamp(c.x, b.x0, b.x1), y: clamp(c.y, b.y0, b.y1) }))
      .filter((c) => !blocked(c.x, c.y));
    candidates.sort((a, c) => Math.hypot(a.x - x, a.y - y) - Math.hypot(c.x - x, c.y - y));
    return candidates[0] || { x: clamp(x, b.x0, b.x1), y: b.y1 };
  }
  function randomSpot(p, near, radius) {
    const r = region(p);
    for (let i = 0; i < 60; i++) {
      let x, y;
      if (near && i < 30) {
        const a = Math.random() * Math.PI * 2, d = radius * (0.4 + Math.random() * 0.6);
        x = near.x + Math.cos(a) * d;
        y = near.y + Math.sin(a) * d * 0.7;
      } else {
        x = r.x0 + Math.random() * (r.x1 - r.x0);
        y = r.y0 + Math.random() * (r.y1 - r.y0);
      }
      x = clamp(x, r.x0, r.x1);
      y = clamp(y, r.y0, r.y1);
      if (blocked(x, y)) continue;
      let crowded = false;
      for (const q of pets.values()) if (q !== p && q.target && Math.hypot(q.target.x - x, q.target.y - y) < 95) { crowded = true; break; }
      if (!crowded || i > 50) return { x, y };
    }
    // Everything around here is under the console: take the nearest free spot instead of wandering off.
    if (p && p.home) return nearestFree(p.home.x, p.home.y);
    for (let i = 0; i < 40; i++) {
      const x = 100 + Math.random() * (W - 160), y = clamp(r.y0 + Math.random() * (r.y1 - r.y0), r.y0, r.y1);
      if (!blocked(x, y)) return { x, y };
    }
    return { x: r.x0, y: r.y1 };
  }
  function nestSpot() {
    const r = defaultRegion();
    const candidates = [
      { x: W - 110, y: clamp(H * 0.5, r.y0 + 60, r.y1) },
      { x: W - 110, y: r.y1 },
      { x: r.x0 + 90, y: r.y1 },
      { x: (r.x0 + r.x1) / 2, y: r.y1 },
    ];
    for (const c of candidates) if (!blocked(c.x, c.y, 90)) return c;
    return candidates[1];
  }
  // Lined up (menu option): every pet on this display gets a fixed slot in a column along the right
  // edge, top to bottom, skipping the console; when one column is full the next starts to its left.
  // Order is by session start, except that a pet dropped elsewhere in the line takes the slot it landed on.
  const SLOT_H = 112, SLOT_W = 100, EDGE = 84;
  let lineup = []; // pet ids in slot order
  function lineupSlots(n) {
    const b = screenBounds(), slots = [];
    let top = null; // later columns start level with the first, so they form rows even past the console
    for (let x = W - EDGE; slots.length < n && x >= b.x0; x -= SLOT_W) {
      for (let y = top == null ? b.y0 + 15 : top; y <= b.y1 && slots.length < n; ) {
        if (blocked(x, y)) y += 6;
        else { if (top == null) top = y; slots.push({ x, y }); y += SLOT_H; }
      }
    }
    while (slots.length < n) slots.push(slots[slots.length - 1] || { x: W - EDGE, y: b.y1 });
    return slots;
  }
  function lineupSpots() {
    const here = [...pets.values()].filter((p) => !p.gone);
    const ids = new Set(here.map((p) => p.id));
    lineup = lineup.filter((id) => ids.has(id));
    for (const p of here.sort((a, b) => (a.s.createdAt || 0) - (b.s.createdAt || 0))) if (!lineup.includes(p.id)) lineup.push(p.id);
    const slots = lineupSlots(lineup.length);
    return new Map(lineup.map((id, i) => [id, slots[i]]));
  }
  function joinLineAt(id, x, y) {
    const slots = lineupSlots(lineup.length);
    let best = 0;
    slots.forEach((c, i) => { if (Math.hypot(c.x - x, c.y - y) < Math.hypot(slots[best].x - x, slots[best].y - y)) best = i; });
    lineup = lineup.filter((k) => k !== id);
    lineup.splice(best, 0, id);
  }
  // Busy pets mostly stay put and show their work; idle ones stroll more.
  function pauseFor(state) {
    if (state === "busy") return 12 + Math.random() * 14;
    if (state === "think" || state === "compact") return 8 + Math.random() * 8;
    if (state === "wait" || state === "bg") return 20 + Math.random() * 20;
    return 4 + Math.random() * 6;
  }
  const localHome = (s) => (s.home ? { x: s.home.gx - world.origin.x, y: s.home.gy - world.origin.y } : null);

  // ---------- session sync ----------
  function makePet(s) {
    const sp = Pets.makeSpecies(s.type, s.colorIdx, s.root || s.id);
    return { id: s.id, s, sp, inst: Pets.makeCreature(sp, false), subs: new Map(), order: order++, gone: false, hit: null, target: null, nextMove: null, home: null, fly: null, landT: -9, held: false, hidden: false };
  }

  function applyArrival(p, a) {
    p.inst.x = a.x;
    p.inst.gy = a.y;
    p.held = false;
    p.hidden = false;
    p.target = null;
    p.nextMove = null;
    p.fly = a.mode === "throw" ? { vx: a.vx || 0, vy: a.vy || 0, spin: 0 } : null;
  }

  function sync(list) {
    const now = performance.now() / 1000;
    sessions = new Map(list.map((s) => [s.id, s]));
    const seen = new Set();
    for (const s of list) {
      if (!mine(s)) continue;
      seen.add(s.id);
      let p = pets.get(s.id);
      if (!p) {
        p = makePet(s);
        pets.set(s.id, p);
        const a = arrivals.get(s.id);
        const home = localHome(s);
        p.home = home;
        if (a) {
          applyArrival(p, a);
          arrivals.delete(s.id);
        } else {
          const spot = (settings.align && lineupSpots().get(s.id)) || home || randomSpot(p);
          p.inst.x = spot.x;
          p.inst.gy = spot.y;
          p.target = spot;
        }
      }
      p.s = s;
      p.gone = false;
      if (!p.fly) p.home = localHome(s);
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
      const s = sessions.get(id);
      if (s && !mine(s)) {
        // Moved to another display (thrown there, or off to the cursor): it just leaves this one.
        pets.delete(id);
        if (cardFor === id) closeCard();
        return;
      }
      if (p.s.state !== "leave") p.s = Object.assign({}, p.s, { state: "leave", stateSince: Date.now() });
      p.gone = true;
    });
    if (cardFor) {
      const p = pets.get(cardFor);
      const shownPending = card.dataset.pid || "";
      const nowPending = p && p.s.pending ? p.s.pending.id : "";
      if (!p || p.gone) closeCard();
      else if (shownPending && !nowPending) closeCard();
      else if (shownPending !== nowPending) renderCard();
    }
  }

  // ---------- thrown pets ----------
  function stepFlight(p, dt, T) {
    const f = p.fly, I = p.inst, b = screenBounds();
    const k = Math.exp(-dt * 2.4);
    f.vx *= k;
    f.vy *= k;
    let nx = I.x + f.vx * dt, ny = I.gy + f.vy * dt;
    if (nx < b.x0 || nx > b.x1 || ny < b.y0 || ny > b.y1) {
      // Flying off this display's edge onto a neighbouring display hands the pet over to it.
      const gx = nx + world.origin.x, gy = ny + world.origin.y;
      const other = world.displays.find((d) => d.id !== world.displayId && gx >= d.x && gx < d.x + d.w && gy >= d.y - 60 && gy < d.y + d.h + 60);
      if (other && Math.hypot(f.vx, f.vy) > 150) {
        bridge.petHandoff(p.id, gx, clamp(gy, other.y + 110, other.y + other.h - 6), f.vx, f.vy, other.id);
        p.hidden = true;
        p.fly = null;
        return;
      }
      if (nx < b.x0) { nx = b.x0; f.vx = Math.abs(f.vx) * 0.55; }
      if (nx > b.x1) { nx = b.x1; f.vx = -Math.abs(f.vx) * 0.55; }
      if (ny < b.y0) { ny = b.y0; f.vy = Math.abs(f.vy) * 0.55; }
      if (ny > b.y1) { ny = b.y1; f.vy = -Math.abs(f.vy) * 0.55; }
    }
    I.x = nx;
    I.gy = ny;
    f.spin += f.vx * dt * 0.012;
    I.spin = f.spin;
    if (Math.hypot(f.vx, f.vy) < 45) {
      // Landed: this is its new home (shuffled out from under the console if it landed there).
      p.fly = null;
      I.spin = 0;
      p.landT = T;
      const spot = nearestFree(I.x, I.gy);
      p.home = spot;
      p.target = spot;
      p.nextMove = T + 3;
      if (settings.align) joinLineAt(p.id, I.x, I.gy);
      for (let i = 0; i < 6; i++) parts.emit("dust", I.x + (Math.random() - 0.5) * 40, I.gy, (Math.random() - 0.5) * 80, -20, 0.5, { r: 2.5, grow: 8 });
      bridge.petLanded(p.id, spot.x + world.origin.x, spot.y + world.origin.y);
    }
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
    const nest = nestSpot();
    const spots = settings.align ? lineupSpots() : null;
    const sleepers = all.filter((p) => !p.gone && !p.home && isSleepy(p.s) && world.primary).sort((a, b) => a.order - b.order);

    // Approvals and questions block the agent until you act. The earliest comes to the cursor; the rest queue beside it.
    const alerts = all.filter((p) => !p.gone && !p.held && blocking(p.s)).sort((a, b) => a.s.stateSince - b.s.stateSince);
    const cursorHere = cursor.x >= 0 && cursor.x <= W && cursor.y >= 0 && cursor.y <= H;
    if (!alerts.length || settings.dnd || !cursorHere) alertAnchor = null;
    else if (!alertAnchor || Math.hypot(cursor.x - alertAnchor.cx, cursor.y - alertAnchor.cy) > 260) {
      let x = clamp(cursor.x + 70, 60, W - 60);
      const y = clamp(cursor.y + 85, 130, H - 20);
      if (blocked(x, y)) x = clamp(avoid.x - 70, 60, W - 60);
      alertAnchor = { cx: cursor.x, cy: cursor.y, x, y };
    }

    const hits = [];
    for (const p of all) {
      const s = p.s;
      const age = ageOf(s);
      if (p.gone && age > 1.8) { pets.delete(p.id); continue; }
      if (p.hidden) continue;

      let st = s.state;
      let moving = false;
      if (p.held && drag && drag.id === p.id) {
        // Carried: hang from the cursor and swing with its motion.
        const nx = cursor.x + drag.grabDx, ny = cursor.y + drag.grabDy;
        const vx = dt > 0 ? (nx - p.inst.x) / dt : 0;
        p.inst.swing = clamp((p.inst.swing || 0) * 0.85 - vx * 0.00012, -0.6, 0.6);
        p.inst.x = nx;
        p.inst.gy = ny;
        st = "held";
      } else if (p.fly) {
        stepFlight(p, dt, T);
        if (p.hidden) continue;
        st = "fly";
      } else {
        let tx, ty, speed = WANDER_SPEED;
        const qi = alerts.indexOf(p);
        if (qi >= 0 && alertAnchor) {
          tx = clamp(alertAnchor.x + qi * 74, 60, W - 60);
          ty = alertAnchor.y;
          speed = RUN_SPEED;
        } else if (spots && spots.has(p.id)) {
          const spot = spots.get(p.id);
          tx = spot.x;
          ty = spot.y;
          speed = TRAVEL_SPEED;
        } else if (isSleepy(s) && !p.home && world.primary) {
          tx = nest.x - sleepers.indexOf(p) * 92;
          ty = nest.y;
          speed = TRAVEL_SPEED;
        } else if (isSleepy(s) && p.home) {
          tx = p.home.x;
          ty = p.home.y;
          speed = TRAVEL_SPEED;
        } else {
          const r = region(p);
          if (!p.target || blocked(p.target.x, p.target.y) || !inside(r, p.target)) { p.target = randomSpot(p); p.nextMove = null; }
          const dist = Math.hypot(p.target.x - p.inst.x, p.target.y - p.inst.gy);
          if (dist < 4) {
            if (p.nextMove == null) p.nextMove = T + pauseFor(s.state);
            else if (T > p.nextMove) { p.target = randomSpot(p, { x: p.inst.x, y: p.inst.gy }, s.state === "busy" ? 140 : 200); p.nextMove = null; }
          }
          tx = p.target.x;
          ty = p.target.y;
          if (dist > 260 || blocked(p.inst.x, p.inst.gy)) speed = TRAVEL_SPEED;
        }
        const frozen = (s.state === "spawn" && age < 2.2) || s.state === "leave" || s.state === "faint" || cardFor === p.id;
        if (!frozen) {
          const dx = tx - p.inst.x, dy = ty - p.inst.gy, d = Math.hypot(dx, dy);
          if (d > 3) {
            const step = Math.min(d, speed * dt);
            p.inst.x += (dx / d) * step;
            p.inst.gy += (dy / d) * step;
            moving = true;
          }
        }
        if (moving && st !== "spawn" && st !== "leave" && st !== "faint") st = speed >= RUN_SPEED ? "run" : "walk";
        else if (T - p.landT < 0.35) st = "land";
      }
      const stT = st === "land" ? T - p.landT : age;
      const env = { st, bubble: s.state, stT, sid: s.state + ":" + s.stateSince, cursor, pr, parts, tool: s.tool && (s.tool.kind || s.tool.name), ctx: s.ctx, alarm: !!(s.crons && s.crons.length) };

      // Subagent hoppers bounce beside their parent and merge back into it when they finish.
      const hideSubs = (s.state === "spawn" && age < 2.2) || s.state === "leave";
      let k = 0;
      p.subs.forEach((h, id) => {
        if (h.leaving && T - h.leaving > 0.45) { p.subs.delete(id); return; }
        const side = p.inst.x > W - 140 ? -1 : 1;
        const target = h.leaving ? p.inst.x : p.inst.x + side * (52 + k * 34);
        const follow = st === "held" || st === "fly" ? 1 : Math.min(1, dt * 6);
        h.x += (target - h.x) * follow;
        h.gy += (p.inst.gy - h.gy) * follow;
        k++;
        const hst = st === "spawn" ? "idle" : st === "held" || st === "fly" ? "run" : st;
        if (!hideSubs) Pets.renderCreature(X, h, T, dt, Object.assign({}, env, { st: hst }));
      });
      const hit = Pets.renderCreature(X, p.inst, T, dt, env);
      p.hit = hit;
      if (hit) hits.push({ p, hit });
    }

    // A pet carried in from another display is drawn here while the cursor is over this one.
    if (drag && !pets.has(drag.id) && cursor.x > -150 && cursor.x < W + 150 && cursor.y > -150 && cursor.y < H + 150) {
      const s = sessions.get(drag.id);
      if (s) {
        let g = ghosts.get(drag.id);
        if (!g) {
          g = Pets.makeCreature(Pets.makeSpecies(s.type, s.colorIdx, s.root || s.id), false);
          ghosts.set(drag.id, g);
        }
        g.x = cursor.x + drag.grabDx;
        g.gy = cursor.y + drag.grabDy;
        Pets.renderCreature(X, g, T, dt, { st: "held", bubble: null, stT: 0, sid: "held", cursor, pr, parts, noBubbles: true });
      }
    }

    parts.step(dt);
    parts.draw(X, pr);
    updatePointer(hits);
    if (cardFor) positionCard(T);
    requestAnimationFrame(frame);
  }

  // ---------- pointer: pets and the card catch the mouse; everything else clicks through ----------
  function petAt(x, y, hits) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i].hit;
      if (x > h.x - h.halfW && x < h.x + h.halfW && y > h.top && y < h.bottom + 4) return hits[i].p;
    }
    return null;
  }
  function overCardNow() {
    if (card.hidden) return false;
    const r = card.getBoundingClientRect();
    return cursor.x >= r.left - 4 && cursor.x <= r.right + 4 && cursor.y >= r.top - 4 && cursor.y <= r.bottom + 4;
  }
  function updatePointer(hits) {
    lastHits = hits;
    const over = petAt(cursor.x, cursor.y, hits);
    const want = Boolean(over) || overCardNow() || Boolean(press);
    if (want !== interactive) {
      interactive = want;
      bridge.setInteractive(want);
    }
    showTip(over && over.id !== cardFor && !press ? over : null);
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
    meta.textContent = " · " + doing(s);
    line1.append(b, meta);
    tip.append(line1);
    tip.style.left = p.hit.x + "px";
    tip.style.top = p.hit.top - 6 + "px";
    tip.hidden = false;
  }

  // Press on a pet: a short press opens its card, a drag picks it up.
  cv.addEventListener("pointerdown", (e) => {
    const p = petAt(e.clientX, e.clientY, lastHits);
    if (!p) { closeCard(); return; }
    press = { p, sx: e.clientX, sy: e.clientY, dragging: false, samples: [{ t: performance.now(), x: e.screenX, y: e.screenY }] };
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener("pointermove", (e) => {
    if (!press) return;
    press.samples.push({ t: performance.now(), x: e.screenX, y: e.screenY });
    while (press.samples.length > 2 && press.samples[0].t < performance.now() - 120) press.samples.shift();
    if (!press.dragging && Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > DRAG_THRESHOLD) {
      const p = press.p;
      press.dragging = true;
      p.held = true;
      p.fly = null;
      closeCard();
      drag = { id: p.id, grabDx: p.inst.x - e.clientX, grabDy: p.inst.gy - e.clientY };
      bridge.dragStart(p.id, drag.grabDx, drag.grabDy);
    }
  });
  function releasePress(e) {
    if (!press) return;
    const { p, dragging, samples } = press;
    press = null;
    try { cv.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    if (!dragging) {
      if (cardFor === p.id) closeCard();
      else {
        if (p.s.state !== "alert") p.inst.poke = 0.9;
        openCard(p);
      }
      return;
    }
    // Throw velocity from the last ~120 ms of movement, in screen pixels per second.
    const a = samples[0], z = samples[samples.length - 1];
    const span = Math.max(16, z.t - a.t) / 1000;
    let vx = (z.x - a.x) / span, vy = (z.y - a.y) / span;
    if (performance.now() - z.t > 80) { vx = 0; vy = 0; }
    const speed = Math.hypot(vx, vy);
    if (speed > 2600) { vx *= 2600 / speed; vy *= 2600 / speed; }
    p.held = false;
    bridge.dragEnd(p.id, vx, vy);
  }
  cv.addEventListener("pointerup", releasePress);
  cv.addEventListener("pointercancel", releasePress);
  // Safety net: if the release happens somewhere we never hear about, still end the drag so the
  // overlay doesn't stay in mouse-catching mode.
  cv.addEventListener("lostpointercapture", releasePress);

  // ---------- card ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function openCard(p) {
    cardFor = p.id;
    cardAwaySince = 0;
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

    // Where the next step happens in the agent's own window, the only control is a way to get there.
    const goTo = (verb) => {
      if (!s.host || !bridge.focusHost) return;
      const go = el("button", "go", `去 ${s.host} ${verb}`);
      go.addEventListener("click", () => { bridge.focusHost(s.id); closeCard(); });
      card.append(go);
    };
    if (pending && pending.kind) {
      card.append(el("div", "ask", pending.kind === "plan" ? "等你确认计划" : "在问你"));
      if (pending.plan) card.append(el("pre", "cmd", pending.plan));
      for (const q of pending.questions || []) {
        card.append(el("div", "q", q.q));
        // Plain text, not chips: the options are picked in the agent's window, not here.
        if (q.options.length) card.append(el("div", "opts", q.options.join(" / ")));
      }
      goTo(pending.kind === "plan" ? "确认" : "回答");
    } else if (pending && !pending.external) {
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
      goTo("批准");
    } else {
      let text = STATE_LABEL[s.state] || s.state;
      if (s.state === "busy" && s.tool) text = (s.tool.verb || s.tool.name) + (s.tool.text ? "：" + s.tool.text : "");
      card.append(el("div", "st", text));
      if (s.step && STEP_STATES.includes(s.state)) card.append(el("div", "msg", "步骤 " + s.step));
      if (s.task) card.append(el("div", "msg", "任务：" + s.task));
    }
    const bg = s.background || [];
    if (bg.length) {
      card.append(el("div", "muted small", "后台"));
      for (const t of bg.slice(0, 6)) card.append(el("div", "bgline", bgLine(t)));
      if (bg.length > 6) card.append(el("div", "muted small", `另有 ${bg.length - 6} 个`));
    } else if (s.subagents && s.subagents.length) {
      card.append(el("div", "muted small", "subagent：" + s.subagents.map((a) => a.type || "agent").join("、")));
    }
    for (const c of (s.crons || []).slice(0, 3)) {
      card.append(el("div", "muted small", `定时唤醒 ${c.schedule}${c.recurring ? "，循环" : ""}${c.prompt ? "：" + c.prompt : ""}`));
    }
    const links = el("div", "links");
    const open = el("button", "link", "在 VS Code 打开项目");
    open.addEventListener("click", () => bridge.openProject(s.cwd));
    const bye = el("button", "link bye", "下线");
    bye.addEventListener("click", () => { closeCard(); bridge.closeSession(s.id); });
    links.append(open, bye);
    card.append(links);
    card.hidden = false;
    positionCard(performance.now() / 1000);
  }

  function positionCard(T) {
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
    const pending = p.s.pending;
    const count = card.querySelector(".count");
    if (count && pending && pending.expiresAt) {
      const secs = Math.max(0, Math.ceil((pending.expiresAt - Date.now()) / 1000));
      count.textContent = "还剩 " + secs + " 秒，之后交回原窗口处理";
    }
    // Info cards (no approval pending) fold away once the cursor has been elsewhere for a while.
    if (!pending) {
      const r = card.getBoundingClientRect();
      const far = cursor.x < r.left - 120 || cursor.x > r.right + 120 || cursor.y < r.top - 120 || cursor.y > r.bottom + 120;
      if (!far) cardAwaySince = 0;
      else if (!cardAwaySince) cardAwaySince = T;
      else if (T - cardAwaySince > 4) closeCard();
    }
  }

  // ---------- wiring ----------
  if (bridge.onWorld) bridge.onWorld((w) => { world = w; });
  bridge.onState(sync);
  bridge.onCursor((p) => { cursor = p; });
  bridge.onSettings((s) => {
    const wasLined = settings.align;
    settings = Object.assign({}, settings, s);
    // Out of the line, each pet picks a fresh spot in its own area rather than walking back to an old one.
    if (wasLined && !settings.align) for (const p of pets.values()) { p.target = null; p.nextMove = null; }
  });
  if (bridge.onAvoid) bridge.onAvoid((rect) => { avoid = rect; });
  if (bridge.onDrag) bridge.onDrag((d) => {
    drag = d;
    if (!d) for (const p of pets.values()) p.held = false;
  });
  if (bridge.onPetArrive) bridge.onPetArrive((a) => {
    const p = pets.get(a.id);
    if (p) applyArrival(p, a);
    else arrivals.set(a.id, a);
  });
  if (bridge.onResetHomes) bridge.onResetHomes(() => {
    for (const p of pets.values()) { p.home = null; p.target = null; }
    lineup = [];
  });
  if (bridge.onFocusPet) bridge.onFocusPet((id) => {
    const p = pets.get(id);
    if (!p) return;
    if (p.s.state !== "alert") p.inst.poke = 0.9;
    openCard(p);
  });
  resize();
  bridge.ready();
  requestAnimationFrame(frame);
})();
