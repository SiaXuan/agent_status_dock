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
  function easeInOut(x) { return x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
  function seg(u, a, b) { return clamp01((u - a) / (b - a)); }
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
    sp.cozy = (seed >>> 3) % 5;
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
      L: null, pr: 0, LW: Math.ceil(S0 * 8), LH: Math.ceil(S0 * 4.4 + 34), yaw: 0, vx: 0,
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

  // ---------- activities: what a pet does within a state, rotated every few seconds ----------
  // While busy most of the time goes to little scenes with props (fishing, watering a sprout, painting,
  // knitting, digging for treasure, stacking blocks, rolling a snowball). The tool in use only nudges
  // the choice; nothing literal like typing. Each species has a favourite scene it shows first.
  const SCENE_TIME = { fish: 7, water: 8, paint: 9, knit: 9, shovel: 8, blocks: 10, ball: 8 };
  const SIG_SCENE = { fe: "paint", be: "blocks", da: "ball", ops: "shovel", mo: "fish", doc: "knit", misc: "water" };
  const ACTS = {
    busy: {
      base: ["sig", "sig", "fish", "water", "paint", "knit", "shovel", "blocks", "ball", "steam", "wipe", "spin", "lookout", "sniff"],
      read: ["fish", "sniff", "lookout", "fish"],
      write: ["paint", "blocks", "knit", "paint"],
      run: ["shovel", "ball", "steam", "shovel"],
    },
    think: { base: ["ponder", "scratch", "mull", "stare"] },
    wait: { base: ["tap", "beckon", "sit", "tap"] },
  };
  const ACT_TIME = {
    spin: [2.6, 2.6], steam: [3.2, 3.2], wipe: [1.8, 1.8], lookout: [4, 6], sniff: [5, 7],
    ponder: [5, 8], scratch: [3, 5], mull: [5, 8], stare: [4, 6], tap: [5, 8], beckon: [2.5, 3.5], sit: [6, 10],
  };
  const NEEDS_ARMS = new Set(["wipe", "scratch", "beckon", "fish", "water", "paint", "knit", "shovel", "blocks"]);
  function toolKind(name) {
    if (!name) return "";
    if (/^(Read|Grep|Glob|LS|WebFetch|WebSearch)$/.test(name)) return "read";
    if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return "write";
    if (name === "Bash") return "run";
    return "";
  }
  function pickAct(st, I, tool, noProps) {
    const g = ACTS[st], sig = SIG_SCENE[I.sp.key];
    // A pet that just started working shows its favourite scene first.
    if (st === "busy" && !I.act && !noProps) return sig;
    let pool = g.base.concat(g[toolKind(tool)] || []).map((a) => (a === "sig" ? sig : a));
    if (!I.sp.arms) pool = pool.filter((a) => !NEEDS_ARMS.has(a));
    if (noProps) pool = pool.filter((a) => !SCENE_TIME[a]);
    let a = pool[0];
    for (let i = 0; i < 6; i++) {
      a = pool[Math.floor(Math.random() * pool.length)];
      if (a !== I.act) break;
    }
    return a;
  }
  function actDuration(a) {
    // Scenes always play to the end of a round, sometimes two.
    if (SCENE_TIME[a]) return SCENE_TIME[a] * (Math.random() < .35 ? 2 : 1);
    const r = ACT_TIME[a] || [5, 8];
    return r[0] + Math.random() * (r[1] - r[0]);
  }
  // Short busy interludes between scenes. `at` is seconds since this activity started.
  function busyAct(P, a, at, t, sp) {
    const s = Math.sin;
    if (a === "spin") {
      // Twirls round twice with arms up (a real turn: the face goes round the back), then catches its breath.
      const u = at % 2.6;
      if (u < 1.2) { const q = u / 1.2; P.yaw = easeInOut(q) * Math.PI * 4; P.yawDirect = true; P.off = -Math.sin(q * Math.PI) * 12; P.arms = [2.5, 2.5]; P.mouth = "open"; P.mode = "happy"; P.step = false; }
      else { P.off = -Math.abs(s(t * 8)) * 2; P.mode = "happy"; P.mouth = "pant"; P.arms = [.4, .4]; P.step = false; }
    } else if (a === "steam") {
      // Holds its breath, swells up red, then blows off a big puff of steam.
      const ph = (at % 3.2) / 3.2;
      if (ph < .7) { const q = ph / .7; P.flush = 1; P.sx = 1 + .1 * q; P.sy = 1 + .08 * q; P.shx = s(t * 40) * q * 1.5; P.mode = "effort"; P.mouth = "clench"; P.arms = [.4, .4]; P.off = 0; P.step = false; }
      else { const q = (ph - .7) / .3; P.sx = 1.1 - .1 * q; P.sy = 1.08 - .08 * q; P.blast = 1 - q; P.mode = "closed"; P.mouth = "o"; P.off = -Math.sin(q * Math.PI) * 10; P.arms = [2.4, 2.4]; }
    } else if (a === "wipe") {
      // Stops to wipe its brow.
      P.wipe = true; P.mode = "happy"; P.mouth = "pant"; P.off = 0; P.sx = 1; P.sy = 1; P.step = false; P.arms = [.35, .35];
    } else if (a === "lookout") {
      // Up on tiptoes, scanning the horizon.
      P.sy = 1.12; P.sx = .94; P.off = -4 - Math.abs(s(t * 2)) * 2; P.scan = [s(t * 1.3), -.4]; P.step = false;
      P.arms = sp.side < 0 ? [2.9, .6] : [.6, 2.9]; P.mouth = "o"; P.stalks = [s(t * 1.3) * .6, s(t * 1.3) * .6]; P.earT = 0;
    } else if (a === "sniff") {
      // Nose down, shuffling around sniffing.
      P.sy = .88; P.sx = 1.08; P.off = 0; P.hx = s(at * .9) * 22; P.tilt = Math.cos(at * .9) * .06;
      P.scan = [s(t * 5) * .5, .9]; P.step = true; P.mouth = "small"; P.sniff = true; P.stalks = [.5 + s(t * 4) * .2, -.5 - s(t * 4) * .2]; P.arms = [.45, .45];
    } else if (SCENE_TIME[a]) {
      // Scenes pose the pet later, once the body geometry is known (see SCENES).
      P.off = 0; P.step = false; P.arms = [.4, .4];
    }
  }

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
    else if (st === "busy") { const b = Math.abs(s(t * 8)); P.off = -b * 5; P.sx = 1 + .06 * (1 - b); P.sy = 1 / P.sx; P.earT = .15; P.arms = [.45, .45]; P.step = true; P.flush = 1; P.mouth = "pant"; P.quiver = 1; }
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

    if (st === "busy" && I.act) busyAct(P, I.act, I.actT || 0, t, sp);
    if (st === "think") {
      const a = I.act || "ponder", at = I.actT || 0;
      // Scratches its head with one paw, ear twitching.
      if (a === "scratch") { P.arms = sp.side < 0 ? [3.0 + s(t * 14) * .12, .35] : [.35, 3.0 + s(t * 14) * .12]; P.tilt = -.15 * sp.side; P.scan = [.3 * sp.side, -.5]; P.mouth = "wavy"; P.earT = .35 + Math.max(0, s(t * 14)) * .25; }
      // Paces slowly back and forth, eyes on the floor.
      else if (a === "mull") { P.hx = s(at * .7) * 22; P.tilt = Math.cos(at * .7) * .05; P.step = true; P.off = -Math.abs(s(t * 5)) * 1.5; P.scan = [s(at * .7) * .4, .6]; P.arms = [.6, .6]; }
      // Stares up into space.
      else if (a === "stare") { P.tilt = 0; P.scan = [.15, -1]; P.mouth = "o"; P.sy = 1.03; P.stalks = [-.25, .25]; }
    }
    if (st === "wait") {
      const a = I.act || "tap";
      if (k === "be" && a !== "beckon") { P.akimbo = true; P.mouth = "flat"; P.tilt = 0; }
      // Taps a foot, arms folded down.
      if (a === "tap") { P.tap = true; P.arms = [.3, .3]; P.tilt = s(t * 1.2) * .04; }
      // Waves you over, bigger and bouncier.
      else if (a === "beckon") { const up = 2.4 + s(t * 9) * .5; P.arms = sp.side < 0 ? [up, .35] : [.35, up]; P.off = -Math.abs(s(t * 4.5)) * 4; P.mouth = "open"; }
      // Sits down and keeps looking at you.
      else if (a === "sit") { P.sy = .9; P.sx = 1.06; P.arms = [.2, .2]; P.mouth = "small"; P.tilt = s(t * .9) * .05; }
    }
    if (st === "done" && stT < 1.6) {
      if (k === "fe") { const p = (t % 2) / 2; if (p < .4) { P.yaw = easeInOut(p / .4) * Math.PI * 2; P.yawDirect = true; } }
      if (k === "da") P.off = -Math.abs(s(t * 5)) * 14;
      if (k === "mo") P.stalks = [s(t * 8) * .3, -s(t * 8) * .3];
      if (k === "doc") P.off = -6 - s(t * 3) * 3;
      if (k === "misc") wave(P, sp, t);
    }
    return P;
  }
  // Subagent hopper: same body and head features, no limbs, keeps bouncing next to its parent.
  function hopPose(I, st, t, stT) {
    const P = pose(I, st, t, stT); P.roll = 0; P.akimbo = false; P.hold = false; P.armDirect = false; P.wipe = false; P.blast = 0; P.yaw = P.yawDirect ? P.yaw : undefined;
    let R = { busy: [2.6, 15], wait: [1, 4], alert: [2.4, 20], think: [.6, 3], idle: [.8, 5], walk: [2.5, 8], run: [3, 14] }[st];
    if (st === "done" && stT < 1.6) R = [1.5, 11];
    P.hx = 0;
    if (R) {
      const hh = (t * R[0]) % 1; P.off = -Math.sin(Math.PI * hh) * R[1] * (1 - .6 * P.anger);
      const land = hh < .1 || hh > .9, sq = land ? 1.16 : .95; P.sx = sq * (1 + .3 * P.anger); P.sy = (1 / sq) * (1 + .3 * P.anger);
      P.hx = Math.sin(t * R[0] * .5) * 10; P.tilt = 0; P.shx = 0; if (st === "done") { P.yaw = hh * Math.PI * 2; P.yawDirect = true; }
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
  // States in which the pet turns toward where it's walking.
  const TURNS = new Set(["walk", "run", "think", "busy", "idle", "wait", "alert"]);
  // Limbs follow the turn: legs swing round under the body and the arms' shoulders swing in with it.
  // Arms always stay behind the body so they never cut across it.
  function drawLimbs(L, sp, I, S, cy, t, P) {
    const a = sp.sh.a * S, b = sp.sh.b * S, cyw = Math.cos(I.yaw || 0);
    L.lineCap = "round";
    // Asleep under the blanket: legs are tucked in.
    if (sp.legs && !P.zz) {
      L.strokeStyle = sp.c.b; L.lineWidth = S * .17; L.beginPath();
      [-1, 1].forEach((sd, k) => {
        let lift = 0;
        if (P.stomp) lift = Math.max(0, Math.sin(t * 7) * (k ? -1 : 1)) * .2 * S;
        else if (P.tap) lift = sd === sp.side ? Math.pow(Math.max(0, Math.sin(t * 9)), 2) * .09 * S : 0;
        else if (P.step) lift = Math.max(0, Math.sin(t * 14 + k * Math.PI)) * .08 * S;
        const x = sd * a * .38 * cyw; L.moveTo(x, cy + b * .8); L.lineTo(x, -S * .08 - lift);
      });
      L.stroke();
    }
    if (!sp.arms || P.hold) return;
    const len = sp.arms.len * S; L.lineWidth = sp.arms.w * S; L.strokeStyle = sp.c.b;
    [-1, 1].forEach((sd, k) => {
      L.beginPath();
      const rx = sd * a * .9 * cyw, ry = cy + S * .12;
      if (P.akimbo) { L.moveTo(rx, ry); L.quadraticCurveTo(sd * (a + S * .42) * cyw, cy + b * .15, sd * a * .97 * cyw, cy + b * .5); L.stroke(); return; }
      const ang = I.arm[k], ex = rx + sd * Math.sin(ang) * len * cyw, ey = ry + Math.cos(ang) * len;
      L.moveTo(rx, ry); L.quadraticCurveTo((rx + ex) / 2 + sd * S * .06 * cyw, (ry + ey) / 2, ex, ey);
      L.stroke();
    });
  }
  // Where the working hand ends up, in body coordinates.
  function handAt(sp, I, S, cy, k) {
    const a = sp.sh.a * S, sd = k ? 1 : -1, cyw = Math.cos(I.yaw || 0), len = sp.arms.len * S;
    const rx = sd * a * .9 * cyw, ry = cy + S * .12;
    return [rx + sd * Math.sin(I.arm[k]) * len * cyw, ry + Math.cos(I.arm[k]) * len];
  }
  // The tail sits round the back and swings across as the pet turns. Like the arms it always stays
  // behind the body, so only the part sticking out past the outline shows.
  function tailScale(sp, yaw) {
    const ph = -sp.side * (Math.PI - Math.asin(sp.tail === "short" ? .98 : .75));
    return Math.sin(ph + yaw) / Math.sin(ph);
  }

  // ---------- turning round ----------
  // The body outline barely changes when a round creature turns, so only what's painted on it moves:
  // face, belly and spots are drawn flat into a decal canvas first, then copied back in
  // thin vertical strips, each slid to where that slice of the body surface ends up after the turn.
  // (Head features and limbs stick out of the body, so they rotate as objects instead; see drawTop.)
  const HALF_PI = Math.PI / 2, WRAP_EXT = .55, STRIPS = 30;
  function wrapX(ph) { const m = Math.abs(ph); return m <= HALF_PI ? Math.sin(ph) : Math.sign(ph) * (1 + (m - HALF_PI) * .9); }
  function ensureDecals(I) {
    const w = I.L.canvas.width, h = I.L.canvas.height;
    if (I.D && I.D.canvas.width === w && I.D.canvas.height === h) return;
    const mk = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c.getContext("2d"); };
    I.D = mk();
  }
  function beginDecal(D, I) { D.setTransform(1, 0, 0, 1, 0, 0); D.clearRect(0, 0, D.canvas.width, D.canvas.height); D.setTransform(I.pr, 0, 0, I.pr, (I.LW / 2) * I.pr, (I.LH - 8) * I.pr); }
  // front: only the half now facing the viewer (the rest is hidden behind the body anyway).
  function wrapDecal(L, D, I, R, yaw, front) {
    const pr = I.pr, LX = I.LW / 2, LGY = I.LH - 8, PH = HALF_PI + WRAP_EXT, H = D.canvas.height;
    for (let i = 0; i < STRIPS; i++) {
      const p0 = -PH + 2 * PH * i / STRIPS, p1 = p0 + 2 * PH / STRIPS, depth = Math.cos((p0 + p1) / 2 + yaw);
      if (front && depth < .02) continue;
      const s0 = R * wrapX(p0), s1 = R * wrapX(p1);
      const d0 = R * Math.sin(p0 + yaw) * (wrapX(p0) / Math.sin(p0) || 1), d1 = R * Math.sin(p1 + yaw) * (wrapX(p1) / Math.sin(p1) || 1);
      const dw = Math.abs(d1 - d0), sw = Math.abs(s1 - s0) * pr;
      if (dw < .03 || sw < .3) continue;
      L.globalAlpha = front ? Math.min(1, depth * 6) : 1;
      L.drawImage(D.canvas, (LX + Math.min(s0, s1)) * pr, 0, sw, H, Math.min(d0, d1) - .25, -LGY, dw + .5, I.LH);
    }
    L.globalAlpha = 1;
  }
  function drawSkin(L, sp, S, cy) {
    const a = sp.sh.a, b = sp.sh.b, c = sp.c;
    if (sp.skin === "belly") { L.fillStyle = CREAM; L.beginPath(); L.ellipse(0, cy + b * S * .55, a * S * .6, b * S * .42, 0, 0, 7); L.fill(); }
    if (sp.skin === "spots") { L.fillStyle = c.s; sp.spots.forEach((p) => { L.beginPath(); L.arc(p[0] * a * S, cy + p[1] * b * S, p[2] * S, 0, 7); L.fill(); }); }
  }

  // ---------- busy scenes: little props the pet plays with while it works ----------
  // Props are drawn into the creature's own layer, so they get the same paper grain as the pet.
  // Ground frame: origin at the pet's centre on the ground, x to the right, y down. ps is the side the
  // props are on, k the arm that does the work, g.hand where that hand is.
  const PROP = {
    wood: "#C9A16B", woodD: "#9E7843", water: "#A9D8F0", waterD: "#78BDE3", pot: "#D98A5E", potD: "#B66A40", soil: "#6E5034",
    leaf: "#7DBE5A", leafD: "#5C9B3F", can: "#7FB4CC", canD: "#5A93AE", dirt: "#9B7650", hole: "#4A3826",
    snow: "#F7FAFC", snowD: "#C9DCEA", metal: "#B9C4CC", metalD: "#8C99A4", line: "rgba(70,72,82,.6)", paperD: "#E2DCCD",
  };
  const FUN = ["#E4572E", "#F2B134", "#4BA3D9", "#8CC63F", "#8A6FC2", "#F06C8F"];
  function rrect(L, x, y, w, h, r) { L.beginPath(); L.moveTo(x + r, y); L.arcTo(x + w, y, x + w, y + h, r); L.arcTo(x + w, y + h, x, y + h, r); L.arcTo(x, y + h, x, y, r); L.arcTo(x, y, x + w, y, r); L.closePath(); }
  function stick(L, x0, y0, x1, y1, w, col) { L.strokeStyle = col; L.lineWidth = w; L.lineCap = "round"; L.beginPath(); L.moveTo(x0, y0); L.lineTo(x1, y1); L.stroke(); }
  function crossed(g, at) { return g.prevU < at && g.u >= at; }

  function drawCatch(L, x, y, r, rot, kind) {
    L.save(); L.translate(x, y); L.rotate(rot);
    if (kind === 2) { L.fillStyle = "#8C7A64"; rrect(L, -r * .55, -r * 1.1, r * .9, r * 1.5, r * .25); L.fill(); rrect(L, -r * .55, -r * .05, r * 1.7, r * .62, r * .3); L.fill(); }
    else {
      L.fillStyle = kind ? "#4BA3D9" : "#F28C28";
      L.beginPath(); L.ellipse(0, 0, r * 1.1, r * .62, 0, 0, 7); L.fill();
      L.beginPath(); L.moveTo(-r * .85, 0); L.lineTo(-r * 1.7, -r * .55); L.lineTo(-r * 1.7, r * .55); L.closePath(); L.fill();
      L.fillStyle = INK; L.beginPath(); L.arc(r * .55, -r * .12, Math.max(.8, r * .14), 0, 7); L.fill();
    }
    L.restore();
  }
  function drawTreasure(L, x, y, r, rot, kind) {
    L.save(); L.translate(x, y); L.rotate(rot);
    if (kind === 0) star(L, 0, 0, r, "#F2B134");
    else if (kind === 1) { L.fillStyle = "#4BA3D9"; L.beginPath(); L.moveTo(0, -r); L.lineTo(r * .8, -r * .2); L.lineTo(0, r); L.lineTo(-r * .8, -r * .2); L.closePath(); L.fill(); L.fillStyle = "rgba(255,255,255,.6)"; L.beginPath(); L.moveTo(-r * .3, -r * .45); L.lineTo(0, -r * .75); L.lineTo(r * .15, -r * .3); L.closePath(); L.fill(); }
    else { L.fillStyle = CREAM; rrect(L, -r * .9, -r * .2, r * 1.8, r * .4, r * .2); L.fill(); [-1, 1].forEach((sd) => [-1, 1].forEach((v) => { L.beginPath(); L.arc(sd * r * .9, v * r * .22, r * .26, 0, 7); L.fill(); })); }
    L.restore();
  }
  // Doodles for the easel, in 0..1 paper coordinates, as lists of strokes.
  const DOODLES = (function () {
    const circle = (cx, cy, r, n) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos(i / n * 6.283 - 1.57) * r, cy + Math.sin(i / n * 6.283 - 1.57) * r]);
    const sun = [circle(.5, .45, .19, 18)];
    for (let i = 0; i < 7; i++) { const an = i / 7 * 6.283; sun.push([[.5 + Math.cos(an) * .27, .45 + Math.sin(an) * .27], [.5 + Math.cos(an) * .38, .45 + Math.sin(an) * .38]]); }
    const flower = [[[.5, .95], [.52, .7], [.5, .5]], [[.5, .78], [.66, .68]]];
    for (let i = 0; i < 5; i++) { const an = i / 5 * 6.283 - 1.57; flower.push(circle(.5 + Math.cos(an) * .15, .34 + Math.sin(an) * .15, .1, 10)); }
    const house = [[[.18, .9], [.18, .52], [.5, .22], [.82, .52], [.82, .9], [.18, .9]], [[.42, .9], [.42, .68], [.58, .68], [.58, .9]], [[.66, .3], [.66, .14], [.74, .14], [.74, .38]]];
    const heart = [Array.from({ length: 31 }, (_, i) => { const u = i / 30 * 6.283, x = 16 * Math.pow(Math.sin(u), 3), y = 13 * Math.cos(u) - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u); return [.5 + x / 40, .5 - y / 40]; })];
    return [sun, flower, house, heart].map((strokes) => {
      let total = 0;
      const lens = strokes.map((st) => { let l = 0; for (let i = 1; i < st.length; i++) l += Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]); total += l; return l; });
      return { strokes, lens, total };
    });
  })();
  // Draws a doodle up to progress p (0..1) inside the rect; returns where the pen is.
  function drawDoodle(L, d, p, x0, y0, w, h, col, lw) {
    let left = d.total * p, pen = null;
    L.strokeStyle = col; L.lineWidth = lw; L.lineCap = "round"; L.lineJoin = "round";
    for (let si = 0; si < d.strokes.length && left > 0; si++) {
      const st = d.strokes[si];
      L.beginPath(); L.moveTo(x0 + st[0][0] * w, y0 + st[0][1] * h); pen = [x0 + st[0][0] * w, y0 + st[0][1] * h];
      for (let i = 1; i < st.length && left > 0; i++) {
        const sl = Math.hypot(st[i][0] - st[i - 1][0], st[i][1] - st[i - 1][1]), f = Math.min(1, left / (sl || 1));
        pen = [x0 + (st[i - 1][0] + (st[i][0] - st[i - 1][0]) * f) * w, y0 + (st[i - 1][1] + (st[i][1] - st[i - 1][1]) * f) * h];
        L.lineTo(pen[0], pen[1]); left -= sl;
      }
      L.stroke();
    }
    return pen;
  }

  const SCENES = {
    // Fishing in a puddle: waits, the float bobs, a nibble, a yank, and something flies out.
    fish: {
      pose(P, g) {
        const u = g.u, bite = u > 4.3 && u < 5, yank = u >= 5 && u < 5.5;
        P.sy = .94; P.sx = 1.05; P.off = 0; P.step = false; P.yaw = g.ps * .45; P.flush = .4; P.mouth = "small";
        P.arms[1 - g.k] = .45; g.armTo(yank ? 2.7 : bite ? 2.0 : 2.15 + Math.sin(g.t * 1.3) * .05);
        P.scan = [g.ps * .7, .45];
        if (bite) { P.mouth = "o"; P.earT = 0; P.scan = [g.ps * .8, .7]; }
        if (yank) { P.off = -5; P.mode = "effort"; P.mouth = "open"; }
        if (u >= 5.5) { const boot = g.n % 3 === 2; P.mode = boot ? "open" : "happy"; P.mouth = boot ? "wavy" : "smile"; P.scan = [0, -.6]; if (!boot) P.off = -Math.abs(Math.sin((u - 5.5) * 7)) * 5; }
      },
      back(L, g) {
        const S = g.S, px = g.ps * (g.A + 1.75 * S), rx = .78 * S, ry = .2 * S;
        L.fillStyle = PROP.waterD; L.beginPath(); L.ellipse(px, -1, rx + 2, ry + 2, 0, 0, 7); L.fill();
        L.fillStyle = PROP.water; L.beginPath(); L.ellipse(px, -2, rx, ry * .8, 0, 0, 7); L.fill();
        const bx = px - g.ps * .15 * S;
        L.strokeStyle = "rgba(255,255,255,.8)"; L.lineWidth = Math.max(1, S * .03);
        for (let i = 0; i < 2; i++) { const r = (g.t * .6 + i * .5) % 1; L.globalAlpha = 1 - r; L.beginPath(); L.ellipse(bx, -2, S * (.08 + .45 * r), S * (.03 + .1 * r), 0, 0, 7); L.stroke(); }
        L.globalAlpha = 1;
      },
      front(L, g) {
        const S = g.S, u = g.u, ps = g.ps, H = g.hand, px = ps * (g.A + 1.75 * S);
        const bite = u > 4.3 && u < 5, yank = u >= 5 && u < 5.5;
        const ang = (yank ? 74 : 50) * Math.PI / 180, len = 1.45 * S;
        const bend = bite ? .1 * S * (1 + Math.sin(g.t * 30)) : yank ? .16 * S : .03 * S;
        const tx = H[0] + ps * Math.cos(ang) * len, ty = H[1] - Math.sin(ang) * len + bend;
        L.strokeStyle = PROP.woodD; L.lineWidth = Math.max(1.4, S * .065); L.lineCap = "round";
        L.beginPath(); L.moveTo(H[0], H[1]); L.quadraticCurveTo((H[0] + tx) / 2, (H[1] + ty) / 2 - bend * .5, tx, ty); L.stroke();
        const bx = px - ps * .15 * S, by = -2 - S * .05 + Math.sin(g.t * 3) * S * .02 + (bite ? S * .06 * (.5 + .5 * Math.sin(g.t * 26)) : 0);
        g.float = [bx, by];
        L.strokeStyle = PROP.line; L.lineWidth = 1; L.beginPath(); L.moveTo(tx, ty);
        if (u < 5) {
          L.quadraticCurveTo((tx + bx) / 2, Math.max(ty, by) + S * .1, bx, by); L.stroke();
          L.fillStyle = "#E4572E"; L.beginPath(); L.arc(bx, by, S * .075, Math.PI, 0); L.fill();
          L.fillStyle = PAPER; L.beginPath(); L.arc(bx, by, S * .075, 0, Math.PI); L.fill();
        } else if (u < 5.9) {
          // The catch arcs up out of the water and over the pet's head.
          const q = (u - 5) / .9, ex = -ps * .1 * S, ey = g.headY - .3 * S;
          const cx = bx + (ex - bx) * q, cyy = by + (ey - by) * q - Math.sin(q * Math.PI) * S;
          L.lineTo(cx, cyy); L.stroke();
          drawCatch(L, cx, cyy, S * .16, -ps * q * 6.28, g.n % 3);
          g.catchAt = [cx, cyy];
        } else if (u < 6.6) {
          const r = S * .16 * (1 - seg(u, 6.3, 6.6));
          if (r > .5) drawCatch(L, -ps * .1 * S, g.headY - .3 * S + Math.sin(u * 8) * 2, r, 0, g.n % 3);
        }
      },
      fx(g) {
        if (g.float && (crossed(g, 4.3) || crossed(g, 5))) g.splash(g.float[0], g.float[1], 7);
        if (crossed(g, 5.9) && g.n % 3 !== 2) g.sparkle(-g.ps * .1 * g.S, g.headY - .3 * g.S, 6);
      },
    },
    // Watering a sprout in a pot until it flowers.
    water: {
      pose(P, g) {
        const u = g.u, pour = u < 5.3;
        P.step = false; P.yaw = g.ps * .4; P.off = pour ? 0 : -Math.abs(Math.sin(g.t * 5)) * 3; P.flush = .3;
        P.arms[1 - g.k] = .4; g.armTo(pour ? 1.95 : 1.2);
        P.scan = [g.ps * .7, .6]; P.mouth = pour ? "small" : "smile"; P.mode = u >= 5.3 && u < 7.4 ? "happy" : "open";
      },
      back(L, g) {
        const S = g.S, u = g.u, px = g.ps * (g.A + 1.0 * S), gr = clamp01(u / 5.3), fade = 1 - seg(u, 7.4, 8), base = -S * .42;
        if (fade > 0) {
          const h = S * (.16 + .62 * gr) * fade, top = base - h, sway = S * .08 * Math.sin(g.t * 1.4);
          L.strokeStyle = PROP.leafD; L.lineWidth = Math.max(1.2, S * .06); L.lineCap = "round";
          L.beginPath(); L.moveTo(px, base); L.quadraticCurveTo(px + sway, base - h * .5, px + sway * .5, top); L.stroke();
          const steps = [0, .4, .75];
          steps.forEach((th, i) => {
            if (gr < th) return;
            const sz = S * .15 * fade * Math.min(1, (gr - th) * 5 + (i === 0 ? .4 : 0)), sd = i % 2 ? 1 : -1, ly = base - h * (.3 + .25 * i);
            L.fillStyle = PROP.leaf; L.beginPath(); L.ellipse(px + sway * .4 + sd * sz * .9, ly, sz, sz * .45, sd * -.5, 0, 7); L.fill();
          });
          if (u >= 5.3) {
            const fl = easeBack(seg(u, 5.3, 5.8)) * fade, pc = ["#F06C8F", "#F2B134", "#8A6FC2"][g.n % 3], fx = px + sway * .5;
            L.fillStyle = pc;
            for (let i = 0; i < 5; i++) { const an = i / 5 * 6.283 + g.t * .3; L.beginPath(); L.arc(fx + Math.cos(an) * S * .1 * fl, top + Math.sin(an) * S * .1 * fl, S * .08 * fl, 0, 7); L.fill(); }
            L.fillStyle = g.n % 3 === 1 ? "#E4572E" : "#F2B134"; L.beginPath(); L.arc(fx, top, S * .06 * fl, 0, 7); L.fill();
            g.flower = [fx, top];
          }
        }
        // Pot.
        L.fillStyle = PROP.pot; L.beginPath(); L.moveTo(px - S * .27, base + S * .06); L.lineTo(px + S * .27, base + S * .06); L.lineTo(px + S * .2, 0); L.lineTo(px - S * .2, 0); L.closePath(); L.fill();
        L.fillStyle = PROP.potD; rrect(L, px - S * .33, base - S * .02, S * .66, S * .13, S * .04); L.fill();
        L.fillStyle = PROP.soil; L.beginPath(); L.ellipse(px, base, S * .26, S * .045, 0, 0, 7); L.fill();
      },
      front(L, g) {
        const S = g.S, u = g.u, ps = g.ps, H = g.hand, pour = u < 5.3;
        const tilt = pour ? ps * (.45 + .06 * Math.sin(g.t * 3)) : 0, cx = H[0] + ps * S * .2, cyy = H[1] + S * .08;
        L.save(); L.translate(cx, cyy); L.rotate(tilt);
        L.fillStyle = PROP.canD; L.beginPath(); L.moveTo(ps * S * .12, -S * .02); L.lineTo(ps * S * .5, -S * .2); L.lineTo(ps * S * .53, -S * .13); L.lineTo(ps * S * .14, S * .08); L.closePath(); L.fill();
        L.strokeStyle = PROP.canD; L.lineWidth = Math.max(1.2, S * .06); L.beginPath(); L.arc(0, -S * .14, S * .13, Math.PI * 1.05, Math.PI * 1.95); L.stroke();
        L.fillStyle = PROP.can; rrect(L, -S * .2, -S * .15, S * .4, S * .3, S * .07); L.fill();
        L.restore();
        const sx = ps * S * .52, sy = -S * .17, c = Math.cos(tilt), sn = Math.sin(tilt);
        g.spout = [cx + sx * c - sy * sn, cyy + sx * sn + sy * c];
      },
      fx(g) {
        if (g.u < 5.3 && g.spout && g.every("drip", .05)) g.drop(g.spout[0], g.spout[1], g.ps * (20 + Math.random() * 20), 30, .35);
        if (crossed(g, 5.45) && g.flower) g.sparkle(g.flower[0], g.flower[1], 6);
      },
    },
    // Painting on a little easel with a long crayon; the doodle appears stroke by stroke.
    paint: {
      layout(g) {
        const S = g.S, w = .95 * S, h = 1.1 * S, x0 = g.ps * (g.A + 1.12 * S) - w / 2, y0 = -1.5 * S;
        return { S, w, h, x0, y0 };
      },
      pose(P, g) {
        const u = g.u, drawing = u < 6.6;
        P.step = false; P.yaw = g.ps * .5; P.arms[1 - g.k] = .35; P.flush = .3;
        P.off = drawing ? -Math.abs(Math.sin(g.t * 6)) * 1.5 : -Math.abs(Math.sin(g.t * 5)) * 3;
        P.mouth = drawing ? "flat" : "smile"; P.mode = drawing ? "open" : "happy"; P.scan = [g.ps * .8, -.1];
        const pen = g.pen || [g.ps * (g.A + .9 * g.S), -g.S];
        if (drawing) g.aimAt(pen[0], pen[1]); else g.armTo(.6);
      },
      back(L, g) {
        const lay = this.layout(g), S = lay.S, u = g.u, n = g.n, d = DOODLES[n % DOODLES.length];
        const lift = seg(u, 7.6, 8.4), cxp = lay.x0 + lay.w / 2;
        // Easel legs.
        stick(L, cxp - lay.w * .35, lay.y0 + lay.h * .6, cxp - lay.w * .5, 0, Math.max(1.2, S * .06), PROP.woodD);
        stick(L, cxp + lay.w * .35, lay.y0 + lay.h * .6, cxp + lay.w * .5, 0, Math.max(1.2, S * .06), PROP.woodD);
        stick(L, cxp, lay.y0 + lay.h * .5, cxp + g.ps * lay.w * .15, -1, Math.max(1, S * .05), PROP.wood);
        // A fresh sheet underneath, the finished one lifting away.
        L.fillStyle = PROP.paperD; L.fillRect(lay.x0 - 1, lay.y0 - 1, lay.w + 2, lay.h + 2);
        L.fillStyle = PAPER; L.fillRect(lay.x0, lay.y0, lay.w, lay.h);
        if (lift < 1) {
          L.save(); L.globalAlpha = 1 - lift; L.translate(0, -lift * S * .5);
          if (lift > 0) { L.fillStyle = PAPER; L.fillRect(lay.x0, lay.y0, lay.w, lay.h); }
          g.pen = drawDoodle(L, d, clamp01(u / 6.4), lay.x0 + lay.w * .1, lay.y0 + lay.h * .1, lay.w * .8, lay.h * .8, FUN[(n * 2 + 1) % FUN.length], Math.max(1.3, S * .055));
          L.restore();
        }
        stick(L, lay.x0 - S * .06, lay.y0 + lay.h + S * .02, lay.x0 + lay.w + S * .06, lay.y0 + lay.h + S * .02, Math.max(1.4, S * .07), PROP.wood);
      },
      front(L, g) {
        if (g.u >= 6.6 || !g.pen) return;
        const S = g.S, H = g.hand, p = g.pen, col = FUN[(g.n * 2 + 1) % FUN.length];
        stick(L, H[0], H[1], p[0], p[1], Math.max(1.6, S * .08), PROP.wood);
        const dx = p[0] - H[0], dy = p[1] - H[1], m = Math.hypot(dx, dy) || 1;
        stick(L, p[0] - dx / m * S * .14, p[1] - dy / m * S * .14, p[0], p[1], Math.max(1.8, S * .09), col);
      },
    },
    // Knitting a striped scarf that grows down to the ground and piles up.
    knit: {
      pose(P, g) {
        const done = g.u >= 7.6;
        P.sy = .92; P.sx = 1.06; P.off = 0; P.step = false; P.yaw = 0; P.hold = true; P.flush = .3;
        P.scan = [Math.sin(g.t * 4) * .15, .8]; P.mouth = done ? "smile" : "flat"; P.mode = done ? "happy" : "open";
      },
      back(L, g) {
        const S = g.S, gr = clamp01(g.u / 7.6), r = S * .26 * (1 - .35 * gr), bx = -g.ps * (g.A + .45 * S);
        const col = FUN[(g.n + 2) % FUN.length];
        L.fillStyle = col; L.beginPath(); L.arc(bx, -r, r, 0, 7); L.fill();
        L.strokeStyle = "rgba(255,255,255,.45)"; L.lineWidth = Math.max(1, S * .03);
        for (let i = 0; i < 3; i++) { L.beginPath(); L.arc(bx, -r, r * (.45 + i * .18), -.8 + i, 1.6 + i); L.stroke(); }
        g.ball = [bx, -r * 1.6];
      },
      front(L, g) {
        const S = g.S, u = g.u, ps = g.ps, sp = g.sp, gr = clamp01(u / 7.6), fade = 1 - seg(u, 8.3, 9);
        const C = g.toGround(0, g.cy + g.B * .42), col = FUN[(g.n + 2) % FUN.length];
        // Yarn from the ball to the needles.
        if (g.ball) { L.strokeStyle = col; L.lineWidth = Math.max(1, S * .03); L.beginPath(); L.moveTo(g.ball[0], g.ball[1]); L.quadraticCurveTo((g.ball[0] + C[0]) / 2, -S * .1, C[0], C[1]); L.stroke(); }
        // Scarf: straight down, then along the ground.
        if (fade > 0) {
          const total = S * (.15 + 1.6 * gr), down = Math.max(0, -S * .05 - C[1]), w = S * .34;
          L.save(); L.globalAlpha = fade; L.lineCap = "butt"; L.lineJoin = "round"; L.lineWidth = w;
          L.beginPath(); L.moveTo(C[0], C[1]);
          if (total <= down) L.lineTo(C[0], C[1] + total); else { L.lineTo(C[0], C[1] + down); L.lineTo(C[0] + ps * (total - down), C[1] + down); }
          L.strokeStyle = CREAM; L.stroke(); L.setLineDash([S * .12, S * .12]); L.strokeStyle = col; L.stroke(); L.setLineDash([]);
          L.restore();
        }
        // Paws holding two needles that click against each other.
        if (sp.arms) {
          L.strokeStyle = sp.c.s; L.lineCap = "round"; L.lineWidth = sp.arms.w * S;
          [-1, 1].forEach((sd) => { const sh = g.toGround(sd * g.A * .88, g.cy + S * .15); L.beginPath(); L.moveTo(sh[0], sh[1]); L.quadraticCurveTo(sh[0] + sd * S * .05, C[1] - S * .05, C[0] + sd * S * .2, C[1] - S * .02); L.stroke(); });
        }
        const click = Math.sin(g.t * 9) * .14;
        [-1, 1].forEach((sd) => {
          const an = sd * (.55 + click * sd), dx = Math.cos(an) * S * .48, dy = Math.sin(an) * S * .48;
          stick(L, C[0] - dx, C[1] - dy, C[0] + dx, C[1] + dy, Math.max(1.2, S * .05), PROP.woodD);
          L.fillStyle = PROP.wood; L.beginPath(); L.arc(C[0] - dx, C[1] - dy, S * .05, 0, 7); L.fill();
        });
      },
    },
    // Digging for treasure: shovel in, lever, fling the dirt over the shoulder; then something pops out.
    shovel: {
      geom(g) {
        const S = g.S, u = g.u, ps = g.ps, v = (u % 1.1) / 1.1, digging = u < 5.5;
        let tipY, beta;
        if (!digging) { tipY = S * .05; beta = .12; }
        else if (v < .45) { const q = v / .45; tipY = -S * .12 + S * .17 * q; beta = .3; }
        else if (v < .75) { const q = (v - .45) / .3; tipY = S * .05 - S * .3 * q; beta = .3 + .45 * q; }
        else { const q = (v - .75) / .25; tipY = -S * .25 + S * .13 * q; beta = .75 - .45 * q; }
        const tx = ps * (g.A + .95 * S), dir = [-ps * Math.sin(beta), -Math.cos(beta)];
        return { tx, tipY, dir, top: [tx + dir[0] * 1.4 * S, tipY + dir[1] * 1.4 * S], load: digging && v > .5 && v < .8 };
      },
      pose(P, g) {
        const u = g.u, v = (u % 1.1) / 1.1, digging = u < 5.5, push = v < .45;
        P.yaw = g.ps * .35; P.step = false; P.arms[1 - g.k] = .5;
        if (digging) { P.sy = push ? .94 : 1.02; P.sx = push ? 1.04 : .98; P.off = push ? 0 : -3 * Math.sin((v - .45) / .55 * Math.PI); P.mode = push ? "effort" : "open"; P.mouth = push ? "clench" : "pant"; P.tilt = g.ps * (push ? .06 : -.04); }
        else { P.mode = "happy"; P.mouth = "smile"; P.off = -Math.abs(Math.sin(g.t * 6)) * 5; P.scan = [g.ps * .5, -.6]; }
        const gm = this.geom(g); g.aimAt(gm.top[0], gm.top[1]);
      },
      back(L, g) {
        const S = g.S, u = g.u, ps = g.ps, digs = Math.min(5, Math.floor(u / 1.1)), fade = 1 - seg(u, 7.3, 8), gm = this.geom(g);
        L.globalAlpha = fade;
        L.fillStyle = PROP.hole; L.beginPath(); L.ellipse(gm.tx, -1, S * (.2 + .07 * digs), S * (.06 + .015 * digs), 0, 0, 7); L.fill();
        const mx = -ps * (g.A + .55 * S), mh = S * (.06 + .05 * digs);
        L.fillStyle = PROP.dirt; L.beginPath(); L.ellipse(mx, 0, S * (.22 + .05 * digs), mh, 0, Math.PI, 0); L.fill();
        L.globalAlpha = 1;
        if (u >= 5.5) {
          const q = easeOut(seg(u, 5.5, 6.1)), r = S * .2 * easeBack(seg(u, 5.5, 6)) * (1 - seg(u, 7.3, 8));
          if (r > .5) drawTreasure(L, gm.tx, -S * .1 - q * S * 1.1 + Math.sin(u * 4) * S * .04, r, Math.sin(u * 3) * .3, g.n % 3);
          g.treasure = [gm.tx, -S * 1.2];
        }
      },
      front(L, g) {
        const S = g.S, H = g.hand, gm = this.geom(g), d = gm.dir;
        const bx = gm.tx + d[0] * .4 * S, by = gm.tipY + d[1] * .4 * S;
        // Handle runs from the blade to the paw, with a grip bar at the top.
        stick(L, bx, by, H[0], H[1], Math.max(1.6, S * .08), PROP.woodD);
        const hx = H[0] - d[0] * .05 * S, hy = H[1] - d[1] * .05 * S;
        stick(L, hx - d[1] * .12 * S, hy + d[0] * .12 * S, hx + d[1] * .12 * S, hy - d[0] * .12 * S, Math.max(1.6, S * .08), PROP.woodD);
        L.save(); L.translate(gm.tx + d[0] * .2 * S, gm.tipY + d[1] * .2 * S); L.rotate(Math.atan2(d[1], d[0]) + Math.PI / 2);
        L.fillStyle = PROP.metal; L.beginPath(); L.moveTo(-S * .17, -S * .2); L.lineTo(S * .17, -S * .2); L.lineTo(S * .15, S * .1); L.quadraticCurveTo(0, S * .28, -S * .15, S * .1); L.closePath(); L.fill();
        L.fillStyle = PROP.metalD; L.fillRect(-S * .17, -S * .24, S * .34, S * .06);
        if (gm.load) { L.fillStyle = PROP.dirt; L.beginPath(); L.ellipse(0, -S * .02, S * .15, S * .09, 0, 0, 7); L.fill(); }
        L.restore();
        g.blade = [gm.tx + d[0] * .2 * S, gm.tipY + d[1] * .2 * S];
      },
      fx(g) {
        if (g.u < 5.5 && g.blade && ((g.prevU % 1.1) / 1.1 < .75 && (g.u % 1.1) / 1.1 >= .75)) for (let i = 0; i < 7; i++) g.dirt(g.blade[0], g.blade[1], -g.ps * (110 + Math.random() * 110), -(220 + Math.random() * 120));
        if (crossed(g, 5.6) && g.treasure) g.sparkle(g.treasure[0], g.treasure[1], 7);
      },
    },
    // Stacking blocks: picks one off the pile, tosses it onto the tower; at four the tower topples.
    blocks: {
      geom(g) { const S = g.S, bs = S * .3; return { bs, tx: g.ps * (g.A + 1.0 * S), pile: g.ps * (g.A * .55 + .1 * S) }; },
      pose(P, g) {
        const u = g.u, gm = this.geom(g), S = g.S;
        P.step = false; P.yaw = g.ps * .35; P.arms[1 - g.k] = .5;
        if (u < 6) {
          const i = Math.floor(u / 1.5), v = (u - i * 1.5) / 1.5;
          if (v < .3) { g.aimAt(gm.pile, -gm.bs * (2 - Math.floor((3 - i) / 2)) - gm.bs * .2); P.sy = .95; P.sx = 1.03; }
          else if (v < .6) g.armTo(2.4);
          else if (v < .9) g.aimAt(gm.tx, -(i + 1) * gm.bs - S * .3);
          else g.armTo(1.2);
          P.mouth = v > .55 && v < .9 ? "o" : "flat"; P.scan = [g.ps * .7, v > .6 ? -.2 : .6];
        } else if (u < 6.9) { P.scan = [g.ps * .8, -.3]; P.mouth = "wavy"; g.armTo(.5); P.tilt = -g.ps * .05; }
        else if (u < 7.8) { P.mode = "shock"; P.mouth = "o"; P.earT = 0; P.off = -Math.sin(seg(u, 6.9, 7.4) * Math.PI) * 8; P.arms = [2.6, 2.6]; }
        else { P.mode = "happy"; P.mouth = "smile"; P.off = -Math.abs(Math.sin(g.t * 6)) * 3; g.armTo(.5); }
      },
      front(L, g) {
        const S = g.S, u = g.u, gm = this.geom(g), bs = gm.bs, ps = g.ps, n = g.n;
        const col = (i) => FUN[(i + n) % FUN.length];
        const block = (x, y, rot, i, alpha) => { L.save(); L.globalAlpha = alpha; L.translate(x, y); L.rotate(rot); L.fillStyle = col(i); rrect(L, -bs / 2, -bs / 2, bs, bs, bs * .18); L.fill(); L.fillStyle = "rgba(255,255,255,.35)"; L.fillRect(-bs * .3, -bs * .3, bs * .25, bs * .25); L.restore(); };
        const placed = u < 6 ? Math.floor(u / 1.5) : 4, cur = Math.floor(u / 1.5), v = (u - cur * 1.5) / 1.5;
        // Tower (or what's left of it).
        const fadeOut = 1 - seg(u, 8.6, 10);
        if (u < 6.9) {
          const wob = u >= 6 ? ps * .06 * Math.sin((u - 6) * 16) * seg(u, 6, 6.9) : 0, pvx = gm.tx + ps * bs / 2;
          L.save(); L.translate(pvx, 0); L.rotate(wob); L.translate(-pvx, 0);
          for (let i = 0; i < placed; i++) block(gm.tx, -(i + .5) * bs, 0, i, 1);
          L.restore();
        } else {
          const q = Math.min(1, Math.pow(seg(u, 6.9, 7.6), 2)), th = ps * q * Math.PI / 2, pvx = gm.tx + ps * bs / 2;
          for (let i = 0; i < 4; i++) {
            const lx = gm.tx - pvx, ly = -(i + .5) * bs, x = pvx + lx * Math.cos(th) - ly * Math.sin(th), y = lx * Math.sin(th) + ly * Math.cos(th);
            const spread = seg(u, 7.6, 8) * i * bs * .25 * ps;
            block(x + spread, Math.min(y, -bs / 2), th + (u > 7.6 ? ps * i * .2 * seg(u, 7.6, 8) : 0), i, fadeOut);
          }
        }
        // Pile at its feet: blocks not picked up yet (it refills for the next round).
        const refill = seg(u, 9.2, 10);
        for (let j = 0; j < 4; j++) {
          const i = 3 - j, picked = u < 6 ? (cur > i || (cur === i && v >= .3)) : true;
          const a = picked ? refill : 1;
          if (a <= 0) continue;
          block(gm.pile + ps * (j % 2) * bs * 1.05, -bs / 2 - Math.floor(j / 2) * bs, (j === 3 ? .15 : 0) * ps, i, a);
        }
        // The block in hand, then flying onto the tower.
        if (u < 6 && v >= .3 && v < .9) {
          const H = g.hand, slot = [gm.tx, -(cur + .5) * bs];
          if (v < .6) block(H[0], H[1] - bs * .3, 0, cur, 1);
          else { const q = (v - .6) / .3, x = H[0] + (slot[0] - H[0]) * q, y = H[1] + (slot[1] - H[1]) * q - Math.sin(q * Math.PI) * S * .5; block(x, y, ps * q * 3.14, cur, 1); }
        }
        g.towerTop = [gm.tx, -(placed + .5) * bs];
      },
      fx(g) {
        for (let i = 0; i < 4; i++) if (crossed(g, i * 1.5 + 1.35)) g.puff(g.ps * (g.A + 1.0 * g.S), -(i) * g.S * .3, 3);
        if (crossed(g, 7.6)) g.puff(g.ps * (g.A + 1.6 * g.S), -2, 8);
      },
    },
    // Rolling a snowball that keeps growing; when it's huge it rolls off and a new one starts.
    ball: {
      geom(g) {
        const S = g.S, u = g.u, grow = clamp01(u / 6), away = easeIn(seg(u, 6, 7.2));
        const r = u < 7.2 ? S * (.26 + .44 * grow) : S * .26 * easeBack(seg(u, 7.3, 7.8));
        return { r, x: g.ps * (g.A + r + .02 * S + away * 2.6 * S), alpha: 1 - seg(u, 6.7, 7.2), away };
      },
      pose(P, g) {
        const push = g.u < 6;
        P.yaw = g.ps * .45; P.tilt = push ? g.ps * .14 : 0; P.step = push; P.off = push ? -Math.abs(Math.sin(g.t * 9)) * 1.5 : 0;
        P.mode = push ? "effort" : "happy"; P.mouth = push ? "clench" : "smile"; P.flush = push ? .9 : .3;
        if (g.sp.arms) { g.armTo(push ? 1.45 : .4); P.arms[1 - g.k] = .45; }
      },
      back(L, g) {
        const S = g.S, gm = this.geom(g), ps = g.ps;
        if (gm.r < .5 || gm.alpha <= 0) return;
        const rot = ps * (g.t * 1.6 + gm.away * 9);
        L.save(); L.globalAlpha = gm.alpha;
        L.fillStyle = PROP.snowD; L.beginPath(); L.arc(gm.x, -gm.r, gm.r, 0, 7); L.fill();
        L.fillStyle = PROP.snow; L.beginPath(); L.arc(gm.x - gm.r * .1, -gm.r * 1.08, gm.r * .86, 0, 7); L.fill();
        L.fillStyle = PROP.snowD;
        for (let i = 0; i < 4; i++) { const an = rot + i * 1.57; L.beginPath(); L.arc(gm.x + Math.cos(an) * gm.r * .55, -gm.r + Math.sin(an) * gm.r * .55, Math.max(1, gm.r * .1), 0, 7); L.fill(); }
        L.fillStyle = "#8C7A64"; const an = rot * 1.3; L.beginPath(); L.arc(gm.x + Math.cos(an) * gm.r * .7, -gm.r + Math.sin(an) * gm.r * .7, Math.max(1, gm.r * .07), 0, 7); L.fill();
        L.restore();
        g.ballFoot = [gm.x, -1];
      },
      fx(g) {
        if (g.ballFoot && g.u < 7.2 && g.every("snow", g.u < 6 ? .12 : .05)) g.snow(g.ballFoot[0] - g.ps * g.S * .1, g.ballFoot[1]);
      },
    },
  };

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
  // Head features sit on the left/right of the head, so turning swings them in toward the middle
  // (x * cos(yaw)) while topAt() keeps their base on the outline. Flat ears thin out side-on.
  function drawTop(L, sp, I, S, cy, t, mode, lx, ly, st, yaw) {
    const a = sp.sh.a * S, c = sp.c, cyw = Math.cos(yaw || 0), flat = Math.sign(cyw || 1) * (.45 + .55 * Math.abs(cyw));
    if (sp.top === "horns") {
      [-1, 1].forEach((sd) => { const x = sd * a * .48 * cyw, y = topAt(sp, S, cy, x) + S * .06; L.save(); L.translate(x, y); L.rotate(sd * .3 * cyw); L.fillStyle = CREAM; L.beginPath(); L.moveTo(-S * .11, 0); L.quadraticCurveTo(-S * .09 + sd * S * .03, -S * .28, sd * S * .09, -S * .4); L.quadraticCurveTo(S * .03, -S * .2, S * .11, 0); L.closePath(); L.fill(); L.restore(); });
    } else if (sp.top === "ears") {
      [-1, 1].forEach((sd) => { let ang = I.earA; if (st === "wait" && sd === sp.side) ang += Math.pow(Math.max(0, Math.sin(t * 2.7)), 12) * .45; const x = sd * a * .5 * cyw, y = topAt(sp, S, cy, x) + S * .1; L.save(); L.translate(x, y); L.rotate(sd * ang * cyw); L.scale(flat, 1); L.fillStyle = c.b; L.beginPath(); L.moveTo(-S * .22, S * .05); L.quadraticCurveTo(-S * .08, -S * .3, 0, -S * .42); L.quadraticCurveTo(S * .08, -S * .3, S * .22, S * .05); L.closePath(); L.fill(); L.fillStyle = c.s; L.globalAlpha = .5; L.beginPath(); L.moveTo(-S * .1, -S * .02); L.quadraticCurveTo(-S * .04, -S * .2, 0, -S * .27); L.quadraticCurveTo(S * .04, -S * .2, S * .1, -S * .02); L.closePath(); L.fill(); L.globalAlpha = 1; L.restore(); });
    } else if (sp.top === "tuft") {
      L.strokeStyle = c.b; L.lineWidth = S * .07; L.lineCap = "round"; L.beginPath();
      [-1, 0, 1].forEach((k) => { const x = k * S * .07 * cyw, y = topAt(sp, S, cy, x) + S * .04, sw = Math.sin(t * 3 + k) * S * .02; L.moveTo(x, y); L.quadraticCurveTo(x + (k * S * .04 + sw) * cyw, y - S * .16, x + (k * S * .1 + S * .04 + sw) * cyw, y - S * .26 * (1 + I.puff * .6)); });
      L.stroke();
    } else if (sp.top === "sprout") {
      const y = topAt(sp, S, cy, 0) + S * .04; L.save(); L.translate(0, y); L.scale(Math.sign(cyw || 1) * Math.max(.3, Math.abs(cyw)), 1); L.rotate((I.earA - .25) * .9 + Math.sin(t * 2) * .08);
      L.strokeStyle = c.b; L.lineWidth = S * .07; L.lineCap = "round"; L.beginPath(); L.moveTo(0, 0); L.quadraticCurveTo(S * .02, -S * .25, S * .14, -S * .36); L.stroke();
      L.fillStyle = sp.acc; L.beginPath(); L.arc(S * .16, -S * .38, S * .08, 0, 7); L.fill(); L.restore();
    }
    if (sp.eyes === "stalks") {
      [-1, 1].forEach((sd, k) => {
        const x = sd * a * .34 * cyw, y = topAt(sp, S, cy, x) + S * .05, ang = sd * .22 + I.stalk[k], Ls = S * .5, tx = x + Math.sin(ang) * Ls * cyw, ty = y - Math.cos(ang) * Ls, wob = Math.sin(t * 3 + k) * S * .03 * cyw;
        L.strokeStyle = c.b; L.lineWidth = S * .1; L.lineCap = "round"; L.beginPath(); L.moveTo(x, y + S * .05); L.quadraticCurveTo(x + Math.sin(ang) * Ls * .5 + wob, y - Math.cos(ang) * Ls * .5, tx, ty); L.stroke();
        L.fillStyle = c.b; L.beginPath(); L.arc(tx, ty, S * .2, 0, 7); L.fill();
        // Seen from behind, the eyeballs show their backs.
        if (cyw > -.15) drawEye(L, tx + Math.sin(yaw || 0) * S * .06, ty, S * .15, "white", mode, lx, ly, t, sd);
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

  // ---------- bedtime: each sleeper gets its own cushion and blanket ----------
  const CUSHIONS = [["#F1E4CC", "#D2BC93"], ["#E2EAF2", "#AFC3D8"], ["#ECE4F2", "#C6B6DA"], ["#E3EEDA", "#AFC79F"], ["#F4E1DE", "#D8B0AA"]];
  // Soft pastel blankets with a slightly deeper hem, so they never compete with the pets' own colors.
  const BLANKETS = [["#BFD9F2", "#8FB6DD"], ["#D9CFF2", "#AE9FDB"], ["#C4E6D6", "#8CC7AC"], ["#F6E2A8", "#E2C36B"], ["#F6CCDA", "#E29DB5"], ["#F5CDBF", "#E3A08A"]];
  // A wide, low cushion with a stitched seam and corner tufts. k scales it in when the pet lies down.
  function drawCushion(L, sp, S, x, y, k) {
    const w = S * sp.sh.a * 1.5 * k, h = S * .42 * k;
    const cc = CUSHIONS[sp.cozy % CUSHIONS.length];
    L.save(); L.translate(x, y);
    L.fillStyle = cc[0]; L.beginPath();
    L.moveTo(-w, -h * .35);
    L.quadraticCurveTo(-w * 1.04, -h * 1.05, -w * .55, -h);
    L.quadraticCurveTo(0, -h * 1.25, w * .55, -h);
    L.quadraticCurveTo(w * 1.04, -h * 1.05, w, -h * .35);
    L.quadraticCurveTo(w * 1.03, h * .1, w * .6, h * .12);
    L.quadraticCurveTo(0, h * .22, -w * .6, h * .12);
    L.quadraticCurveTo(-w * 1.03, h * .1, -w, -h * .35);
    L.closePath(); L.fill();
    L.strokeStyle = cc[1]; L.lineWidth = Math.max(1, S * .035); L.lineCap = "round";
    L.setLineDash([S * .08, S * .06]); L.beginPath(); L.moveTo(-w * .82, -h * .5); L.quadraticCurveTo(0, -h * .74, w * .82, -h * .5); L.stroke(); L.setLineDash([]);
    L.fillStyle = cc[1]; [-1, 1].forEach((sd) => { L.beginPath(); L.arc(sd * w * .9, -h * .7, S * .05 * k, 0, 7); L.fill(); });
    L.restore();
  }
  // A blanket tucked over the lower body. It follows the body's curve (clipped to a slightly larger
  // outline), has a soft hem, and one corner drapes over the cushion. It breathes with the body.
  function drawBlanket(L, sp, S, cy, t, k) {
    const a = sp.sh.a * S, b = sp.sh.b * S, sd = sp.side;
    const bc = BLANKETS[sp.cozy % BLANKETS.length];
    const top = cy + b * (1.05 - .8 * Math.min(1, k)), bot = cy + b * 1.15;
    L.save();
    L.save(); L.translate(0, cy); L.scale(1.07, 1.05); L.translate(0, -cy); bodyPath(L, sp, S, cy); L.restore();
    L.clip();
    L.fillStyle = bc[0]; L.beginPath(); L.moveTo(-a * 1.3, bot);
    for (let i = 0; i <= 8; i++) { const x = -a * 1.3 + 2.6 * a * i / 8; L.lineTo(x, top + Math.sin(i * 1.7 + t * .5) * S * .018); }
    L.lineTo(a * 1.3, bot); L.closePath(); L.fill();
    // Folded-over hem.
    L.strokeStyle = bc[1]; L.lineWidth = S * .07; L.lineCap = "round";
    L.beginPath(); L.moveTo(-a * 1.2, top + S * .05); L.quadraticCurveTo(0, top + S * .1, a * 1.2, top + S * .05); L.stroke();
    // A few soft dots.
    L.fillStyle = "rgba(255,255,255,.55)";
    for (const d of [[-.5, .42], [.05, .58], [.52, .38], [-.18, .8], [.6, .78]]) { L.beginPath(); L.arc(d[0] * a, top + d[1] * (bot - top), S * .045, 0, 7); L.fill(); }
    L.restore();
    // One corner hangs over the side.
    L.fillStyle = bc[0]; L.beginPath();
    L.moveTo(sd * a * .82, top + S * .08);
    L.quadraticCurveTo(sd * a * 1.18, top + S * .25, sd * a * 1.12, bot - S * .02);
    L.lineTo(sd * a * .74, bot - S * .04); L.closePath(); L.fill();
    L.strokeStyle = bc[1]; L.lineWidth = S * .035; L.beginPath(); L.moveTo(sd * a * 1.12, bot - S * .02); L.lineTo(sd * a * .74, bot - S * .04); L.stroke();
  }
  // Brow wipe: one paw comes in front of the face and sweeps across the forehead.
  function drawWipe(L, sp, S, cy, ey, at) {
    if (!sp.arms) return;
    const a = sp.sh.a * S, sd = sp.side, q = Math.min(1, at / 1.6);
    const sweep = Math.sin(q * Math.PI * 2.5);
    const hx = sd * a * .1 - sd * a * .38 * sweep, hy = ey - S * .3;
    L.strokeStyle = sp.c.s; L.lineCap = "round"; L.lineWidth = sp.arms.w * S;
    L.beginPath(); L.moveTo(sd * a * .86, cy + S * .15); L.quadraticCurveTo(sd * a * 1.05, ey, hx, hy); L.stroke();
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
        else if (p.type === "dirt") { X.fillStyle = "#8B6A45"; X.beginPath(); X.arc(p.x, p.y, p.r, 0, 7); X.fill(); }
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

    // Rotate through activities while busy / thinking / waiting (env.act pins one, for the gallery).
    if (!hop && ACTS[st]) {
      if (env.act) {
        let want = env.act === "sig" ? SIG_SCENE[sp.key] : env.act;
        if (SCENES[want] && NEEDS_ARMS.has(want) && !sp.arms) want = "ball";
        if (I.act !== want || I.actState !== st) { I.act = want; I.actState = st; I.actStart = T; }
      } else if (I.actState !== st || !I.act || T > I.actUntil) {
        if (I.actState !== st) I.act = null;
        I.act = pickAct(st, I, env.tool, env.noProps);
        I.actState = st;
        I.actStart = T;
        I.actUntil = T + actDuration(I.act);
      }
      I.actT = T - I.actStart;
    } else if (!hop) {
      I.act = null;
      I.actState = null;
    }

    const P = hop ? hopPose(I, st, t, stT) : pose(I, st, t, stT);
    P.off += emOff;
    // A fixed facing angle (the gallery uses it to show the turn slowly).
    if (env.yaw !== undefined) { P.yaw = env.yaw; P.yawDirect = true; }
    // Asleep: a cushion pops in under it and it settles onto it.
    if (P.zz) { if (!I.zzSince) I.zzSince = T; } else I.zzSince = 0;
    const cozy = P.zz ? easeBack(clamp01((T - I.zzSince) / .4)) : 0;
    if (P.zz) P.off -= S * .12 * Math.min(1, cozy);
    const e = Math.min(1, dt * 7);
    I.puff += (P.pt - I.puff) * e; I.earA += (P.earT - I.earA) * e; I.fall += (P.fall - I.fall) * Math.min(1, dt * 5); I.fringe += (P.fringe - I.fringe) * Math.min(1, dt * 4);
    I.roll += (P.roll - I.roll) * Math.min(1, dt * 10);
    const pf = I.puff, a = sp.sh.a, b = sp.sh.b, legH = (sp.legs && !hop) ? .18 : .02, cy = -(b * S) - legH * S, fg = faceGeom(sp, S, cy);

    // A busy scene poses the pet around its props (needs the body geometry to aim the working arm).
    const scene = !hop && st === "busy" && !env.noProps ? SCENES[I.act] : null;
    let g = null;
    if (scene) {
      if (!I.g || I.g.act !== I.act || I.g.start !== I.actStart) I.g = { act: I.act, start: I.actStart };
      g = I.g;
      const cyc = SCENE_TIME[I.act];
      g.S = S; g.A = a * S; g.B = b * S; g.cy = cy; g.ps = sp.side; g.k = sp.side > 0 ? 1 : 0; g.t = t; g.sp = sp;
      g.n = Math.floor(I.actT / cyc);
      g.prevU = g.u === undefined ? -1 : g.u; g.u = I.actT % cyc; if (g.u < g.prevU) g.prevU = -1;
      g.armTo = (ang) => { P.arms[g.k] = ang; };
      g.aimAt = (tx, ty) => {
        const sd = g.k ? 1 : -1, cyw = Math.max(.3, Math.abs(Math.cos(I.yaw))), lx0 = (tx - P.shx) / P.sx, ly0 = (ty - P.off) / P.sy;
        P.arms[g.k] = Math.atan2(sd * (lx0 - sd * a * S * .9 * cyw) / cyw, ly0 - (cy + S * .12));
      };
      scene.pose(P, g);
      g.headY = cy - b * S + P.off;
    }
    let mode = P.mode;
    if (mode === "open" && T > I.blinkAt) { if (T > I.blinkAt + .13) I.blinkAt = T + 2 + Math.random() * 4; else mode = "blink"; }

    // Facing: three-quarters toward where it's walking or toward its props; a spin turns it all the way round.
    const wx = I.x + (P.hx || 0);
    const moved = I.lastWx === undefined ? 0 : wx - I.lastWx;
    I.lastWx = wx;
    if (dt > 0 && Math.abs(moved) < 30) I.vx += (moved / dt - I.vx) * Math.min(1, dt * 6);
    if (P.yawDirect) I.yaw = P.yaw;
    else {
      const want = P.yaw !== undefined ? P.yaw : TURNS.has(st) ? Math.max(-1, Math.min(1, I.vx / 70)) * .7 : 0;
      I.yaw = Math.atan2(Math.sin(I.yaw), Math.cos(I.yaw));
      I.yaw += (want - I.yaw) * Math.min(1, dt * 6);
    }
    if (P.armDirect) { I.arm[0] = P.arms[0]; I.arm[1] = P.arms[1]; }
    else { const ea = Math.min(1, dt * 14); for (let k = 0; k < 2; k++) { const n = Math.atan2(Math.sin(I.arm[k]), Math.cos(I.arm[k])); I.arm[k] = n + (P.arms[k] - n) * ea; } }
    if (sp.tail === "long") { const tt = tailTarget(st, t); if (!I.tp) I.tp = tt.map((p) => p.slice()); const e2 = Math.min(1, dt * 5); I.tp.forEach((p, i) => { p[0] += (tt[i][0] - p[0]) * e2; p[1] += (tt[i][1] - p[1]) * e2; }); }
    let lx = 0, ly = st === "wait" ? -.6 : 0;
    if (P.scan) { lx = P.scan[0]; ly = P.scan[1]; }
    else if (env.cursor && (mode === "open" || mode === "blink")) { const vx = env.cursor.x - wx, vy = env.cursor.y - (I.gy + P.off + cy), m = Math.hypot(vx, vy) || 1; lx = vx / m; ly = vy / m; }
    if (sp.eyes === "stalks") { const tg = st === "wait" ? [lx * .45, lx * .45] : P.stalks, es = Math.min(1, dt * 8); I.stalk[0] += (tg[0] - I.stalk[0]) * es; I.stalk[1] += (tg[1] - I.stalk[1]) * es; }
    const rollX = I.roll * a * S;

    const L = I.L, LX = I.LW / 2, LGY = I.LH - 8, ox = wx - LX, oy = I.gy - LGY, GX = LX + rollX;
    L.setTransform(1, 0, 0, 1, 0, 0); L.clearRect(0, 0, L.canvas.width, L.canvas.height); L.setTransform(pr, 0, 0, pr, 0, 0);
    const fs = Math.abs(Math.sin(I.fall * 1.45));
    L.fillStyle = "rgba(60,60,60,.22)"; L.beginPath(); L.ellipse(GX, LGY + 1, Math.max(4, S * a * 1.05 * (1 + P.off / 70) * (1 + fs * .35)), Math.max(1.5, 3.2 * S / 32), 0, 0, 7); L.fill();
    if (cozy > 0) drawCushion(L, sp, S, GX, LGY, cozy);

    // Body transform. Fainting rotates the body onto its side and re-centres it so it lies on the ground.
    const phi = I.fall * 1.45 * sp.side, h = b + legH, ps = 1 + pf * .05;
    const Bm = new DOMMatrix().translateSelf(GX + P.shx - h * S * Math.sin(phi), LGY + P.off - a * S * Math.abs(Math.sin(phi)) * .92).rotateSelf((phi + P.tilt * (1 - I.fall)) * 180 / Math.PI);
    if (P.spin) Bm.translateSelf(0, cy).rotateSelf(P.spin * 180 / Math.PI).translateSelf(0, -cy);
    Bm.scaleSelf(P.sx * ps, P.sy * ps);
    if (g) {
      g.toGround = (x, y) => { const q = Bm.transformPoint(new DOMPoint(x, y)); return [q.x - GX, q.y - LGY]; };
      g.hand = sp.arms ? g.toGround(...handAt(sp, I, S, cy, g.k)) : [g.ps * a * S, cy];
      if (scene.back) { L.save(); L.translate(GX, LGY); scene.back(L, g); L.restore(); }
    }

    const yaw = I.yaw, turned = Math.abs(Math.sin(yaw)) > .015 || Math.cos(yaw) < 0;

    L.save();
    L.setTransform(new DOMMatrix([pr, 0, 0, pr, 0, 0]).multiplySelf(Bm));
    if (!hop) {
      if (sp.tail) { L.save(); L.scale(tailScale(sp, yaw), 1); drawTail(L, sp, I, S, cy, pf, t, st); L.restore(); }
      drawLimbs(L, sp, I, S, cy, t, P);
    }
    L.save(); L.translate(0, cy); L.rotate(I.roll); L.translate(0, -cy);
    drawTop(L, sp, I, S, cy, t, mode, lx, ly, st, yaw);
    if (sp.skin === "spiky") drawSpikes(L, sp, S, cy, 1.2 * (1 + pf * 1.5), t, P.quiver);
    else if (pf > .05 && sp.skin !== "shaggy") drawSpikes(L, sp, S, cy, pf, t, 0);
    if (sp.skin === "shaggy") drawShag(L, sp, S, cy, pf, t, P.shake, false, 0);
    L.fillStyle = c.b; bodyPath(L, sp, S, cy); L.fill(); L.strokeStyle = c.b; L.lineWidth = S * .05; L.stroke();
    L.save(); bodyPath(L, sp, S, cy); L.clip();
    if (!turned) drawSkin(L, sp, S, cy);
    L.globalAlpha = .22; L.fillStyle = c.s; L.beginPath(); L.ellipse(S * .35, cy + b * S * .85, a * S, b * S * .55, 0, 0, 7); L.fill(); L.globalAlpha = 1;
    L.restore();
    if (cozy > 0) drawBlanket(L, sp, S, cy, t, cozy);
    if (turned) {
      ensureDecals(I);
      beginDecal(I.D, I);
      drawSkin(I.D, sp, S, cy);
      drawFace(I.D, sp, S, cy, P, mode, lx, ly, t);
      if (sp.skin === "shaggy") drawShag(I.D, sp, S, cy, pf, t, P.shake, true, I.fringe);
      L.save(); bodyPath(L, sp, S, cy); L.clip(); wrapDecal(L, I.D, I, a * S, yaw, true); L.restore();
    } else {
      drawFace(L, sp, S, cy, P, mode, lx, ly, t);
      if (sp.skin === "shaggy") drawShag(L, sp, S, cy, pf, t, P.shake, true, I.fringe);
    }
    if (P.food > 0) { drawFood(L, S, 0, fg.my + S * .22, P.food); if (P.hold && !hop) drawHold(L, sp, S, cy, fg.my + S * .22, foodR(S, P.food)); }
    if (P.wipe && !hop) drawWipe(L, sp, S, cy, fg.ey, I.actT || 0);
    const M = L.getTransform(), hp = M.transformPoint(new DOMPoint(0, cy - b * S)), mp = M.transformPoint(new DOMPoint(0, fg.my));
    L.restore();
    L.restore();
    if (g && scene.front) { L.save(); L.translate(GX, LGY); scene.front(L, g); L.restore(); }
    // Paper grain over the whole layer, pet and props alike. It is fixed to the layer, so nothing shimmers.
    L.save(); L.setTransform(pr, 0, 0, pr, 0, 0); L.globalCompositeOperation = "destination-out"; L.globalAlpha = .45; L.fillStyle = I.grain; L.fillRect(0, 0, I.LW, I.LH); L.restore();

    X.save(); X.setTransform(1, 0, 0, 1, 0, 0);
    if (clip && hole) { X.setTransform(pr, 0, 0, pr, 0, 0); const rr = holeR(sp, hole.op); holePath(X, hole.cx, hole.cy, rr[0], rr[1], sp.jag); X.setTransform(1, 0, 0, 1, 0, 0); X.clip(); }
    X.globalAlpha = emA; X.drawImage(L.canvas, Math.round(ox * pr), Math.round(oy * pr)); X.restore();

    // Effects in world coordinates.
    const hx = hp.x / pr + ox, hy = hp.y / pr + oy, mx = mp.x / pr + ox, my = mp.y / pr + oy;
    if (st === "busy") {
      if (tick(I, "sw", dt, hop ? .3 : .13)) { const d = R() < .5 ? -1 : 1; parts.emit("sweat", hx + d * S * .3 * R(), hy + S * .3, d * (40 + R() * 55) * (hop ? .6 : 1), -(55 + R() * 45), .8, { g: 330, r: hop ? 1.3 : 2 }); }
      if (!hop && tick(I, "st", dt, .24)) parts.emit("steam", hx + (R() - .5) * S * .8, hy - 2, (R() - .5) * 12, -30, 1, { r: 2.5, grow: 8 });
      if (["be", "misc", "da", "fe"].includes(sp.key) && (P.step || P.stomp || hop) && tick(I, "du", dt, hop ? .4 : .18)) parts.emit("dust", wx + rollX + (R() * 2 - 1) * S * .7, I.gy, (R() - .5) * 40, -12, .5, { r: 2, grow: 7 });
      if (sp.key === "ops" && !hop && P.shake > .3 && tick(I, "hr", dt, .07)) parts.emit("hair", hx + (R() - .5) * S * 1.6, hy + S * (.3 + R() * .8), (R() - .5) * 70, -25, .8, { g: 150, a: R() * 6, col: c.b });
      if (P.blast > .3 && tick(I, "blast", dt, .025)) parts.emit("steam", hx + (R() - .5) * S * .5, hy - 4, (R() - .5) * 40, -100 - R() * 70, .9, { r: 3, grow: 11 });
      if (P.sniff && tick(I, "sniff", dt, .45)) parts.emit("dust", mx + (R() - .5) * S * .5, I.gy - 1, (R() - .5) * 24, -8, .45, { r: 1.5, grow: 5 });
    }
    if (st === "compact") {
      const ph = stT % 4.5;
      if (P.food > 0 && tick(I, "cr", dt, .14)) parts.emit("crumb", mx, my, (R() - .5) * 70, -30 - R() * 30, .7, { g: 260, r: hop ? 1 : 1.5, a: R() * 6, spin: (R() - .5) * 12 });
      if (I.prevPh < 3 && ph >= 3) for (let i = 0; i < 3; i++) parts.emit("steam", mx + (i - 1) * 3, my - 2, (i - 1) * 14, -22 - i * 4, .9, { r: 2, grow: 6 });
      I.prevPh = ph;
    }
    if (g && scene.fx) {
      const W = (x, y) => [wx + rollX + x, I.gy + y];
      g.every = (key, every) => tick(I, "sc-" + key, dt, every);
      g.splash = (x, y, n) => { const p = W(x, y); for (let i = 0; i < n; i++) parts.emit("sweat", p[0], p[1], (R() - .5) * 90, -(60 + R() * 70), .5, { g: 380, r: 1.5 }); };
      g.drop = (x, y, vx, vy, life) => { const p = W(x, y); parts.emit("sweat", p[0], p[1], vx, vy, life, { g: 520, r: 1.4 }); };
      g.sparkle = (x, y, n) => { const p = W(x, y); for (let i = 0; i < n; i++) { const an = -Math.PI * (i / Math.max(1, n - 1)); parts.emit("spark", p[0], p[1], Math.cos(an) * 60, Math.sin(an) * 60 - 15, .7, { g: 60, r: 2.4 }); } };
      g.dirt = (x, y, vx, vy) => { const p = W(x, y); parts.emit("dirt", p[0], p[1], vx, vy, .8, { g: 520, r: 1.6 + R() * 1.6 }); };
      g.puff = (x, y, n) => { const p = W(x, y); for (let i = 0; i < n; i++) parts.emit("dust", p[0] + (R() - .5) * S * .4, p[1], (R() - .5) * 50, -10 - R() * 15, .5, { r: 2, grow: 7 }); };
      g.snow = (x, y) => { const p = W(x, y); parts.emit("steam", p[0], p[1], -g.ps * (10 + R() * 25), -(10 + R() * 20), .6, { r: 1.8, grow: 4 }); };
      scene.fx(g);
    }
    if (st === "done" && !I.sparked) { I.sparked = true; for (let i = 0; i < 7; i++) { const an = -Math.PI * (i / 6); parts.emit("spark", hx, hy + S * .3, Math.cos(an) * 70, Math.sin(an) * 70 - 20, .8, { g: 60, r: hop ? 2 : 3 }); } }
    X.save(); X.setTransform(pr, 0, 0, pr, 0, 0);
    if (I.fall > .6) for (let i = 0; i < 3; i++) { const an = t * 3 + i * 2.094; X.globalAlpha = Math.sin(an) < 0 ? .5 : 1; star(X, hx + Math.cos(an) * S * .5, hy - S * .2 + Math.sin(an) * S * .14, Math.max(2, 3.6 * S / 32), "#F2B134"); }
    X.globalAlpha = 1;
    // Snot bubble while asleep: grows with each breath, then pops.
    if (P.zz && cozy >= 1 && !env.noBubbles) {
      const cyc = (t * .14) % 1;
      if (cyc < .75) {
        const q = cyc / .75, r = S * (.04 + .2 * q) * (1 + .05 * Math.sin(t * 5.5));
        const bxp = mx + S * .1 + r * .7, byp = my - S * .02;
        X.fillStyle = "rgba(190,225,255,.35)"; X.strokeStyle = "rgba(110,170,230,.85)"; X.lineWidth = 1;
        X.beginPath(); X.arc(bxp, byp, r, 0, 7); X.fill(); X.stroke();
        X.strokeStyle = "rgba(255,255,255,.9)"; X.beginPath(); X.arc(bxp, byp, r * .65, Math.PI * 1.1, Math.PI * 1.45); X.stroke();
        I.bubbleR = r; I.bubbleAt = [bxp, byp];
      } else if (I.bubbleR) {
        for (let i = 0; i < 6; i++) { const an = i / 6 * Math.PI * 2; parts.emit("sweat", I.bubbleAt[0] + Math.cos(an) * I.bubbleR, I.bubbleAt[1] + Math.sin(an) * I.bubbleR, Math.cos(an) * 50, Math.sin(an) * 50 - 20, .35, { g: 200, r: 1.1 }); }
        I.bubbleR = 0;
      }
    }
    if (!hop && !env.noBubbles) {
      const bx = wx - S * 1.45, by = I.gy + P.off - (2 * b + legH) * S - S * .25;
      if (env.bubble === "alert") { const n = P.anger > .5 ? 2 : 1; X.strokeStyle = "#E4572E"; X.fillStyle = "#E4572E"; X.lineWidth = 3.2; X.lineCap = "round"; for (let i = 0; i < n; i++) { const qx = bx + i * 8; X.beginPath(); X.moveTo(qx, by - 16); X.lineTo(qx + 1, by - 5); X.stroke(); X.beginPath(); X.arc(qx + 1, by + 1, 1.9, 0, 7); X.fill(); } }
      else if (env.bubble === "wait") { X.fillStyle = c.b; X.font = "500 18px -apple-system, sans-serif"; X.fillText("?", bx - 4, by + 2); }
      else if (P.zz) {
        // Three z's of growing size drifting up and away.
        X.fillStyle = c.s;
        for (let i = 0; i < 3; i++) {
          const z = (t * .3 + i / 3) % 1;
          X.globalAlpha = Math.sin(z * Math.PI) * .9;
          X.font = `600 ${Math.round(8 + z * 9)}px -apple-system, sans-serif`;
          X.fillText("z", hx + S * .35 + z * S * .7, hy - 2 - z * S * .9);
        }
        X.globalAlpha = 1;
      }
      if (P.think) { X.fillStyle = PAPER; X.strokeStyle = "#CFC8B8"; X.lineWidth = 1; const x0 = hx + S * .45, y0 = hy - S * .05; [[0, 0, 1.8], [6, -7, 2.6]].forEach((q) => { X.beginPath(); X.arc(x0 + q[0], y0 + q[1], q[2], 0, 7); X.fill(); X.stroke(); }); const cx = x0 + 18, cyy = y0 - 20; X.beginPath(); X.ellipse(cx, cyy, 15, 10, 0, 0, 7); X.fill(); X.stroke(); const n = Math.floor(t * 2.5) % 4; X.fillStyle = INK; for (let i = 0; i < n; i++) { X.beginPath(); X.arc(cx - 6 + i * 6, cyy, 1.6, 0, 7); X.fill(); } }
    }
    X.restore();
    return { x: wx + rollX, top: I.gy + P.off - (2 * b + legH) * S - S * .45, bottom: I.gy + 2, halfW: Math.max(S * a * 1.2, S) };
  }

  window.Pets = { makeSpecies, makeCreature, renderCreature, Particles, COLORS, TYPE_LABEL, SPECIES_NAME, ACTS };
})();
