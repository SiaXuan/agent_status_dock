// Crayon monster rendering for the overlay (ported from design/crayon-pets.html).
// Classic script on purpose: works from file:// in both Electron and a plain browser. Exposes window.Pets.
(function () {
  "use strict";

  const INK = "#1E2433", PAPER = "#FFFDF7", CREAM = "#F6E7CF", VOID = "#161A24", SWEAT = "#7EC8F0";
  // Body color per project (hashed); species shape per project type.
  const COLORS = [
    { b: "#4BA3D9", s: "#2B78AE" }, { b: "#8A6FC2", s: "#634C9C" }, { b: "#3FA58F", s: "#277865" },
    { b: "#F06C8F", s: "#C2486B" }, { b: "#8CC63F", s: "#5E9A1E" }, { b: "#F28C28", s: "#C4660F" },
    { b: "#F2B134", s: "#C48712" }, { b: "#E4572E", s: "#B5391A" },
  ];
  const TEMPLATES = {
    fe: { sh: { n: 2.4, a: .78, b: 1.2 }, S: 30, eyes: "white2", top: "tuft", skin: "plain", arms: { len: .8, w: .12 }, legs: true, tail: null, mouth: "smile", blush: true, acc: "#F2B134" },
    be: { sh: { n: 4, a: 1.05, b: .88 }, S: 32, eyes: "white2", top: "horns", skin: "belly", arms: { len: .36, w: .17 }, legs: true, tail: null, mouth: "teeth", blush: false, acc: CREAM },
    da: { sh: { n: 2, a: 1, b: 1 }, S: 30, eyes: "dots2", top: "none", skin: "spiky", arms: null, legs: false, tail: null, mouth: "o", blush: true, acc: CREAM },
    ops: { sh: { n: 2.6, a: 1.05, b: 1 }, S: 31, eyes: "white2", top: "horns", skin: "shaggy", arms: { len: .38, w: .15 }, legs: true, tail: null, mouth: "wide", blush: false, acc: CREAM },
    mo: { sh: { n: 3, a: 1.05, b: .8 }, S: 32, eyes: "stalks", top: "none", skin: "plain", arms: { len: .4, w: .15 }, legs: true, tail: "short", mouth: "teeth", blush: false, acc: CREAM },
    doc: { sh: { n: 2.3, a: .95, b: 1 }, S: 31, eyes: "one", top: "sprout", skin: "plain", arms: { len: .36, w: .15 }, legs: true, tail: "long", mouth: "smile", blush: true, acc: "#F2B134" },
    misc: { sh: { n: 2.2, a: .85, b: 1.02 }, S: 31, eyes: "dots2", top: "ears", skin: "spots", arms: { len: .36, w: .15 }, legs: true, tail: "short", mouth: "buck", blush: true, acc: "#E4572E" },
  };
  const TYPE_LABEL = { fe: "前端", be: "后端", da: "数据 / ML", ops: "基础设施", mo: "移动端", doc: "文档 / 写作", misc: "其他" };
  const SPECIES_NAME = { fe: "长臂高个", be: "方块大嘴", da: "刺球", ops: "长毛怪", mo: "眼柄怪", doc: "独眼", misc: "斑点豆" };
  const K = 72;

  function rng(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function easeBack(x) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  function easeOut(x) { return 1 - Math.pow(1 - x, 3); }
  function easeIn(x) { return x * x * x; }
  function clamp01(x) { return Math.min(1, Math.max(0, x)); }
  function bz(a, b, c, d, u) { const v = 1 - u; return [v * v * v * a[0] + 3 * v * v * u * b[0] + 3 * v * u * u * c[0] + u * u * u * d[0], v * v * v * a[1] + 3 * v * v * u * b[1] + 3 * v * u * u * c[1] + u * u * u * d[1]]; }

  // Static paper grain punched out of each creature (destination-out). It moves with the creature, so nothing shimmers.
  function makeGrain() {
    const g = document.createElement("canvas"); g.width = g.height = 96; const x = g.getContext("2d");
    for (let i = 0; i < 900; i++) { x.fillStyle = "rgba(0,0,0," + (.25 + Math.random() * .65) + ")"; const s = .5 + Math.random() * 1.3; x.fillRect(Math.random() * 96, Math.random() * 96, s, s); }
    x.lineCap = "round";
    for (let i = 0; i < 80; i++) { x.strokeStyle = "rgba(0,0,0," + (.12 + Math.random() * .25) + ")"; x.lineWidth = .5 + Math.random() * .7; const px = Math.random() * 96, py = Math.random() * 96, l = 3 + Math.random() * 7, a = -.6 + Math.random() * .3; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke(); }
    return g;
  }
  const GRAIN = makeGrain();

  function prep(sp, seed) {
    const r = rng(seed);
    const hz = [[2, .025, r() * 6.28], [3, .018, r() * 6.28], [5, .01, r() * 6.28], [9, .006, r() * 6.28]];
    sp.pts = [];
    for (let j = 0; j < K; j++) { const th = j / K * 6.2832, cs = Math.cos(th), sn = Math.sin(th); let rr = 1; hz.forEach((h) => { rr += h[1] * Math.sin(h[0] * th + h[2]); }); sp.pts.push([sp.sh.a * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / sp.sh.n) * rr, sp.sh.b * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / sp.sh.n) * rr]); }
    sp.ring = []; const nr = sp.skin === "spiky" ? 30 : 20; for (let j = 0; j < nr; j++) sp.ring.push({ i: Math.floor(j / nr * K) % K, l: r() });
    sp.shag = []; for (let j = 0; j < 80; j++) sp.shag.push({ i: Math.floor(r() * K), l: r(), ph: r() * 6.28 });
    sp.fringe = []; for (let j = 0; j < 16; j++) sp.fringe.push({ x: (j / 15 - .5) * 1.8, j: (r() - .5) * .35, l: r(), ph: r() * 6.28 });
    sp.spots = [[-.62, -.5, .08], [.55, -.62, .06], [.6, .35, .09], [-.5, .4, .07], [.15, .62, .06]];
    sp.jag = []; for (let j = 0; j < 22; j++) sp.jag.push(.84 + r() * .28);
    sp.specks = []; for (let j = 0; j < 7; j++) sp.specks.push([(r() - .5) * 1.6, (r() - .5) * 1.6, .5 + r() * .9]);
    sp.side = seed & 1 ? 1 : -1;
  }

  function makeSpecies(type, colorIdx, seedStr) {
    const key = TEMPLATES[type] ? type : "misc";
    const sp = Object.assign({ key }, JSON.parse(JSON.stringify(TEMPLATES[key])));
    sp.c = COLORS[((colorIdx % COLORS.length) + COLORS.length) % COLORS.length];
    prep(sp, hashStr(String(seedStr || key)));
    return sp;
  }

  function makeCreature(sp, hop) {
    const S0 = sp.S * (hop ? .5 : 1);
    return {
      sp, hop, x: 0, gy: 0, t0: Math.random() * 10, puff: 0, poke: 0, earA: .25, arm: [.35, .35], tp: null, fall: 0, roll: 0, fringe: 0,
      stalk: [0, 0], blinkAt: 1 + Math.random() * 3, born: performance.now() / 1000, em: {}, sid: null, sparked: false, prevPh: 0, leaving: 0,
      L: null, pr: 0, LW: Math.ceil(S0 * 5.6), LH: Math.ceil(S0 * 4.4 + 34),
    };
  }
  function ensureLayer(I, pr) {
    if (I.L && I.pr === pr) return;
    const c = document.createElement("canvas"); c.width = Math.ceil(I.LW * pr); c.height = Math.ceil(I.LH * pr);
    I.L = c.getContext("2d"); I.grain = I.L.createPattern(GRAIN, "repeat"); I.pr = pr;
  }

  function nrm(sp, p) { const a = sp.sh.a, b = sp.sh.b, n = sp.sh.n, nx = Math.sign(p[0]) * Math.pow(Math.abs(p[0] / a), n - 1) / a, ny = Math.sign(p[1]) * Math.pow(Math.abs(p[1] / b), n - 1) / b, m = Math.hypot(nx, ny) || 1; return [nx / m, ny / m]; }
  function topAt(sp, S, cy, x) { const a = sp.sh.a * S, b = sp.sh.b * S, u = Math.min(.98, Math.abs(x) / a); return cy - b * Math.pow(1 - Math.pow(u, sp.sh.n), 1 / sp.sh.n); }
  function bodyPath(L, sp, S, cy) { L.beginPath(); sp.pts.forEach((p, i) => { const x = p[0] * S, y = cy + p[1] * S; if (i) L.lineTo(x, y); else L.moveTo(x, y); }); L.closePath(); }
  function faceGeom(sp, S, cy) { const ey = cy - S * (sp.sh.b > 1.1 ? .35 : .18); const my = sp.eyes === "one" ? ey + S * .42 : sp.eyes === "stalks" ? cy - S * .05 : ey + S * .3; return { ey, my }; }

  // ---------- poses: shared state signals first, then each species' own way of doing it ----------
  function sleepPose(P, t) { P.sx = 1.1; P.sy = .86 + .03 * Math.sin(t * 1.8); P.earT = .8; P.mode = "closed"; P.arms = [.15, .15]; P.mouth = "small"; P.fringe = 1; P.stalks = [-.7, .7]; P.zz = true; }
  function wave(P, sp, t) { const up = 2.6 + Math.sin(t * 10) * .35; P.arms = sp.side < 0 ? [up, .35] : [.35, up]; }
  function pose(I, st, t, stT) {
    const sp = I.sp, k = sp.key, s = Math.sin;
    const P = { off: 0, sx: 1, sy: 1, tilt: 0, shx: 0, arms: [.35, .35], armDirect: false, akimbo: false, hold: false, earT: .25, mode: "open", pt: 0, fall: 0, roll: 0, stalks: [0, 0], mouth: null, fringe: 0, shake: 0, scan: null, step: false, stomp: false, food: 0, belly: 0, brow: 0, flush: 0, anger: 0, think: false, bigSweat: false, quiver: 0, zz: false };
    if (st === "spawn" || st === "idle") { P.sy = 1 + .02 * s(t * 2); P.sx = 1 / P.sy; if (stT > 1.6 && stT < 3.4) { wave(P, sp, t); P.mode = "happy"; P.mouth = "smile"; } }
    else if (st === "walk") { const b = Math.abs(s(t * 10)); P.off = -b * 3; P.step = true; P.arms = [.6 + s(t * 10) * .3, .6 - s(t * 10) * .3]; if (k === "da") P.roll = s(t * 6) * .25; }
    else if (st === "run") { const b = Math.abs(s(t * 13)); P.off = -b * 8; P.step = true; P.arms = [2.3 + s(t * 16) * .4, 2.3 - s(t * 16) * .4]; P.mouth = "open"; P.earT = .05; if (k === "da") P.roll = s(t * 8) * .4; }
    else if (st === "think") { P.tilt = .2 * sp.side + s(t * .8) * .03; P.scan = [Math.cos(t * 2.6), s(t * 2.6) * .8]; P.mouth = "flat"; P.earT = .35; P.think = true; P.stalks = [s(t * .9) * .4, s(t * 1.1 + 2) * .4]; }
    else if (st === "busy") { const b = Math.abs(s(t * 8)); P.off = -b * 5; P.sx = 1 + .06 * (1 - b); P.sy = 1 / P.sx; P.earT = .15; P.arms = [1.2 + s(t * 14) * .5, 1.2 + s(t * 14 + Math.PI) * .5]; P.step = true; P.flush = 1; P.mouth = "pant"; P.quiver = 1; }
    else if (st === "wait") { P.tilt = s(t * 1.5) * .06; P.earT = .3; const up = 2.5 + s(t * 5) * .25; P.arms = sp.side < 0 ? [up, .35] : [.35, up]; P.mouth = "o"; }
    else if (st === "alert") {
      const ang = clamp01((stT - 4) / 2), b = Math.abs(s(t * 4.5)), sq = 1 + .1 * Math.pow(1 - b, 3);
      P.off = -b * 14 * (1 - .6 * ang); P.sx = sq * (1 + .3 * ang); P.sy = (1 / sq) * (1 + .3 * ang); P.earT = .02 + .6 * ang; P.pt = .12;
      P.arms = [2.6 + s(t * 16) * .3, 2.6 + s(t * 16 + 1) * .3]; P.mouth = ang > .6 ? "pout" : "open"; P.anger = ang; P.brow = ang; P.flush = ang; if (ang > .5) P.akimbo = true;
    }
    else if (st === "compact") {
      const ph = stT % 4.5;
      if (ph < 2.5) { P.mouth = Math.floor(ph * 6) % 2 ? "chomp" : "flat"; P.food = 1 - ph / 2.5 * .85; P.belly = ph / 2.5; }
      else if (ph < 3) { P.mouth = "flat"; P.mode = "happy"; P.belly = 1; }
      else if (ph < 3.6) { const q = (ph - 3) / .6; P.belly = (1 - q) - s(q * Math.PI) * .12; P.mouth = "o"; }
      else { P.mode = "happy"; P.mouth = "smile"; }
      P.hold = P.food > 0; P.sx *= 1 + .22 * P.belly; P.sy *= 1 + .12 * P.belly;
    }
    else if (st === "done") {
      if (stT < 1.6) { P.mode = "happy"; P.off = -Math.abs(s(t * 6)) * 8; P.arms = [2.6 + s(t * 10) * .3, 2.6 + s(t * 10 + 1) * .3]; P.mouth = "smile"; }
      else if (stT < 3) { const q = (stT - 1.6) / 1.4, y = s(Math.min(1, q * 1.3) * Math.PI); P.sx = 1 - .08 * y; P.sy = 1 + .12 * y; P.arms = [.35 + 2.5 * y, .35 + 2.5 * y]; P.mode = "closed"; P.mouth = y > .2 ? "yawn" : "small"; P.earT = .25 + .4 * q; }
      else sleepPose(P, t);
    }
    else if (st === "sleep") sleepPose(P, t);
    else if (st === "puff") { P.pt = 1; P.shx = s(t * 30) * .8; P.earT = 1.15; P.mode = "shock"; P.arms = [1.6, 1.6]; P.mouth = "zig"; }
    else if (st === "faint") { P.fall = 1; P.mode = "dizzy"; P.arms = [.25, .25]; P.earT = .9; P.mouth = "wavy"; P.stalks = [-.9, .9]; }
    else if (st === "leave") { if (stT < .5) { wave(P, sp, t); P.mode = "happy"; P.mouth = "smile"; } }
    // Carried by the cursor: dangles and kicks, swinging with the drag.
    else if (st === "held") { P.tilt = I.swing || 0; P.arms = [2.75 + s(t * 9) * .15, 2.75 - s(t * 9) * .15]; P.step = true; P.mouth = "o"; P.earT = .05; P.stalks = [s(t * 7) * .4, -s(t * 7) * .4]; }
    // Thrown: tumbles through the air.
    else if (st === "fly") { P.spin = I.spin || 0; P.arms = [2.4, 2.4]; P.mode = "effort"; P.mouth = "open"; P.earT = 1; P.pt = .3; }
    // Just landed: squash, then pop back.
    else if (st === "land") { const q = clamp01(stT / .35), b = Math.sin(q * Math.PI); P.sx = 1 + .28 * b; P.sy = 1 - .25 * b; P.mode = "closed"; P.mouth = "flat"; }

    if (st === "busy") {
      if (k === "fe") { P.armDirect = true; P.arms = [t * 9, t * 9 + Math.PI]; P.tilt = s(t * 4.5) * .1; P.off = -Math.abs(s(t * 9)) * 4; }
      else if (k === "be") { P.off = 0; P.sx = 1; P.sy = 1; P.tilt = s(t * 7) * .08; P.stomp = true; P.step = false; P.arms = [.9 + s(t * 7) * .5, .9 - s(t * 7) * .5]; P.mode = "effort"; P.mouth = "clench"; }
      else if (k === "da") { P.roll = s(t * 3.2) * .85; P.off = 0; P.sx = 1; P.sy = 1; P.step = false; }
      else if (k === "ops") { const burst = Math.pow(Math.max(0, s(t * 2.2)), 3); P.shx = s(t * 30) * 3 * burst; P.shake = Math.max(.25, burst); P.off = -Math.abs(s(t * 8)) * 2; P.sx = 1; P.sy = 1; if (burst > .3) { P.mode = "effort"; P.mouth = "clench"; } else P.mouth = "wide"; }
      else if (k === "mo") { P.stalks = [s(t * 4.1) * .8, s(t * 5.3 + 1) * .8]; P.scan = [s(t * 6.3), Math.cos(t * 4.4) * .6]; P.arms = [1.6 + s(t * 11) * .7, 1.6 + s(t * 11 + 2) * .7]; }
      else if (k === "doc") { P.off = 0; P.sx = 1; P.sy = 1; P.tilt = s(t * 3) * .14; P.scan = [s(t * 5), .2]; P.step = false; P.arms = [2.75 + s(t * 9) * .08, 2.75 + s(t * 9 + 1) * .08]; P.bigSweat = true; P.mouth = "wavy"; }
      else if (k === "misc") { const b = Math.abs(s(t * 9)); P.off = -b * 12; P.sx = 1 + .1 * Math.pow(1 - b, 3); P.sy = 1 / P.sx; P.arms = [2 + s(t * 18) * .8, 2 - s(t * 18) * .8]; P.mode = "effort"; }
    }
    if (st === "wait" && k === "be") { P.akimbo = true; P.mouth = "flat"; P.tilt = 0; }
    if (st === "done" && stT < 1.6) {
      if (k === "fe") { const p = (t % 2) / 2; if (p < .4) P.sx = Math.cos(p / .4 * Math.PI * 2); }
      if (k === "da") P.off = -Math.abs(s(t * 5)) * 14;
      if (k === "mo") P.stalks = [s(t * 8) * .3, -s(t * 8) * .3];
      if (k === "doc") P.off = -6 - s(t * 3) * 3;
      if (k === "misc") wave(P, sp, t);
    }
    return P;
  }
  // Subagent hopper: same body and head features, no limbs, keeps bouncing next to its parent.
  function hopPose(I, st, t, stT) {
    const P = pose(I, st, t, stT); P.roll = 0; P.akimbo = false; P.hold = false; P.armDirect = false;
    let R = { busy: [2.6, 15], wait: [1, 4], alert: [2.4, 20], think: [.6, 3], idle: [.8, 5], walk: [2.5, 8], run: [3, 14] }[st];
    if (st === "done" && stT < 1.6) R = [1.5, 11];
    P.hx = 0;
    if (R) {
      const hh = (t * R[0]) % 1; P.off = -Math.sin(Math.PI * hh) * R[1] * (1 - .6 * P.anger);
      const land = hh < .1 || hh > .9, sq = land ? 1.16 : .95; P.sx = sq * (1 + .3 * P.anger); P.sy = (1 / sq) * (1 + .3 * P.anger);
      P.hx = Math.sin(t * R[0] * .5) * 10; P.tilt = 0; P.shx = 0; if (st === "done") P.sx *= Math.cos(hh * Math.PI * 2);
    }
    return P;
  }

  // ---------- body parts ----------
  function tailTarget(st, t) {
    const sw = Math.sin(t * (st === "busy" ? 9 : 1.4));
    if (st === "busy" || st === "walk" || st === "run") return [[.5, -.1], [.65 + sw * .3, -.7], [.4 + sw * .5, -1]];
    if (st === "wait") return [[.55, -.25], [.9, -1], [.45 + sw * .08, -1.1]];
    if (st === "alert") return [[.3, -.25], [.32, -.85], [.22 + Math.sin(t * 30) * .03, -1.2]];
    if (st === "done" || st === "idle" || st === "spawn") return [[.35, -.25], [.4, -.9], [.15 + sw * .12, -1.15]];
    if (st === "sleep" || st === "faint") return [[.45, .35], [.8, .6], [1.1, .6]];
    if (st === "think" || st === "compact") return [[.5, -.2], [.75, -.8], [.5 + sw * .1, -1.05]];
    return [[.25, -.3], [.3, -.85], [.28, -1.3]];
  }
  function drawTail(L, sp, I, S, cy, pf, t, st) {
    const c = sp.c, ts = -sp.side, a = sp.sh.a * S, b = sp.sh.b * S;
    L.strokeStyle = c.b; L.fillStyle = c.b; L.lineCap = "round";
    if (sp.tail === "short") {
      const wig = (st === "busy" || st === "alert" || st === "run") ? Math.sin(t * 16) * S * .06 : 0, x = ts * a * .98 + wig, y = cy + b * .55, r = S * .13 * (1 + pf * .5);
      L.beginPath(); L.arc(x, y, r, 0, 7); L.fill();
      L.lineWidth = S * .05; L.beginPath();
      for (let k = 0; k < 5; k++) { const an = (ts > 0 ? -1.2 : Math.PI + 1.2) + ts * k * .6; L.moveTo(x + Math.cos(an) * r * .8, y + Math.sin(an) * r * .8); L.lineTo(x + Math.cos(an) * (r + S * .06 * (1 + pf * 2)), y + Math.sin(an) * (r + S * .06 * (1 + pf * 2))); }
      L.stroke(); return;
    }
    const ax = ts * a * .75, ay = cy + b * .45, tp = I.tp, P0 = [ax, ay], P1 = [ax + ts * tp[0][0] * S, ay + tp[0][1] * S], P2 = [ax + ts * tp[1][0] * S, ay + tp[1][1] * S], P3 = [ax + ts * tp[2][0] * S, ay + tp[2][1] * S];
    L.lineWidth = S * .12 * (1 + pf * .6); L.beginPath(); L.moveTo(ax, ay); L.bezierCurveTo(P1[0], P1[1], P2[0], P2[1], P3[0], P3[1]); L.stroke();
    const q = bz(P0, P1, P2, P3, .93); let dx = P3[0] - q[0], dy = P3[1] - q[1]; const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
    L.fillStyle = sp.acc; L.beginPath(); L.moveTo(P3[0] - dy * S * .11, P3[1] + dx * S * .11); L.lineTo(P3[0] + dx * S * .2 * (1 + pf), P3[1] + dy * S * .2 * (1 + pf)); L.lineTo(P3[0] + dy * S * .11, P3[1] - dx * S * .11); L.closePath(); L.fill();
  }
  function drawLimbs(L, sp, I, S, cy, t, P) {
    const a = sp.sh.a * S, b = sp.sh.b * S; L.strokeStyle = sp.c.b; L.lineCap = "round";
    if (sp.legs) {
      L.lineWidth = S * .17; L.beginPath();
      [-1, 1].forEach((sd, k) => { let lift = 0; if (P.stomp) lift = Math.max(0, Math.sin(t * 7) * (k ? -1 : 1)) * .2 * S; else if (P.step) lift = Math.max(0, Math.sin(t * 14 + k * Math.PI)) * .08 * S; const x = sd * a * .38; L.moveTo(x, cy + b * .8); L.lineTo(x, -S * .08 - lift); });
      L.stroke();
    }
    if (!sp.arms || P.hold) return;
    const len = sp.arms.len * S; L.lineWidth = sp.arms.w * S; L.beginPath();
    [-1, 1].forEach((sd, k) => {
      const rx = sd * a * .9, ry = cy + S * .12;
      if (P.akimbo) { L.moveTo(rx, ry); L.quadraticCurveTo(sd * (a + S * .42), cy + b * .15, sd * a * .97, cy + b * .5); return; }
      const ang = I.arm[k], ex = rx + sd * Math.sin(ang) * len, ey = ry + Math.cos(ang) * len;
      L.moveTo(rx, ry); L.quadraticCurveTo((rx + ex) / 2 + sd * S * .06, (ry + ey) / 2, ex, ey);
    });
    L.stroke();
  }
  function drop(X, x, y, r, ang, col) { X.save(); X.translate(x, y); X.rotate(ang); X.fillStyle = col; X.beginPath(); X.moveTo(0, -2.4 * r); X.bezierCurveTo(r * 1.1, -r * .8, r, r, 0, r); X.bezierCurveTo(-r, r, -r * 1.1, -r * .8, 0, -2.4 * r); X.fill(); X.restore(); }
  function drawEye(L, x, y, r, style, mode, lx, ly, t, sd) {
    L.lineCap = "round"; L.lineJoin = "round"; const lw = Math.max(1, r * .36);
    if (mode === "closed") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); L.arc(x, y - r * .2, r * .62, .15 * Math.PI, .85 * Math.PI); L.stroke(); return; }
    if (mode === "happy") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); L.arc(x, y + r * .35, r * .62, 1.15 * Math.PI, 1.85 * Math.PI); L.stroke(); return; }
    if (mode === "blink") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); L.moveTo(x - r * .65, y); L.lineTo(x + r * .65, y); L.stroke(); return; }
    if (mode === "effort") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); if (!sd) { L.moveTo(x - r * .7, y - r * .2); L.lineTo(x - r * .25, y + r * .2); L.lineTo(x + r * .25, y - r * .2); L.lineTo(x + r * .7, y + r * .2); } else { const d = -sd; L.moveTo(x - d * r * .55, y - r * .5); L.lineTo(x + d * r * .45, y); L.lineTo(x - d * r * .55, y + r * .5); } L.stroke(); return; }
    if (mode === "dizzy") { L.strokeStyle = INK; L.lineWidth = Math.max(1, r * .26); L.beginPath(); for (let i = 0; i <= 26; i++) { const an = i / 26 * Math.PI * 4 + t * 3, rr = r * .95 * i / 26, px = x + Math.cos(an) * rr, py = y + Math.sin(an) * rr; if (i) L.lineTo(px, py); else L.moveTo(px, py); } L.stroke(); return; }
    if (mode === "shock") { L.fillStyle = PAPER; L.beginPath(); L.arc(x, y, r * 1.05, 0, 7); L.fill(); L.fillStyle = INK; L.beginPath(); L.arc(x, y, r * .28, 0, 7); L.fill(); return; }
    if (style === "dot") { L.fillStyle = INK; L.beginPath(); L.ellipse(x + lx * r * .3, y + ly * r * .3, r * .62, r * .7, 0, 0, 7); L.fill(); return; }
    L.fillStyle = PAPER; L.beginPath(); L.arc(x, y, r, 0, 7); L.fill();
    const pr = r * .42; L.fillStyle = INK; L.beginPath(); L.arc(x + lx * (r - pr) * .65, y + ly * (r - pr) * .65, pr, 0, 7); L.fill();
  }
  function drawTop(L, sp, I, S, cy, t, mode, lx, ly, st) {
    const a = sp.sh.a * S, c = sp.c;
    if (sp.top === "horns") {
      [-1, 1].forEach((sd) => { const x = sd * a * .48, y = topAt(sp, S, cy, x) + S * .06; L.save(); L.translate(x, y); L.rotate(sd * .3); L.fillStyle = CREAM; L.beginPath(); L.moveTo(-S * .11, 0); L.quadraticCurveTo(-S * .09 + sd * S * .03, -S * .28, sd * S * .09, -S * .4); L.quadraticCurveTo(S * .03, -S * .2, S * .11, 0); L.closePath(); L.fill(); L.restore(); });
    } else if (sp.top === "ears") {
      [-1, 1].forEach((sd) => { let ang = I.earA; if (st === "wait" && sd === sp.side) ang += Math.pow(Math.max(0, Math.sin(t * 2.7)), 12) * .45; const x = sd * a * .5, y = topAt(sp, S, cy, x) + S * .1; L.save(); L.translate(x, y); L.rotate(sd * ang); L.fillStyle = c.b; L.beginPath(); L.moveTo(-S * .22, S * .05); L.quadraticCurveTo(-S * .08, -S * .3, 0, -S * .42); L.quadraticCurveTo(S * .08, -S * .3, S * .22, S * .05); L.closePath(); L.fill(); L.fillStyle = c.s; L.globalAlpha = .5; L.beginPath(); L.moveTo(-S * .1, -S * .02); L.quadraticCurveTo(-S * .04, -S * .2, 0, -S * .27); L.quadraticCurveTo(S * .04, -S * .2, S * .1, -S * .02); L.closePath(); L.fill(); L.globalAlpha = 1; L.restore(); });
    } else if (sp.top === "tuft") {
      L.strokeStyle = c.b; L.lineWidth = S * .07; L.lineCap = "round"; L.beginPath();
      [-1, 0, 1].forEach((k) => { const x = k * S * .07, y = topAt(sp, S, cy, x) + S * .04, sw = Math.sin(t * 3 + k) * S * .02; L.moveTo(x, y); L.quadraticCurveTo(x + k * S * .04 + sw, y - S * .16, x + k * S * .1 + S * .04 + sw, y - S * .26 * (1 + I.puff * .6)); });
      L.stroke();
    } else if (sp.top === "sprout") {
      const y = topAt(sp, S, cy, 0) + S * .04; L.save(); L.translate(0, y); L.rotate((I.earA - .25) * .9 + Math.sin(t * 2) * .08);
      L.strokeStyle = c.b; L.lineWidth = S * .07; L.lineCap = "round"; L.beginPath(); L.moveTo(0, 0); L.quadraticCurveTo(S * .02, -S * .25, S * .14, -S * .36); L.stroke();
      L.fillStyle = sp.acc; L.beginPath(); L.arc(S * .16, -S * .38, S * .08, 0, 7); L.fill(); L.restore();
    }
    if (sp.eyes === "stalks") {
      [-1, 1].forEach((sd, k) => {
        const x = sd * a * .34, y = topAt(sp, S, cy, x) + S * .05, ang = sd * .22 + I.stalk[k], Ls = S * .5, tx = x + Math.sin(ang) * Ls, ty = y - Math.cos(ang) * Ls, wob = Math.sin(t * 3 + k) * S * .03;
        L.strokeStyle = c.b; L.lineWidth = S * .1; L.lineCap = "round"; L.beginPath(); L.moveTo(x, y + S * .05); L.quadraticCurveTo(x + Math.sin(ang) * Ls * .5 + wob, y - Math.cos(ang) * Ls * .5, tx, ty); L.stroke();
        L.fillStyle = c.b; L.beginPath(); L.arc(tx, ty, S * .2, 0, 7); L.fill();
        drawEye(L, tx, ty, S * .15, "white", mode, lx, ly, t, sd);
      });
    }
  }
  function drawSpikes(L, sp, S, cy, k, t, quiver) {
    L.fillStyle = sp.c.b; L.beginPath();
    sp.ring.forEach((f) => { const p = sp.pts[f.i]; if (p[1] > sp.sh.b * .72) return; const nn = nrm(sp, p), h = S * (.14 + f.l * .08) * k * (1 + quiver * .12 * Math.sin(t * 40 + f.i)), x = p[0] * S * .95, y = cy + p[1] * S * .95, w = S * .07; L.moveTo(x - nn[1] * w, y + nn[0] * w); L.lineTo(x + nn[0] * h, y + nn[1] * h); L.lineTo(x + nn[1] * w, y - nn[0] * w); L.closePath(); });
    L.fill();
  }
  function drawShag(L, sp, S, cy, pf, t, shake, front, fringe) {
    const a = sp.sh.a, b = sp.sh.b; L.lineCap = "round";
    if (!front) {
      L.strokeStyle = sp.c.b; L.lineWidth = S * .08; L.beginPath();
      sp.shag.forEach((f) => {
        const p = sp.pts[f.i]; if (p[1] > b * .85) return; const nn = nrm(sp, p), x = p[0] * S * .9, y = cy + p[1] * S * .9;
        let dx = nn[0] * .7, dy = nn[1] * .35 + 1; if (pf > .05) { dx = dx * (1 - pf) + nn[0] * pf * 1.5; dy = dy * (1 - pf) + nn[1] * pf * 1.5; }
        const an = Math.atan2(dy, dx) + Math.sin(t * 25 + f.ph) * .3 * shake + Math.sin(t * 1.5 + f.ph) * .04, Ln = S * (.22 + f.l * .2) * (1 + pf * .5);
        L.moveTo(x, y); L.quadraticCurveTo(x + Math.cos(an) * Ln * .5 + nn[0] * S * .03, y + Math.sin(an) * Ln * .5, x + Math.cos(an) * Ln, y + Math.sin(an) * Ln);
      });
      L.stroke(); return;
    }
    const fl = S * (.4 + fringe * .45) * (1 - pf * .6);
    [[sp.c.b, 1], [sp.c.s, .45]].forEach((cc, pass) => {
      L.strokeStyle = cc[0]; L.globalAlpha = cc[1]; L.lineWidth = S * (pass ? .04 : .08); L.beginPath();
      sp.fringe.forEach((f, i) => { if (pass && i % 3) return; const x = f.x * a * S * .75, y = topAt(sp, S, cy, x) + S * .04, an = Math.PI / 2 + f.j + Math.sin(t * 25 + f.ph) * .25 * shake, Ln = fl * (.75 + f.l * .4); L.moveTo(x, y); L.lineTo(x + Math.cos(an) * Ln, y + Math.sin(an) * Ln); });
      L.stroke();
    });
    L.globalAlpha = 1;
  }
  function teeth(L, x0, x1, y, h, dir, n) { const w = (x1 - x0) / n; L.fillStyle = PAPER; L.beginPath(); for (let i = 0; i < n; i++) { L.moveTo(x0 + i * w, y); L.lineTo(x0 + (i + .5) * w, y + dir * h); L.lineTo(x0 + (i + 1) * w, y); } L.fill(); }
  function halfOpen(L, my, w, h) { L.beginPath(); L.moveTo(-w, my); L.lineTo(w, my); L.ellipse(0, my, w, h, 0, 0, Math.PI); L.closePath(); L.fill(); }
  function drawMouth(L, sp, S, my, m, t) {
    L.strokeStyle = INK; L.fillStyle = INK; L.lineWidth = S * .05; L.lineCap = "round"; L.lineJoin = "round";
    const toothy = sp.mouth === "teeth" || sp.mouth === "wide";
    if (m === "smile" && toothy) m = "grin";
    if (m === "zig" && toothy) m = "clench";
    if (m === "smile") { L.beginPath(); L.arc(0, my - S * .07, S * .12, .2 * Math.PI, .8 * Math.PI); L.stroke(); }
    else if (m === "buck") { L.beginPath(); L.arc(0, my - S * .07, S * .13, .2 * Math.PI, .8 * Math.PI); L.stroke(); L.fillStyle = PAPER; L.fillRect(-S * .055, my + S * .035, S * .05, S * .07); L.fillRect(S * .005, my + S * .035, S * .05, S * .07); }
    else if (m === "teeth" || m === "grin") { const w = S * (m === "grin" ? .2 : .16), h = S * (m === "grin" ? .14 : .1); halfOpen(L, my - S * .02, w, h); teeth(L, -w, w, my - S * .02, S * .045, 1, 4); }
    else if (m === "wide") { const w = S * .3; halfOpen(L, my - S * .02, w, S * .12); teeth(L, -w * .8, w * .8, my - S * .02, S * .05, 1, 5); }
    else if (m === "pant") { const o = S * (.06 + .04 * Math.abs(Math.sin(t * 10))); halfOpen(L, my - S * .03, S * .1, o); L.fillStyle = "#F28C9B"; L.beginPath(); L.ellipse(0, my - S * .03 + o * .7, S * .055, S * .03, 0, 0, 7); L.fill(); }
    else if (m === "yawn") { L.beginPath(); L.ellipse(0, my + S * .03, S * .09, S * .15, 0, 0, 7); L.fill(); L.fillStyle = "#F28C9B"; L.beginPath(); L.ellipse(0, my + S * .12, S * .055, S * .04, 0, 0, 7); L.fill(); }
    else if (m === "chomp") { L.beginPath(); L.ellipse(0, my, S * .085, S * .08, 0, 0, 7); L.fill(); }
    else if (m === "pout") { L.beginPath(); L.ellipse(0, my, S * .035, S * .04, 0, 0, 7); L.fill(); }
    else if (m === "o") { L.beginPath(); L.ellipse(0, my, S * .05, S * .06, 0, 0, 7); L.fill(); }
    else if (m === "small") { L.beginPath(); L.ellipse(0, my, S * .035, S * .028, 0, 0, 7); L.fill(); }
    else if (m === "open") { halfOpen(L, my - S * .02, S * .12, S * .13); if (toothy) teeth(L, -S * .12, S * .12, my - S * .02, S * .05, 1, 4); }
    else if (m === "zig") { L.beginPath(); for (let i = 0; i <= 6; i++) { const x = -S * .15 + i / 6 * S * .3, y = my + (i % 2 ? S * .035 : -S * .035); if (i) L.lineTo(x, y); else L.moveTo(x, y); } L.stroke(); }
    else if (m === "clench") { L.beginPath(); L.rect(-S * .18, my - S * .06, S * .36, S * .13); L.fill(); teeth(L, -S * .18, S * .18, my - S * .06, S * .05, 1, 4); teeth(L, -S * .18, S * .18, my + S * .07, S * .05, -1, 4); }
    else if (m === "flat") { L.beginPath(); L.moveTo(-S * .09, my); L.lineTo(S * .09, my); L.stroke(); }
    else { L.beginPath(); for (let i = 0; i <= 8; i++) { const x = -S * .12 + i / 8 * S * .24, y = my + Math.sin(i / 8 * Math.PI * 2) * S * .025; if (i) L.lineTo(x, y); else L.moveTo(x, y); } L.stroke(); }
  }
  function drawFace(L, sp, S, cy, P, mode, lx, ly, t) {
    const a = sp.sh.a * S, fg = faceGeom(sp, S, cy), ey = fg.ey, my = fg.my;
    let dx = 0, r = 0;
    if (sp.eyes === "white2" || sp.eyes === "dots2") {
      const dots = sp.eyes === "dots2"; r = S * (dots ? .14 : (sp.key === "fe" ? .17 : .14)); dx = Math.min(a * .36, S * .36);
      [-1, 1].forEach((sd) => drawEye(L, sd * dx, ey, r, dots ? "dot" : "white", mode, lx, ly, t, sd));
    } else if (sp.eyes === "one") { r = S * .26; drawEye(L, 0, ey, r, "white", mode, lx, ly, t, 0); }
    if (P.brow > 0 && sp.eyes !== "stalks") {
      L.strokeStyle = INK; L.lineWidth = S * .05; L.lineCap = "round"; L.globalAlpha = P.brow; L.beginPath();
      if (sp.eyes === "one") { L.moveTo(-r * 1.1, ey - r * 1.45); L.lineTo(0, ey - r * 1.1); L.lineTo(r * 1.1, ey - r * 1.45); }
      else [-1, 1].forEach((sd) => { L.moveTo(sd * (dx + r * .9), ey - r * 1.6); L.lineTo(sd * (dx - r * .6), ey - r * 1.15); });
      L.stroke(); L.globalAlpha = 1;
    }
    drawMouth(L, sp, S, my, P.mouth || sp.mouth, t);
    const bx = sp.eyes === "one" ? S * .38 : sp.eyes === "stalks" ? a * .55 : dx + S * .17;
    if (P.flush > 0) { L.fillStyle = "rgba(255,90,90," + (.55 * P.flush) + ")"; [-1, 1].forEach((sd) => { L.beginPath(); L.ellipse(sd * bx, ey + S * .16, S * .09, S * .05, 0, 0, 7); L.fill(); }); }
    else if (sp.blush && mode !== "shock" && mode !== "dizzy") { L.fillStyle = "rgba(255,140,150,.5)"; [-1, 1].forEach((sd) => { L.beginPath(); L.ellipse(sd * bx, ey + S * .16, S * .07, S * .04, 0, 0, 7); L.fill(); }); }
    if (P.bigSweat) { const q = (t * .7) % 1; L.globalAlpha = 1 - q * q; drop(L, a * .62, ey - S * .35 + q * S * .35, S * .065, 0, SWEAT); L.globalAlpha = 1; }
  }
  // Arms holding food sit in front of the body, so they use the darker shade to stay visible.
  function drawHold(L, sp, S, cy, holdY, r) {
    if (!sp.arms) return; const a = sp.sh.a * S;
    L.strokeStyle = sp.c.s; L.lineCap = "round"; L.lineWidth = sp.arms.w * S; L.beginPath();
    [-1, 1].forEach((sd) => { const rx = sd * a * .88, ry = cy + S * .15; L.moveTo(rx, ry); L.quadraticCurveTo(sd * a * .8, holdY + S * .08, sd * r * .95, holdY + S * .02); });
    L.stroke();
  }
  function foodR(S, f) { return S * .21 * (.35 + .65 * f); }
  function drawFood(L, S, x, y, f) {
    if (f <= 0) return; const r = foodR(S, f);
    L.fillStyle = PAPER; L.beginPath(); L.arc(x, y, r, 0, 7); L.fill();
    L.strokeStyle = "#B9B09C"; L.lineWidth = Math.max(.8, S * .025); L.beginPath(); L.moveTo(x - r * .6, y - r * .2); L.lineTo(x - r * .1, y + r * .1); L.lineTo(x + r * .5, y - r * .3); L.moveTo(x - r * .3, y + r * .5); L.lineTo(x + r * .2, y + r * .2); L.stroke();
  }
  function star(X, x, y, r, col) { X.fillStyle = col; X.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; X.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr); } X.closePath(); X.fill(); }

  // ---------- screen tear (session start / end) ----------
  function holeR(sp, op) { return [sp.S * 1.15 * op, sp.S * 1.4 * (.7 + .3 * op)]; }
  function holePath(X, cx, cy, rx, ry, jag) { X.beginPath(); jag.forEach((j, i) => { const an = i / jag.length * Math.PI * 2, x = cx + Math.cos(an) * rx * j, y = cy + Math.sin(an) * ry * j; if (i) X.lineTo(x, y); else X.moveTo(x, y); }); X.closePath(); }
  function drawHole(X, sp, hl, t, pr) {
    const S = sp.S; X.save(); X.setTransform(pr, 0, 0, pr, 0, 0);
    if (hl.crack > 0) { X.strokeStyle = VOID; X.lineWidth = 1.8; X.lineJoin = "round"; X.lineCap = "round"; X.beginPath(); const n = 9, len = S * 2.4 * hl.crack, y0 = hl.cy - S * 1.2; for (let i = 0; i <= n; i++) { const y = y0 + len * i / n, x = hl.cx + (i % 2 ? 3.5 : -3.5); if (i) X.lineTo(x, y); else X.moveTo(x, y); } X.stroke(); }
    if (hl.op > 0) {
      const rr = holeR(sp, hl.op), rx = rr[0], ry = rr[1];
      X.fillStyle = "#E4DDCC"; holePath(X, hl.cx, hl.cy, rx + 3, ry + 3, sp.jag); X.fill();
      X.fillStyle = VOID; holePath(X, hl.cx, hl.cy, rx, ry, sp.jag); X.fill();
      X.fillStyle = "rgba(255,255,255,.5)"; sp.specks.forEach((s) => { X.beginPath(); X.arc(hl.cx + s[0] * rx * .6, hl.cy + s[1] * ry * .6, s[2], 0, 7); X.fill(); });
      [[-.72, -.7], [.72, -.7], [-.75, .66], [.75, .66]].forEach((f, i) => { const px = hl.cx + f[0] * rx, py = hl.cy + f[1] * ry, dx = Math.sign(f[0]), dy = Math.sign(f[1]), sz = S * .3 * hl.op; X.fillStyle = i % 3 ? "#F4F1EA" : "#D8D0BE"; X.beginPath(); X.moveTo(px, py); X.lineTo(px + dx * sz, py + dy * sz * .25); X.lineTo(px + dx * sz * .25, py + dy * sz); X.closePath(); X.fill(); });
      if (hl.peek && (t % 2.2) < 2) (sp.eyes === "one" ? [0] : [-1, 1]).forEach((sd) => { const x = hl.cx + sd * S * .22, y = hl.cy - S * .05; X.fillStyle = PAPER; X.beginPath(); X.arc(x, y, S * .09, 0, 7); X.fill(); X.fillStyle = INK; X.beginPath(); X.arc(x + Math.sin(t * 3) * S * .03, y, S * .045, 0, 7); X.fill(); });
      if (hl.hands && sp.arms) { X.fillStyle = sp.c.b; [-1, 1].forEach((sd) => { X.beginPath(); X.arc(hl.cx + sd * (rx - S * .02), hl.cy - S * .15, S * .15, 0, 7); X.fill(); }); }
    }
    X.restore();
  }

  function drawNest(X, x, y, pr) {
    X.save(); X.setTransform(pr, 0, 0, pr, 0, 0);
    X.fillStyle = "#C9A06B"; X.beginPath(); X.ellipse(x, y - 6, 66, 13, 0, 0, 7); X.fill();
    X.strokeStyle = "#9A7246"; X.lineWidth = 2; X.lineCap = "round"; X.beginPath();
    for (let i = 0; i < 10; i++) { const px = x - 58 + i * 12.5; X.moveTo(px, y - 14); X.quadraticCurveTo(px + 6, y - 2, px + 12, y - 12); }
    X.stroke(); X.restore();
  }

  // ---------- particles in world coordinates ----------
  class Particles {
    constructor() { this.list = []; }
    emit(type, x, y, vx, vy, life, extra) { if (this.list.length > 800) return; this.list.push(Object.assign({ type, x, y, vx, vy, life, max: life, g: 0, r: 2, grow: 0, a: 0, spin: 0 }, extra || {})); }
    burst(x, y, type, n) { for (let i = 0; i < n; i++) { const an = Math.random() * 6.28; this.emit(type, x, y, Math.cos(an) * 70, Math.sin(an) * 70 - 20, .7, { r: 2.6, g: 60 }); } }
    step(dt) { this.list = this.list.filter((p) => { p.life -= dt; if (p.life <= 0) return false; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.r += p.grow * dt; p.a += p.spin * dt; return true; }); }
    draw(X, pr) {
      X.save(); X.setTransform(pr, 0, 0, pr, 0, 0);
      this.list.forEach((p) => {
        X.globalAlpha = Math.min(1, p.life / p.max * 1.6);
        if (p.type === "sweat") drop(X, p.x, p.y, p.r, Math.atan2(-p.vy, -p.vx) + Math.PI / 2, SWEAT);
        else if (p.type === "steam") { X.fillStyle = "rgba(205,205,210,.8)"; X.beginPath(); X.arc(p.x, p.y, p.r, 0, 7); X.fill(); }
        else if (p.type === "dust") { X.fillStyle = "rgba(176,164,140,.55)"; X.beginPath(); X.arc(p.x, p.y, p.r, 0, 7); X.fill(); }
        else if (p.type === "crumb") { X.save(); X.translate(p.x, p.y); X.rotate(p.a); X.fillStyle = PAPER; X.fillRect(-p.r, -p.r * .7, p.r * 2, p.r * 1.4); X.strokeStyle = "#B9B09C"; X.lineWidth = .6; X.strokeRect(-p.r, -p.r * .7, p.r * 2, p.r * 1.4); X.restore(); }
        else if (p.type === "spark") star(X, p.x, p.y, p.r, "#F2B134");
        else if (p.type === "hair") { X.strokeStyle = p.col; X.lineWidth = 1.6; X.lineCap = "round"; X.beginPath(); X.moveTo(p.x, p.y); X.lineTo(p.x + Math.cos(p.a) * 4, p.y + Math.sin(p.a) * 4); X.stroke(); }
      });
      X.restore();
    }
  }
  function tick(I, key, dt, every) { I.em[key] = (I.em[key] || 0) + dt; if (I.em[key] >= every) { I.em[key] = 0; return true; } return false; }

  // ---------- one creature per frame ----------
  // env: { st, bubble, stT, sid, cursor, pr, parts }
  // st is the pose to play (may be walk/run while travelling); bubble is the session state for the signs above its head.
  function renderCreature(X, I, T, dt, env) {
    const sp = I.sp, c = sp.c, t = T + I.t0, hop = I.hop, stT = env.stT, R = Math.random, pr = env.pr, parts = env.parts;
    ensureLayer(I, pr);
    if (I.sid !== env.sid) { I.sid = env.sid; I.sparked = false; I.prevPh = 0; }
    let st = env.st;
    if (I.poke > 0) { I.poke -= dt; if (st !== "spawn" && st !== "leave") st = "puff"; }

    let hide = false, emS = 1, emOff = 0, emA = 1, clip = false, hole = null;
    if (!hop && st === "spawn" && stT < 2.2) {
      let op = 0, crack = 0;
      if (stT < .4) crack = Math.max(0, stT) / .4; else if (stT < .9) op = easeOut((stT - .4) / .5); else if (stT < 1.6) op = 1; else op = 1 - easeIn((stT - 1.6) / .6);
      hole = { cx: I.x, cy: I.gy - sp.S * 1.3, op, crack, peek: stT >= .45 && stT < .9, hands: stT >= .4 && stT < .9 };
      if (stT < .9) hide = true; else if (stT < 1.6) { const e = easeOut((stT - .9) / .7); emS = .55 + .45 * e; emOff = -(1 - e) * sp.S * 1.3 - Math.sin(e * Math.PI) * sp.S * .35; clip = e < .35; }
      if (stT > .4 && stT < .7 && tick(I, "tear", dt, .04)) { const rr = holeR(sp, Math.max(.2, op)), an = R() * 6.28; parts.emit("crumb", hole.cx + Math.cos(an) * rr[0], hole.cy + Math.sin(an) * rr[1], Math.cos(an) * 60, Math.sin(an) * 40 - 30, .7, { g: 220, r: 1.6, a: R() * 6, spin: (R() - .5) * 14 }); }
    }
    if (!hop && st === "spawn" && stT >= 2.2) st = "idle";
    if (!hop && st === "leave") {
      let op = 0; if (stT < .5) op = easeOut(Math.max(0, stT) / .5); else if (stT < 1.1) op = 1; else if (stT < 1.6) op = 1 - easeIn((stT - 1.1) / .5);
      hole = { cx: I.x, cy: I.gy - sp.S * 1.3, op, crack: 0 };
      if (stT >= 1.1) hide = true; else if (stT >= .5) { const d = (stT - .5) / .6; emS = 1 - .55 * d; emOff = -Math.sin(d * Math.PI * .5) * sp.S * 1.3 - Math.sin(d * Math.PI) * sp.S * .35; emA = 1 - d * d; clip = d > .55; }
    }
    if (hole) drawHole(X, sp, hole, t, pr);
    let gr = 1;
    if (hop) { gr = easeBack(clamp01((T - I.born) / .45)); if (I.leaving) gr *= 1 - easeIn(clamp01((T - I.leaving) / .45)); }
    const S = sp.S * (hop ? .5 : 1) * gr * emS;
    if (hide || S < 1) return null;

    const P = hop ? hopPose(I, st, t, stT) : pose(I, st, t, stT);
    P.off += emOff;
    let mode = P.mode;
    if (mode === "open" && T > I.blinkAt) { if (T > I.blinkAt + .13) I.blinkAt = T + 2 + Math.random() * 4; else mode = "blink"; }
    const e = Math.min(1, dt * 7);
    I.puff += (P.pt - I.puff) * e; I.earA += (P.earT - I.earA) * e; I.fall += (P.fall - I.fall) * Math.min(1, dt * 5); I.fringe += (P.fringe - I.fringe) * Math.min(1, dt * 4);
    I.roll += (P.roll - I.roll) * Math.min(1, dt * 10);
    if (P.armDirect) { I.arm[0] = P.arms[0]; I.arm[1] = P.arms[1]; }
    else { const ea = Math.min(1, dt * 14); for (let k = 0; k < 2; k++) { const n = Math.atan2(Math.sin(I.arm[k]), Math.cos(I.arm[k])); I.arm[k] = n + (P.arms[k] - n) * ea; } }
    if (sp.tail === "long") { const tt = tailTarget(st, t); if (!I.tp) I.tp = tt.map((p) => p.slice()); const e2 = Math.min(1, dt * 5); I.tp.forEach((p, i) => { p[0] += (tt[i][0] - p[0]) * e2; p[1] += (tt[i][1] - p[1]) * e2; }); }
    const pf = I.puff, a = sp.sh.a, b = sp.sh.b, legH = (sp.legs && !hop) ? .18 : .02, cy = -(b * S) - legH * S, fg = faceGeom(sp, S, cy);
    const wx = I.x + (P.hx || 0);
    let lx = 0, ly = st === "wait" ? -.6 : 0;
    if (P.scan) { lx = P.scan[0]; ly = P.scan[1]; }
    else if (env.cursor && (mode === "open" || mode === "blink")) { const vx = env.cursor.x - wx, vy = env.cursor.y - (I.gy + P.off + cy), m = Math.hypot(vx, vy) || 1; lx = vx / m; ly = vy / m; }
    if (sp.eyes === "stalks") { const tg = st === "wait" ? [lx * .45, lx * .45] : P.stalks, es = Math.min(1, dt * 8); I.stalk[0] += (tg[0] - I.stalk[0]) * es; I.stalk[1] += (tg[1] - I.stalk[1]) * es; }
    const rollX = I.roll * a * S;

    const L = I.L, LX = I.LW / 2, LGY = I.LH - 8, ox = wx - LX, oy = I.gy - LGY;
    L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(0, 0, L.canvas.width, L.canvas.height); L.setTransform(pr, 0, 0, pr, 0, 0);
    const fs = Math.abs(Math.sin(I.fall * 1.45));
    L.fillStyle = "rgba(60,60,60,.22)"; L.beginPath(); L.ellipse(LX + rollX, LGY + 1, Math.max(4, S * a * 1.05 * (1 + P.off / 70) * (1 + fs * .35)), Math.max(1.5, 3.2 * S / 32), 0, 0, 7); L.fill();

    L.save();
    // Fainting rotates the body onto its side and re-centres it so it lies on the ground.
    const phi = I.fall * 1.45 * sp.side, h = b + legH;
    L.translate(LX + P.shx + rollX - h * S * Math.sin(phi), LGY + P.off - a * S * Math.abs(Math.sin(phi)) * .92);
    L.rotate(phi + P.tilt * (1 - I.fall));
    if (P.spin) { L.translate(0, cy); L.rotate(P.spin); L.translate(0, -cy); }
    const ps = 1 + pf * .05; L.scale(P.sx * ps, P.sy * ps);
    if (!hop) { if (sp.tail) drawTail(L, sp, I, S, cy, pf, t, st); drawLimbs(L, sp, I, S, cy, t, P); }
    L.save(); L.translate(0, cy); L.rotate(I.roll); L.translate(0, -cy);
    drawTop(L, sp, I, S, cy, t, mode, lx, ly, st);
    if (sp.skin === "spiky") drawSpikes(L, sp, S, cy, 1.2 * (1 + pf * 1.5), t, P.quiver);
    else if (pf > .05 && sp.skin !== "shaggy") drawSpikes(L, sp, S, cy, pf, t, 0);
    if (sp.skin === "shaggy") drawShag(L, sp, S, cy, pf, t, P.shake, false, 0);
    L.fillStyle = c.b; bodyPath(L, sp, S, cy); L.fill(); L.strokeStyle = c.b; L.lineWidth = S * .05; L.stroke();
    L.save(); bodyPath(L, sp, S, cy); L.clip();
    if (sp.skin === "belly") { L.fillStyle = CREAM; L.beginPath(); L.ellipse(0, cy + b * S * .55, a * S * .6, b * S * .42, 0, 0, 7); L.fill(); }
    if (sp.skin === "spots") { L.fillStyle = c.s; sp.spots.forEach((p) => { L.beginPath(); L.arc(p[0] * a * S, cy + p[1] * b * S, p[2] * S, 0, 7); L.fill(); }); }
    L.globalAlpha = .22; L.fillStyle = c.s; L.beginPath(); L.ellipse(S * .35, cy + b * S * .85, a * S, b * S * .55, 0, 0, 7); L.fill(); L.globalAlpha = 1;
    L.restore();
    drawFace(L, sp, S, cy, P, mode, lx, ly, t);
    if (sp.skin === "shaggy") drawShag(L, sp, S, cy, pf, t, P.shake, true, I.fringe);
    if (P.food > 0) { drawFood(L, S, 0, fg.my + S * .22, P.food); if (P.hold && !hop) drawHold(L, sp, S, cy, fg.my + S * .22, foodR(S, P.food)); }
    const M = L.getTransform(), hp = M.transformPoint(new DOMPoint(0, cy - b * S)), mp = M.transformPoint(new DOMPoint(0, fg.my));
    L.restore();
    L.save(); L.globalCompositeOperation = "destination-out"; L.globalAlpha = .45; L.fillStyle = I.grain; L.fillRect(-I.LW, -I.LH, I.LW * 3, I.LH * 3); L.restore();
    L.restore();

    X.save(); X.setTransform(1, 0, 0, 1, 0, 0);
    if (clip && hole) { X.setTransform(pr, 0, 0, pr, 0, 0); const rr = holeR(sp, hole.op); holePath(X, hole.cx, hole.cy, rr[0], rr[1], sp.jag); X.setTransform(1, 0, 0, 1, 0, 0); X.clip(); }
    X.globalAlpha = emA; X.drawImage(L.canvas, Math.round(ox * pr), Math.round(oy * pr)); X.restore();

    // Effects in world coordinates.
    const hx = hp.x / pr + ox, hy = hp.y / pr + oy, mx = mp.x / pr + ox, my = mp.y / pr + oy;
    if (st === "busy") {
      if (tick(I, "sw", dt, hop ? .3 : .13)) { const d = R() < .5 ? -1 : 1; parts.emit("sweat", hx + d * S * .3 * R(), hy + S * .3, d * (40 + R() * 55) * (hop ? .6 : 1), -(55 + R() * 45), .8, { g: 330, r: hop ? 1.3 : 2 }); }
      if (!hop && tick(I, "st", dt, .24)) parts.emit("steam", hx + (R() - .5) * S * .8, hy - 2, (R() - .5) * 12, -30, 1, { r: 2.5, grow: 8 });
      if (["be", "misc", "da", "fe"].includes(sp.key) && tick(I, "du", dt, hop ? .4 : .18)) parts.emit("dust", wx + rollX + (R() * 2 - 1) * S * .7, I.gy, (R() - .5) * 40, -12, .5, { r: 2, grow: 7 });
      if (sp.key === "ops" && !hop && P.shake > .3 && tick(I, "hr", dt, .07)) parts.emit("hair", hx + (R() - .5) * S * 1.6, hy + S * (.3 + R() * .8), (R() - .5) * 70, -25, .8, { g: 150, a: R() * 6, col: c.b });
    }
    if (st === "compact") {
      const ph = stT % 4.5;
      if (P.food > 0 && tick(I, "cr", dt, .14)) parts.emit("crumb", mx, my, (R() - .5) * 70, -30 - R() * 30, .7, { g: 260, r: hop ? 1 : 1.5, a: R() * 6, spin: (R() - .5) * 12 });
      if (I.prevPh < 3 && ph >= 3) for (let i = 0; i < 3; i++) parts.emit("steam", mx + (i - 1) * 3, my - 2, (i - 1) * 14, -22 - i * 4, .9, { r: 2, grow: 6 });
      I.prevPh = ph;
    }
    if (st === "done" && !I.sparked) { I.sparked = true; for (let i = 0; i < 7; i++) { const an = -Math.PI * (i / 6); parts.emit("spark", hx, hy + S * .3, Math.cos(an) * 70, Math.sin(an) * 70 - 20, .8, { g: 60, r: hop ? 2 : 3 }); } }
    X.save(); X.setTransform(pr, 0, 0, pr, 0, 0);
    if (I.fall > .6) for (let i = 0; i < 3; i++) { const an = t * 3 + i * 2.094; X.globalAlpha = Math.sin(an) < 0 ? .5 : 1; star(X, hx + Math.cos(an) * S * .5, hy - S * .2 + Math.sin(an) * S * .14, Math.max(2, 3.6 * S / 32), "#F2B134"); }
    X.globalAlpha = 1;
    if (!hop && !env.noBubbles) {
      const bx = wx - S * 1.45, by = I.gy + P.off - (2 * b + legH) * S - S * .25;
      if (env.bubble === "alert") { const n = P.anger > .5 ? 2 : 1; X.strokeStyle = "#E4572E"; X.fillStyle = "#E4572E"; X.lineWidth = 3.2; X.lineCap = "round"; for (let i = 0; i < n; i++) { const qx = bx + i * 8; X.beginPath(); X.moveTo(qx, by - 16); X.lineTo(qx + 1, by - 5); X.stroke(); X.beginPath(); X.arc(qx + 1, by + 1, 1.9, 0, 7); X.fill(); } }
      else if (env.bubble === "wait") { X.fillStyle = c.b; X.font = "500 18px -apple-system, sans-serif"; X.fillText("?", bx - 4, by + 2); }
      else if (P.zz) { const z = (t * .5) % 1; X.globalAlpha = Math.sin(z * Math.PI); X.fillStyle = c.b; X.font = "500 13px -apple-system, sans-serif"; X.fillText("z", bx + 2, by + 10 - z * 10); X.globalAlpha = 1; }
      if (P.think) { X.fillStyle = PAPER; X.strokeStyle = "#CFC8B8"; X.lineWidth = 1; const x0 = hx + S * .45, y0 = hy - S * .05; [[0, 0, 1.8], [6, -7, 2.6]].forEach((q) => { X.beginPath(); X.arc(x0 + q[0], y0 + q[1], q[2], 0, 7); X.fill(); X.stroke(); }); const cx = x0 + 18, cyy = y0 - 20; X.beginPath(); X.ellipse(cx, cyy, 15, 10, 0, 0, 7); X.fill(); X.stroke(); const n = Math.floor(t * 2.5) % 4; X.fillStyle = INK; for (let i = 0; i < n; i++) { X.beginPath(); X.arc(cx - 6 + i * 6, cyy, 1.6, 0, 7); X.fill(); } }
    }
    X.restore();
    return { x: wx + rollX, top: I.gy + P.off - (2 * b + legH) * S - S * .45, bottom: I.gy + 2, halfW: Math.max(S * a * 1.2, S) };
  }

  window.Pets = { makeSpecies, makeCreature, renderCreature, drawNest, Particles, COLORS, TYPE_LABEL, SPECIES_NAME };
})();
