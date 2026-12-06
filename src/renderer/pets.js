// Crayon monster rendering for the overlay (ported from design/crayon-pets.html).
// Classic script on purpose: works from file:// in both Electron and a plain browser. Exposes window.Pets.
(function () {
  "use strict";

  const INK = "#1E2433", PAPER = "#FFFDF7", CREAM = "#F6E7CF", VOID = "#161A24", SWEAT = "#7EC8F0";
  // Body color per project (hashed); species shape per project type.
  // Ten clearly different colors (spread over hue, plus a brown and a slate that differ in lightness
  // and saturation). The main process hands out colors so live pets don't share one; keep this list in
  // sync with PALETTE in src/main/sessions.js.
  const COLORS = [
    { b: "#4A9FE0", s: "#2C77B5" }, { b: "#8E6CD6", s: "#6748AE" }, { b: "#F27BA8", s: "#C9537F" },
    { b: "#E5533D", s: "#B33621" }, { b: "#F59A3C", s: "#C8711A" }, { b: "#F2C230", s: "#C49612" },
    { b: "#7CC24A", s: "#56962A" }, { b: "#2FB3A0", s: "#1C8576" }, { b: "#A9774E", s: "#7D5232" },
    { b: "#8C97AD", s: "#66718A" },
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
  const TYPE_LABEL = { fe: "前端", be: "后端", da: "数据 / ML", ops: "基础设施", mo: "客户端", doc: "文档 / 写作", misc: "其他" };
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
      L: null, pr: 0, LW: Math.ceil(S0 * 8), LH: Math.ceil(S0 * 4.4 + 34), yaw: 0, vx: 0, heat: 0, workT: 0,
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
  // Busy pets do work that looks like work, picked by the tool in use: reading and searching is
  // flipping through a huge book, editing code is stir-frying, running commands (and anything else)
  // is hauling bricks or digging. Short interludes (steam, wiping the brow) break up long stretches.
  const SCENE_TIME = { haul: 12, book: 10, wok: 6, shovel: 8, chop: 7, scroll: 8, hammer: 9, coffee: 3.6 };
  const ACTS = {
    busy: {
      base: ["haul", "book", "wok", "shovel", "chop", "scroll", "hammer", "steam", "wipe", "coffee", "stretch", "slump"],
      read: ["book", "book", "scroll", "scroll", "lookout", "coffee"],
      write: ["wok", "wok", "chop", "chop", "steam", "stretch"],
      run: ["haul", "haul", "shovel", "hammer", "hammer", "slump"],
    },
    think: { base: ["ponder", "loading", "tangle", "scratch", "mull", "stare", "shake"] },
    wait: { base: ["tap", "beckon", "sit", "sulk", "doze"] },
    idle: { base: ["breathe", "breathe", "lookaround", "hop", "sitdown", "stretch", "yawn"] },
  };
  const ACT_TIME = {
    spin: [2.6, 2.6], steam: [3.2, 3.2], wipe: [1.8, 1.8], lookout: [4, 6], sniff: [5, 7],
    ponder: [4, 7], loading: [3.5, 6], tangle: [4.2, 4.2], scratch: [3, 5], mull: [5, 8], stare: [4, 6], shake: [2.5, 2.5],
    stretch: [2.4, 2.4], slump: [3, 3], sulk: [6, 9], doze: [5, 5], breathe: [4, 8], lookaround: [4, 6], hop: [2.4, 2.4], sitdown: [5, 9], yawn: [2.2, 2.2], tap: [5, 8], beckon: [2.5, 3.5], sit: [6, 10],
  };
  const NEEDS_ARMS = new Set(["wipe", "scratch", "beckon", "wok", "shovel", "chop", "hammer", "coffee", "scroll"]);
  // Takes the kind the main process worked out per agent ("read" / "write" / "run"), or a bare
  // Claude Code tool name (gallery and mock data).
  function toolKind(name) {
    if (!name) return "";
    if (name === "read" || name === "write" || name === "run") return name;
    if (/^(Read|Grep|Glob|LS|WebFetch|WebSearch)$/.test(name)) return "read";
    if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return "write";
    if (name === "Bash") return "run";
    return "";
  }
  function pickAct(st, I, tool, noProps) {
    const g = ACTS[st], kind = toolKind(tool), arms = !!I.sp.arms;
    if (st === "busy" && !noProps) {
      // A pet that just got to work starts with the job that matches the tool.
      if (!I.act) return ({ read: "book", write: arms ? "wok" : "haul" })[kind] || "haul";
      // After a hot stretch it often stops to wipe its brow.
      if (I.heat > .6 && arms && I.act !== "wipe" && Math.random() < .5) return "wipe";
    }
    let pool = st === "busy" && kind && Math.random() < .8 ? g[kind].slice() : g.base.concat(g[kind] || []);
    if (!arms) pool = pool.filter((a) => !NEEDS_ARMS.has(a));
    if (noProps) pool = pool.filter((a) => !SCENE_TIME[a]);
    if (st === "busy" && !noProps && !pool.some((a) => SCENE_TIME[a])) pool.push("haul");
    if (!pool.length) pool = ["steam"];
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
      P.heat = .35;
      if (u < 1.2) { const q = u / 1.2; P.yaw = easeInOut(q) * Math.PI * 4; P.yawDirect = true; P.off = -Math.sin(q * Math.PI) * 12; P.arms = [2.5, 2.5]; P.mouth = "open"; P.mode = "happy"; P.step = false; }
      else { P.off = -Math.abs(s(t * 8)) * 2; P.mode = "happy"; P.mouth = "smile"; P.arms = [.4, .4]; P.step = false; }
    } else if (a === "steam") {
      // Holds its breath, swells up red, then blows off a big puff of steam.
      const ph = (at % 3.2) / 3.2;
      if (ph < .7) { const q = ph / .7; P.heat = .5 + .5 * q; P.flush = 1; P.sx = 1 + .1 * q; P.sy = 1 + .08 * q; P.shx = s(t * 40) * q * 1.5; P.mode = "effort"; P.mouth = "clench"; P.arms = [.4, .4]; P.off = 0; P.step = false; }
      else { const q = (ph - .7) / .3; P.heat = .2; P.sx = 1.1 - .1 * q; P.sy = 1.08 - .08 * q; P.blast = 1 - q; P.mode = "closed"; P.mouth = "o"; P.off = -Math.sin(q * Math.PI) * 10; P.arms = [2.4, 2.4]; }
    } else if (a === "wipe") {
      // Stops to wipe its brow.
      P.wipe = true; P.heat = .15; P.mode = "happy"; P.mouth = "pant"; P.off = 0; P.sx = 1; P.sy = 1; P.step = false; P.arms = [.35, .35];
    } else if (a === "lookout") {
      // Up on tiptoes, scanning the horizon.
      P.sy = 1.12; P.sx = .94; P.off = -4 - Math.abs(s(t * 2)) * 2; P.scan = [s(t * 1.3), -.4]; P.step = false; P.heat = .15;
      P.arms = sp.side < 0 ? [2.9, .6] : [.6, 2.9]; P.mouth = "o"; P.stalks = [s(t * 1.3) * .6, s(t * 1.3) * .6]; P.earT = 0;
    } else if (a === "sniff") {
      // Nose down, shuffling around sniffing.
      P.sy = .88; P.sx = 1.08; P.off = 0; P.hx = s(at * .9) * 22; P.tilt = Math.cos(at * .9) * .06; P.heat = .2;
      P.scan = [s(t * 5) * .5, .9]; P.step = true; P.mouth = "small"; P.sniff = true; P.stalks = [.5 + s(t * 4) * .2, -.5 - s(t * 4) * .2]; P.arms = [.45, .45];
    } else if (a === "stretch") {
      // Reaches up as high as it can, eyes shut, then lets go.
      const q = at / 2.4;
      if (q < .6) { const k = Math.sin(seg(q, 0, .6) * Math.PI); mood(P, "sigh"); P.mouth = "yawn"; P.arms = [.4 + 2.5 * k, .4 + 2.5 * k]; P.sy = 1 + .1 * k; P.sx = 1 - .07 * k; P.off = -3 * k; }
      else { mood(P, "happy"); P.off = 0; }
      P.step = false; P.heat = .15;
    } else if (a === "slump") {
      // Slumps with a sigh, shakes it off, perks back up.
      const q = at / 3;
      if (q < .6) { mood(P, "tired"); P.mouth = "frown"; P.sy = .86; P.sx = 1.1; P.tilt = .12 * sp.side; P.arms = [.1, .1]; P.off = 0; P.sigh = true; }
      else if (q < .75) { mood(P, "determined"); P.mode = "effort"; P.shx = s(t * 34) * 2.5; }
      else { mood(P, "determined"); P.off = -Math.sin(seg(q, .75, .9) * Math.PI) * 8; P.arms = sp.side < 0 ? [2.6, .4] : [.4, 2.6]; }
      P.step = false; P.heat = .2;
    } else if (SCENE_TIME[a]) {
      // Scenes pose the pet later, once the body geometry is known (see SCENES).
      P.off = 0; P.step = false; P.arms = [.4, .4];
    }
  }

  // ---------- moods: brows, lids and little extras that carry the feeling ----------
  // brows: [left, right], each [tilt, lift]. tilt > 0 pulls the inner end down (cross), < 0 lifts it (worried).
  const MOODS = {
    calm: { brows: [[0, .05], [0, .05]] },
    happy: { brows: [[-.15, .3], [-.15, .3]], eye: "happy", mouth: "smile" },
    excited: { brows: [[-.2, .45], [-.2, .45]], sparkle: 1, mouth: "open" },
    determined: { brows: [[.38, 0], [.38, 0]], mouth: "flat" },
    focus: { brows: [[.28, -.05], [.28, -.05]], lids: [.2, .2], mouth: "tongue" },
    tired: { brows: [[-.12, -.1], [-.12, -.1]], lids: [.5, .5], bags: 1, mouth: "flat" },
    impatient: { brows: [[.22, -.05], [.22, -.05]], lids: [.32, .32], mouth: "flat" },
    sigh: { brows: [[-.38, .05], [-.38, .05]], eye: "closed", mouth: "small" },
    worried: { brows: [[-.48, .15], [-.48, .15]], mouth: "wavy" },
    sad: { brows: [[-.58, .1], [-.58, .1]], tear: 1, mouth: "frown" },
    angry: { brows: [[.65, -.08], [.65, -.08]], vein: 1, mouth: "pout" },
    skeptical: { brows: [[.05, .5], [.32, -.12]], lids: [0, .42], mouth: "smirk" },
    confused: { brows: [[-.38, .38], [.32, -.05]], mouth: "wavy" },
    blank: { pupil: .45, mouth: "small" },
    surprised: { brows: [[-.1, .55], [-.1, .55]], eye: "shock", mouth: "o" },
    pleading: { brows: [[-.48, .2], [-.48, .2]], sparkle: 1, pupil: 1.35, mouth: "small" },
  };
  // How the head features and tail carry each mood. ears: outward tilt per ear (0 = straight up,
  // ~1 = flopped down). tuft: shape of the hair strands. tail: how the tail moves. puff: fur bristling.
  const FEAT = {
    calm: { ears: [.25, .25], tuft: "up", tail: "sway", sprout: 0, stalks: [0, 0] },
    happy: { ears: [.12, .12], wig: 1, tuft: "wag", tail: "wag", sprout: -.1, stalks: [-.15, .15] },
    excited: { ears: [.02, .02], wig: 2, tuft: "spring", tail: "wagFast", sprout: -.05, stalks: [-.3, .3], stalkLen: 1.12 },
    determined: { ears: [.12, .12], tuft: "up", tail: "stiff", sprout: 0, stalks: [.15, -.15] },
    focus: { ears: [.1, .1], tuft: "up", tail: "still", sprout: 0, stalks: [.2, -.2] },
    tired: { ears: [.9, .9], tuft: "droop", tail: "droop", sprout: 1.1, stalks: [-.7, .7], stalkLen: .82 },
    impatient: { ears: [.3, .3], flick: 1, tuft: "up", tail: "flick", sprout: .1, stalks: [.1, -.1] },
    sigh: { ears: [.75, .75], tuft: "droop", tail: "droop", sprout: .9, stalks: [-.6, .6], stalkLen: .85 },
    worried: { ears: [.6, .6], tremble: 1, tuft: "droop", tail: "tuck", sprout: .7, stalks: [-.3, .3], stalkLen: .8 },
    sad: { ears: [1.05, 1.05], tuft: "droop", tail: "tuck", sprout: 1.3, stalks: [-.8, .8], stalkLen: .75 },
    angry: { ears: [.8, .8], tuft: "zig", tail: "stiff", sprout: -.05, stalks: [.4, -.4], puff: .45, hot: 1 },
    skeptical: { ears: [.08, .5], tuft: "bend", tail: "sway", sprout: .35, stalks: [.1, .45] },
    confused: { ears: [.02, .65], tuft: "curl", tail: "curl", sprout: .5, stalks: [.45, -.45] },
    blank: { ears: [.35, .35], tuft: "up", tail: "still", sprout: .2, stalks: [0, 0] },
    surprised: { ears: [-.08, -.08], tuft: "tall", tail: "stiff", sprout: -.1, stalks: [-.1, .1], stalkLen: 1.15, puff: .3 },
    pleading: { ears: [.75, .75], tuft: "droop", tail: "wagSlow", sprout: .6, stalks: [-.4, .4] },
  };
  function mood(P, name, keepMouth) {
    const m = MOODS[name];
    P.mood = name; P.brows = m.brows || null; P.lids = m.lids || [0, 0]; P.sparkle = m.sparkle || 0; P.pupil = m.pupil || 1;
    P.tear = m.tear || 0; P.bags = m.bags || 0; P.vein = m.vein || 0;
    P.mode = m.eye || "open";
    if (m.mouth && !keepMouth) P.mouth = m.mouth;
  }

  // ---------- features come alive: mood poses, follow-through sway, twitches ----------
  // Returns the extra fur puff the mood calls for (angry or startled pets bristle).
  function expressFeatures(I, P, st, t, T, dt) {
    const f = FEAT[P.mood] || FEAT.calm, k = Math.min(1, dt * 9);
    // Follow-through: a damped spring driven by the body's motion, so ears, hair and stalks lag and
    // swing a little after every hop, step and stop.
    const vy = I.lastOff === undefined ? 0 : (P.off - I.lastOff) / Math.max(dt, 1 / 120);
    I.lastOff = P.off;
    const force = -40 * (I.flop || 0) - 5 * (I.flopV || 0) + Math.max(-300, Math.min(300, vy)) * .12 - Math.max(-200, Math.min(200, I.vx || 0)) * .06;
    I.flopV = (I.flopV || 0) + force * dt; I.flop = Math.max(-.6, Math.min(.6, (I.flop || 0) + I.flopV * dt));
    // Ears: the mood's pose, a happy wiggle, a nervous tremble, an impatient flick, plus a stray twitch
    // now and then; the follow-through flops them outward.
    if (!I.ear) { I.ear = [.25, .25]; I.twitch = [T + 2 + Math.random() * 4, T + 3 + Math.random() * 4]; }
    const sleepy = P.zz || st === "faint", poked = st === "puff";
    for (let i = 0; i < 2; i++) {
      let want = sleepy ? .85 : poked ? 1.15 : st === "alert" && P.anger < .5 ? .7 : f.ears[i];
      if (f.wig && !sleepy) want += Math.sin(t * (f.wig > 1 ? 13 : 8) + i * 1.3) * .1 * f.wig;
      if (f.tremble) want += Math.sin(t * 38 + i) * .05;
      if (f.flick && i === (I.sp.side > 0 ? 1 : 0)) want -= Math.pow(Math.max(0, Math.sin(t * 2.7)), 12) * .45;
      if (!sleepy && T > I.twitch[i]) { if (T > I.twitch[i] + .16) I.twitch[i] = T + 3 + Math.random() * 5; else want -= .3; }
      want += I.flop;
      I.ear[i] += (want - I.ear[i]) * Math.min(1, dt * 14);
    }
    // Hair, sprout, eyestalks and tail take the mood too.
    P.tuft = sleepy ? "droop" : poked ? "tall" : f.tuft;
    const sprWant = (sleepy ? 1.1 : f.sprout) + (f.tremble ? Math.sin(t * 36) * .06 : 0) + (f.wig ? Math.sin(t * 6) * .12 * f.wig : Math.sin(t * 2) * .06) + I.flop * .8;
    I.sprA = I.sprA === undefined ? sprWant : I.sprA + (sprWant - I.sprA) * k;
    if (!sleepy && st !== "think" && st !== "held" && st !== "faint") { P.stalks = [P.stalks[0] + f.stalks[0] - I.flop * .5, P.stalks[1] + f.stalks[1] + I.flop * .5]; if (f.tremble) { P.stalks[0] += Math.sin(t * 30) * .05; P.stalks[1] -= Math.sin(t * 30) * .05; } }
    I.stalkLen = (I.stalkLen || 1) + ((f.stalkLen || 1) - (I.stalkLen || 1)) * k;
    I.tailMood = sleepy ? "droop" : f.tail;
    I.hot = (I.hot || 0) + ((f.hot ? 1 : 0) - (I.hot || 0)) * k;
    // A small squash-and-stretch pop whenever the mood changes, so a new feeling lands.
    if (P.mood !== I.lastMood) { if (I.lastMood) I.popAt = T; I.lastMood = P.mood; }
    const pq = (T - (I.popAt || -9)) / .28;
    if (pq < 1) { const s = Math.sin(pq * Math.PI); P.sy *= 1 + .06 * s; P.sx *= 1 - .04 * s; }
    I.mpuff = (I.mpuff || 0) + ((f.puff || 0) - (I.mpuff || 0)) * k;
    return I.mpuff;
  }

  // ---------- transitions: ease out of the last pose instead of snapping into the next ----------
  const BLEND_KEYS = ["off", "sx", "sy", "tilt", "shx", "hx", "pupil"];
  // Reactions that should land at once (a poke, being picked up or thrown, tearing in or out).
  const QUICK = new Set(["puff", "fly", "held", "land", "spawn", "leave"]);
  function snapPose(P) {
    const o = { brows: P.brows ? P.brows.map((b) => b.slice()) : [[0, 0], [0, 0]], hadBrows: !!P.brows, browA: P.browA === undefined ? 1 : P.browA, lids: P.lids.slice() };
    BLEND_KEYS.forEach((k) => { o[k] = P[k] || 0; });
    return o;
  }
  function blendPose(P, F, e) {
    BLEND_KEYS.forEach((k) => { P[k] = F[k] + ((P[k] || 0) - F[k]) * e; });
    const to = P.brows || F.brows;
    P.brows = to.map((b, i) => [F.brows[i][0] + (b[0] - F.brows[i][0]) * e, F.brows[i][1] + (b[1] - F.brows[i][1]) * e]);
    // Brows that appear or disappear fade rather than pop.
    P.browA = !P.brows || !F.hadBrows ? (F.hadBrows ? F.browA * (1 - e) : e) : 1;
    if (F.hadBrows && !to) P.browA = F.browA * (1 - e);
    P.lids = P.lids.map((l, i) => F.lids[i] + (l - F.lids[i]) * e);
  }

  // ---------- poses: shared state signals first, then each species' own way of doing it ----------
  function sleepPose(P, t) { P.sx = 1.1; P.sy = .86 + .03 * Math.sin(t * 1.8); P.earT = .8; P.mode = "closed"; P.arms = [.15, .15]; P.mouth = "small"; P.fringe = 1; P.stalks = [-.7, .7]; P.zz = true; }
  function wave(P, sp, t) { const up = 2.6 + Math.sin(t * 10) * .35; P.arms = sp.side < 0 ? [up, .35] : [.35, up]; }
  function pose(I, st, t, stT) {
    const sp = I.sp, k = sp.key, s = Math.sin;
    const P = { off: 0, sx: 1, sy: 1, tilt: 0, shx: 0, arms: [.35, .35], armDirect: false, akimbo: false, hold: false, earT: .25, mode: "open", pt: 0, fall: 0, roll: 0, stalks: [0, 0], mouth: null, fringe: 0, shake: 0, scan: null, step: false, stomp: false, food: 0, belly: 0, flush: 0, anger: 0, bigSweat: false, quiver: 0, zz: false, brows: null, lids: [0, 0], pupil: 1, sparkle: 0, tear: 0, bags: 0, vein: 0, over: null };
    mood(P, "calm");
    if (st === "spawn" || st === "idle") { P.sy = 1 + .02 * s(t * 2); P.sx = 1 / P.sy; if (stT > 1.6 && stT < 3.4) { wave(P, sp, t); mood(P, "happy"); } }
    else if (st === "walk") { const b = Math.abs(s(t * 10)); P.off = -b * 3; P.step = true; P.arms = [.6 + s(t * 10) * .3, .6 - s(t * 10) * .3]; if (k === "da") P.roll = s(t * 6) * .25; }
    else if (st === "run") { const b = Math.abs(s(t * 13)); P.off = -b * 8; P.step = true; P.arms = [2.3 + s(t * 16) * .4, 2.3 - s(t * 16) * .4]; mood(P, "determined"); P.mouth = "open"; P.earT = .05; if (k === "da") P.roll = s(t * 8) * .4; }
    else if (st === "think") { P.tilt = .12 * sp.side + s(t * .8) * .03; P.scan = [.5 * sp.side, -.6]; P.earT = .35; P.stalks = [s(t * .9) * .4, s(t * 1.1 + 2) * .4]; mood(P, "skeptical"); }
    else if (st === "busy") { const b = Math.abs(s(t * 8)); P.off = -b * 5; P.sx = 1 + .06 * (1 - b); P.sy = 1 / P.sx; P.earT = .15; P.arms = [.45, .45]; P.step = true; P.heat = .4; mood(P, "determined"); }
    else if (st === "wait") { P.tilt = s(t * 1.5) * .06; P.earT = .3; const up = 2.5 + s(t * 5) * .25; P.arms = sp.side < 0 ? [up, .35] : [.35, up]; mood(P, "pleading"); }
    else if (st === "alert") {
      const ang = clamp01((stT - 4) / 2), b = Math.abs(s(t * 4.5)), sq = 1 + .1 * Math.pow(1 - b, 3);
      P.off = -b * 14 * (1 - .6 * ang); P.sx = sq * (1 + .3 * ang); P.sy = (1 / sq) * (1 + .3 * ang); P.earT = .02 + .6 * ang; P.pt = .12;
      P.arms = [2.6 + s(t * 16) * .3, 2.6 + s(t * 16 + 1) * .3]; P.anger = ang; P.flush = ang; if (ang > .5) P.akimbo = true;
      // Begs first, then gets cross.
      if (ang < .5) { mood(P, "pleading"); P.mouth = "open"; } else { mood(P, "angry"); P.vein = ang > .8 ? 1 : 0; }
    }
    // Compacting the context: spins a hula hoop to slim the belly back down.
    else if (st === "compact") {
      const w = t * 9;
      mood(P, stT < 4 ? "determined" : "happy"); if (stT < 4) P.mode = "effort";
      P.shx = Math.cos(w) * 2.4; P.tilt = Math.sin(w) * .05; P.off = -Math.abs(Math.sin(w)) * 1;
      P.arms = [2.5 + Math.sin(w) * .15, 2.5 - Math.sin(w) * .15]; P.heat = .65; P.hoop = w; P.step = false;
    }
    else if (st === "done") {
      if (stT < 1.6) { mood(P, "happy"); P.mouth = "open"; P.off = -Math.abs(s(t * 6)) * 8; P.arms = [2.6 + s(t * 10) * .3, 2.6 + s(t * 10 + 1) * .3]; }
      else if (stT < 3) { const q = (stT - 1.6) / 1.4, y = s(Math.min(1, q * 1.3) * Math.PI); mood(P, "sigh"); P.sx = 1 - .08 * y; P.sy = 1 + .12 * y; P.arms = [.35 + 2.5 * y, .35 + 2.5 * y]; P.mouth = y > .2 ? "yawn" : "small"; P.earT = .25 + .4 * q; }
      else sleepPose(P, t);
    }
    else if (st === "sleep") sleepPose(P, t);
    // The turn is over but work it started is still running: sits and keeps an eye on it, hourglass overhead.
    else if (st === "bg") { P.sy = .92 + .015 * s(t * 1.6); P.sx = 1 / P.sy; P.arms = [.22, .22]; mood(P, "calm"); P.over = "hourglass"; P.scan = [s(t * .4) * .5, .15]; P.earT = .3; P.stalks = [s(t * .5) * .25, s(t * .6 + 1) * .25]; P.tilt = s(t * .4) * .04; }
    else if (st === "puff") { P.pt = 1; P.shx = s(t * 30) * .8; P.earT = 1.15; mood(P, "surprised"); P.vein = 1; P.arms = [1.6, 1.6]; P.mouth = "zig"; }
    else if (st === "faint") { P.fall = 1; mood(P, "sad"); P.mode = "dizzy"; P.arms = [.25, .25]; P.earT = .9; P.mouth = "wavy"; P.stalks = [-.9, .9]; }
    else if (st === "leave") { if (stT < .5) { wave(P, sp, t); mood(P, "happy"); } }
    // Carried by the cursor: dangles and kicks, swinging with the drag.
    else if (st === "held") { P.tilt = I.swing || 0; P.arms = [2.75 + s(t * 9) * .15, 2.75 - s(t * 9) * .15]; P.step = true; mood(P, "worried"); P.mouth = "o"; P.earT = .05; P.stalks = [s(t * 7) * .4, -s(t * 7) * .4]; }
    // Thrown: tumbles through the air.
    else if (st === "fly") { P.spin = I.spin || 0; P.arms = [2.4, 2.4]; mood(P, "surprised"); P.mode = "effort"; P.mouth = "open"; P.earT = 1; P.pt = .3; }
    // Just landed: squash, then pop back.
    else if (st === "land") { const q = clamp01(stT / .35), b = Math.sin(q * Math.PI); P.sx = 1 + .28 * b; P.sy = 1 - .25 * b; P.mode = "closed"; P.mouth = "flat"; }

    if (st === "busy" && I.act) busyAct(P, I.act, I.actT || 0, t, sp);
    if (st === "think") {
      const a = I.act || "ponder", at = I.actT || 0;
      // Paw on chin, one brow up, a little scribble of thoughts overhead.
      if (a === "ponder") { P.chin = true; P.over = "scribble"; P.overQ = .55 + .1 * s(t * 1.3); }
      // Frozen with a loading spinner on its head, staring at nothing.
      else if (a === "loading") { mood(P, "blank"); P.tilt = .14 * sp.side; P.scan = [0, 0]; P.over = "spinner"; P.stalks = [-.15, .15]; P.earT = .5; }
      // The scribble grows into a tangle, it shakes its head, then it clicks.
      else if (a === "tangle") {
        const q = clamp01(at / 4.2);
        if (q < .62) { mood(P, "confused"); P.over = "tangle"; P.overQ = .3 + q; P.tilt = s(t * 2) * .08; }
        else if (q < .8) { mood(P, "confused"); P.mode = "dizzy"; P.over = "tangle"; P.overQ = .92; P.shx = s(t * 34) * 2.5; P.mouth = "zig"; }
        else { mood(P, "excited"); P.over = "idea"; P.overQ = (q - .8) / .2; P.off = -Math.sin(seg(q, .8, .9) * Math.PI) * 8; P.arms = sp.side < 0 ? [2.6, .4] : [.4, 2.6]; }
      }
      // Scratches its head with one paw, question marks popping up.
      else if (a === "scratch") { mood(P, "confused"); P.over = "question"; P.arms = sp.side < 0 ? [3.0 + s(t * 14) * .12, .35] : [.35, 3.0 + s(t * 14) * .12]; P.tilt = -.15 * sp.side; P.scan = [.3 * sp.side, -.5]; P.earT = .35 + Math.max(0, s(t * 14)) * .25; }
      // Blank stare into the distance, "..." hanging overhead.
      else if (a === "stare") { mood(P, "blank"); P.lids = [.3, .3]; P.tilt = 0; P.scan = [.2 * sp.side, -.2]; P.over = "dots"; P.sy = 1.02; }
      // Shakes its head hard to clear the tangle, then settles.
      else if (a === "shake") {
        const q = at / 2.5;
        if (q < .65) { mood(P, "confused"); P.mode = "effort"; P.shx = s(t * 32) * 3; P.over = "tangle"; P.overQ = .8 * (1 - q / .65); }
        else mood(P, "calm");
      }
      // Paces slowly back and forth, worried, eyes on the floor.
      else if (a === "mull") { mood(P, "worried"); P.over = "scribble"; P.overQ = .45; P.hx = s(at * .7) * 22; P.tilt = Math.cos(at * .7) * .05; P.step = true; P.off = -Math.abs(s(t * 5)) * 1.5; P.scan = [s(at * .7) * .4, .6]; P.arms = [.6, .6]; }
    }
    if (st === "wait") {
      const a = I.act || "tap", at = I.actT || 0;
      // Taps a foot, getting a bit impatient.
      if (a === "tap") { mood(P, "impatient"); P.tap = true; P.arms = [.3, .3]; P.tilt = s(t * 1.2) * .04; }
      // Waves you over, bigger and bouncier.
      else if (a === "beckon") { mood(P, "excited"); const up = 2.4 + s(t * 9) * .5; P.arms = sp.side < 0 ? [up, .35] : [.35, up]; P.off = -Math.abs(s(t * 4.5)) * 4; }
      // Sits down and looks up at you with big eyes.
      else if (a === "sit") { mood(P, "pleading"); P.sy = .9; P.sx = 1.06; P.arms = [.2, .2]; P.tilt = s(t * .9) * .05; }
      // Sulks with its back turned, now and then peeking over its shoulder at you.
      else if (a === "sulk") {
        mood(P, "impatient"); P.mouth = "pout"; P.sy = .92; P.sx = 1.05; P.arms = [.2, .2];
        const peek = (at % 2.6) > 1.8; P.yaw = peek ? Math.PI - .95 * sp.side : Math.PI; if (peek) P.scan = [-sp.side * .8, 0];
      }
      // Waited so long it nods off, then jolts awake.
      else if (a === "doze") {
        const q = (at % 5) / 5;
        if (q < .7) { const k = q / .7; mood(P, "tired"); P.lids = [.35 + .65 * k, .35 + .65 * k]; P.tilt = .14 * k * sp.side; P.off = 2 * k; P.over = k > .5 ? "zz" : null; P.mouth = k > .6 ? "small" : "flat"; }
        else if (q < .78) { mood(P, "surprised"); P.off = -8 * Math.sin(seg(q, .7, .78) * Math.PI); P.earT = 0; }
        else mood(P, "impatient");
      }
      if (k === "be" && a !== "beckon" && a !== "sulk") { P.akimbo = true; P.tilt = 0; }
    }
    // Idle, after the greeting: looks around, hops, sits, stretches, yawns.
    if (st === "idle" && I.act && !(stT > 1.6 && stT < 3.4)) {
      const a = I.act, at = I.actT || 0;
      // Just standing: shifts its weight slowly from foot to foot.
      if (a === "breathe") { P.tilt = Math.sin(t * .6) * .035; P.shx = Math.sin(t * .6) * 1.2; }
      else if (a === "lookaround") { P.yaw = Math.sin(at * .9) * .6; P.scan = [Math.sin(at * .9), -.1]; P.earT = .15; }
      else if (a === "hop") { const q = (at % .8) / .8; P.off = at < 2 ? -Math.sin(q * Math.PI) * 9 : 0; P.sy = q < .1 || q > .9 ? .9 : 1.04; P.sx = 1 / P.sy; mood(P, "happy"); }
      else if (a === "sitdown") { P.sy = .9; P.sx = 1.06; P.arms = [.2, .2]; P.mouth = "smile"; }
      else if (a === "stretch") { const k = Math.sin(clamp01(at / 1.6) * Math.PI); mood(P, "sigh"); P.mouth = "yawn"; P.arms = [.4 + 2.5 * k, .4 + 2.5 * k]; P.sy = 1 + .1 * k; P.sx = 1 - .07 * k; }
      else if (a === "yawn") { if (at < 1.3) { mood(P, "sigh"); P.mouth = "yawn"; P.sy = 1.05; } else { mood(P, "tired"); P.lids = [.35, .35]; P.bags = 0; } }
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
    const P = pose(I, st, t, stT); P.roll = 0; P.akimbo = false; P.hold = false; P.armDirect = false; P.wipe = false; P.blast = 0; P.chin = false; P.yaw = P.yawDirect ? P.yaw : undefined;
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
  function tailTarget(st, t, how) {
    const sw = Math.sin(t * (st === "busy" ? 9 : 1.4));
    if (st === "sleep" || st === "faint") return [[.45, .35], [.8, .6], [1.1, .6]];
    if (st === "walk" || st === "run") return [[.5, -.1], [.65 + sw * .3, -.7], [.4 + sw * .5, -1]];
    if (how === "wag" || how === "wagFast" || how === "wagSlow") { const w = Math.sin(t * (how === "wagFast" ? 16 : how === "wag" ? 10 : 5)); return [[.45, -.25], [.6 + w * .35, -.85], [.3 + w * .55, -1.15]]; }
    if (how === "droop") return [[.5, .1], [.85, .3], [1.05, .25 + Math.sin(t * 1.2) * .04]];
    if (how === "tuck") return [[.4, .3], [.55, .55], [.2, .62]];
    if (how === "stiff") return [[.25, -.3], [.3, -.9], [.28 + Math.sin(t * 30) * .02, -1.35]];
    if (how === "curl") return [[.45, -.25], [.9, -1.1], [.35, -1.05]];
    if (how === "flick") { const f = Math.pow(Math.max(0, Math.sin(t * 2.4)), 16); return [[.45, -.25], [.7, -.9], [.35 + f * .6, -1.1 + f * .2]]; }
    if (how === "still") return [[.4, -.25], [.5, -.9], [.3, -1.15]];
    if (st === "busy") return [[.5, -.1], [.65 + sw * .3, -.7], [.4 + sw * .5, -1]];
    return [[.35, -.25], [.4, -.9], [.15 + sw * .12, -1.15]];
  }
  function drawTail(L, sp, I, S, cy, pf, t, st) {
    const c = sp.c, ts = -sp.side, a = sp.sh.a * S, b = sp.sh.b * S;
    L.strokeStyle = c.b; L.fillStyle = c.b; L.lineCap = "round";
    if (sp.tail === "short") {
      const how = I.tailMood || "", fast = how === "wagFast" ? 20 : how === "wag" ? 13 : how === "wagSlow" ? 5 : st === "run" ? 16 : 0;
      const wig = fast ? Math.sin(t * fast) * S * (how === "wagFast" ? .1 : .07) : how === "flick" ? Math.pow(Math.max(0, Math.sin(t * 2.4)), 16) * S * .12 : 0;
      const low = how === "droop" || how === "tuck" ? S * .12 : how === "stiff" ? -S * .06 : 0;
      const x = ts * a * .98 + wig, y = cy + b * .55 + low, r = S * .13 * (1 + pf * .5) * (how === "stiff" ? 1.2 : 1);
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
    I.DB = mk();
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
  // fat (0..1): how full the context is. A rounder belly gets a soft sheen and a little navel.
  function drawSkin(L, sp, S, cy, fat) {
    const a = sp.sh.a, b = sp.sh.b, c = sp.c;
    if (fat > .2) {
      const k = (fat - .2) / .8;
      L.fillStyle = "rgba(255,255,255," + (.16 * k) + ")"; L.beginPath(); L.ellipse(0, cy + b * S * .45, a * S * (.45 + .2 * k), b * S * (.3 + .12 * k), 0, 0, 7); L.fill();
      if (fat > .45 && sp.skin !== "belly") { L.fillStyle = c.s; L.globalAlpha = .6; L.beginPath(); L.ellipse(0, cy + b * S * .52, S * .03, S * .045, 0, 0, 7); L.fill(); L.globalAlpha = 1; }
    }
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

  function drawTreasure(L, x, y, r, rot, kind) {
    L.save(); L.translate(x, y); L.rotate(rot);
    if (kind === 0) star(L, 0, 0, r, "#F2B134");
    else if (kind === 1) { L.fillStyle = "#4BA3D9"; L.beginPath(); L.moveTo(0, -r); L.lineTo(r * .8, -r * .2); L.lineTo(0, r); L.lineTo(-r * .8, -r * .2); L.closePath(); L.fill(); L.fillStyle = "rgba(255,255,255,.6)"; L.beginPath(); L.moveTo(-r * .3, -r * .45); L.lineTo(0, -r * .75); L.lineTo(r * .15, -r * .3); L.closePath(); L.fill(); }
    else { L.fillStyle = CREAM; rrect(L, -r * .9, -r * .2, r * 1.8, r * .4, r * .2); L.fill(); [-1, 1].forEach((sd) => [-1, 1].forEach((v) => { L.beginPath(); L.arc(sd * r * .9, v * r * .22, r * .26, 0, 7); L.fill(); })); }
    L.restore();
  }
  function drawBrick(L, x, y, w, h, rot, alpha) {
    L.save(); L.globalAlpha = alpha; L.translate(x, y); L.rotate(rot || 0);
    L.fillStyle = "#C8553D"; rrect(L, -w / 2, -h / 2, w, h, h * .2); L.fill();
    L.fillStyle = "#E07A5F"; rrect(L, -w / 2 + h * .12, -h / 2 + h * .1, w - h * .24, h * .28, h * .12); L.fill();
    L.restore();
  }
  // Bricks stacked in a little pyramid: 3, then 2, then 1.
  const PILE = [[-1, 0], [0, 0], [1, 0], [-.5, 1], [.5, 1], [0, 2]];
  function drawPile(L, x, n, w, h, alpha) { for (let i = 0; i < Math.min(n, 6); i++) drawBrick(L, x + PILE[i][0] * w * 1.04, -h / 2 - PILE[i][1] * h * 1.02, w, h, 0, alpha); }
  function drawNote(L, x, y, w, h, rot, crumple) {
    L.save(); L.translate(x, y); L.rotate(rot);
    if (crumple > .5) {
      const r = Math.max(w, h) * .32; L.fillStyle = PAPER; L.beginPath(); for (let i = 0; i < 9; i++) { const an = i / 9 * 6.283, rr = r * (i % 2 ? .82 : 1.05); L.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } L.closePath(); L.fill();
      L.strokeStyle = "#CFC6B4"; L.lineWidth = 1; L.beginPath(); L.moveTo(-r * .5, -r * .2); L.lineTo(r * .1, r * .1); L.lineTo(r * .4, -r * .3); L.stroke();
    } else {
      const sx = 1 - crumple * .6; L.scale(sx, 1 - crumple * .3);
      L.fillStyle = PAPER; L.fillRect(-w / 2, -h / 2, w, h);
      L.strokeStyle = "#C9C2B2"; L.lineWidth = Math.max(1, h * .07); L.lineCap = "round";
      for (let i = 0; i < 3; i++) { const yy = -h * .22 + i * h * .22; L.beginPath(); L.moveTo(-w * .32, yy); L.lineTo(w * (i === 2 ? .05 : .32), yy); L.stroke(); }
      L.fillStyle = "#E4572E"; L.beginPath(); L.arc(w * .3, h * .26, h * .1, 0, 7); L.fill();
    }
    L.restore();
  }
  // over: the arm arcs up and over something in front of the body (reaching onto a book) instead of hanging.
  function drawPaw(L, sp, S, from, to, over) {
    const cy = over ? Math.min(from[1], to[1]) - S * .14 : Math.max(from[1], to[1]) + S * .08;
    L.strokeStyle = sp.c.s; L.lineCap = "round"; L.lineWidth = sp.arms.w * S; L.beginPath(); L.moveTo(from[0], from[1]); L.quadraticCurveTo((from[0] + to[0]) / 2, cy, to[0], to[1]); L.stroke();
    L.fillStyle = sp.c.s; L.beginPath(); L.arc(to[0], to[1], sp.arms.w * S * .72, 0, 7); L.fill();
  }

  const SCENES = {
    // Brick hauling: a task note drops in, it reads it, sighs, then carries bricks across, trip after trip.
    haul: {
      geom(g) { const S = g.S, span = g.A + 1.6 * S; return { from: -g.ps * span, to: g.ps * span, walk: 1.05 * S, bw: S * .44, bh: S * .2 }; },
      plan(g) {
        const u = g.u, ps = g.ps, W = this.geom(g).walk;
        if (u < 3.4) return { ph: u < 1.2 ? "note" : u < 2.6 ? "read" : "sigh", hx: 0 };
        if (u < 3.9) return { ph: "go", hx: -ps * W * easeInOut((u - 3.4) / .5) };
        if (u < 10.5) {
          const q = (u - 3.9) / 2.2, i = Math.floor(q), v = q - i;
          if (v < .14) return { ph: "pick", hx: -ps * W, i, v: v / .14, carry: v / .14 >= .5 };
          if (v < .5) return { ph: "carry", hx: -ps * W + 2 * ps * W * easeInOut((v - .14) / .36), i, carry: true };
          if (v < .62) return { ph: "drop", hx: ps * W, i, v: (v - .5) / .12, carry: (v - .5) / .12 < .5 };
          return { ph: "back", hx: ps * W - 2 * ps * W * easeInOut((v - .62) / .38), i };
        }
        if (u < 11.1) return { ph: "back", hx: -ps * W * (1 - easeInOut((u - 10.5) / .6)), i: 2 };
        return { ph: "rest", hx: 0 };
      },
      // How many bricks have left the first pile, and landed on the second.
      counts(u) {
        if (u < 3.9) return [0, 0];
        if (u >= 10.5) return [6, 6];
        const q = (u - 3.9) / 2.2, i = Math.floor(q), v = q - i;
        return [i * 2 + (v >= .07 ? 2 : 0), i * 2 + (v >= .56 ? 2 : 0)];
      },
      pose(P, g) {
        const pl = this.plan(g); g.pl = pl; P.hx = pl.hx; P.heat = .2;
        if (pl.ph === "note") { mood(P, "calm"); P.scan = [0, -1]; P.mouth = "o"; P.step = false; P.off = 0; }
        else if (pl.ph === "read") { mood(P, g.n % 2 ? "worried" : "tired"); P.hold = true; P.scan = [Math.sin(g.t * 5) * .5, .5]; P.step = false; P.off = 0; }
        else if (pl.ph === "sigh") { mood(P, "sigh"); P.sy = .92; P.sx = 1.05; P.off = 0; P.step = false; P.arms = [.15, .15]; }
        else if (pl.ph === "pick" || pl.ph === "drop") { mood(P, "determined"); P.mode = "effort"; P.mouth = "clench"; P.sy = .9; P.sx = 1.06; P.off = 0; P.step = false; P.arms = pl.carry ? [2.7, 2.7] : [.9, .9]; P.heat = .4 + .12 * pl.i; }
        else if (pl.ph === "carry") { mood(P, "determined"); P.mouth = "clench"; P.arms = [2.75, 2.75]; P.step = true; P.off = -Math.abs(Math.sin(g.t * 9)) * 2; P.heat = .45 + .13 * pl.i; }
        else if (pl.ph === "go" || pl.ph === "back") { mood(P, "tired"); P.step = true; P.off = -Math.abs(Math.sin(g.t * 10)) * 2; P.arms = [.4, .4]; P.heat = .3 + .1 * (pl.i || 0); }
        else { mood(P, "happy"); P.off = 0; P.step = false; P.heat = .2; }
      },
      back(L, g) {
        const gm = this.geom(g), u = g.u, hx = g.hx || 0, c = this.counts(u), out = u > 11.3 ? seg(u, 11.3, 12) : 0;
        drawPile(L, gm.from - hx, 6 - c[0], gm.bw, gm.bh, 1);
        if (out > 0) drawPile(L, gm.from - hx, 6, gm.bw, gm.bh, out);
        drawPile(L, gm.to - hx, c[1], gm.bw, gm.bh, 1 - out);
      },
      front(L, g) {
        const S = g.S, u = g.u, sp = g.sp, pl = g.pl || this.plan(g), gm = this.geom(g);
        if (u < 3.4) {
          // The note drifts down, is held up to read, then crumpled and tossed over its shoulder.
          const hold = g.toGround(0, g.cy + g.B * .25);
          let x = hold[0], y = hold[1], rot = 0, crumple = 0;
          if (u < 1.2) { const q = easeOut(u / 1.2); y -= (1 - q) * S * 3; x += Math.sin(u * 7) * S * .3 * (1 - q); rot = Math.sin(u * 6) * .5 * (1 - q); }
          else if (u > 2.6) { const q = (u - 2.6) / .8; crumple = Math.min(1, q * 2.2); if (q > .5) { const w = (q - .5) / .5; x -= g.ps * w * S * 1.5; y -= Math.sin(w * Math.PI) * S * .9 - w * S * .7; rot = w * 6; } }
          if (u < 3.25) drawNote(L, x, y, S * .66, S * .5, rot, crumple);
          if (u >= 1.2 && u < 2.6 && sp.arms) [-1, 1].forEach((sd) => drawPaw(L, sp, S, g.toGround(sd * g.A * .86, g.cy + S * .2), [x + sd * S * .3, y + S * .05]));
        }
        // Two bricks balanced on its head, wobbling as it walks.
        if (pl.carry) {
          const top = g.toGround(0, g.cy - g.B), wob = Math.sin(g.t * 9) * .05;
          drawBrick(L, top[0], top[1] - gm.bh * .45, gm.bw, gm.bh, wob, 1);
          drawBrick(L, top[0] + S * .04, top[1] - gm.bh * 1.45, gm.bw, gm.bh, -wob * 1.5, 1);
        }
      },
      fx(g) {
        if (crossed(g, 2.7) && g.mouth) g.sigh(g.mouth[0], g.mouth[1]);
        const gm = this.geom(g), hx = g.hx || 0;
        for (let i = 0; i < 3; i++) {
          if (crossed(g, 3.9 + i * 2.2 + .15)) g.puff(gm.from - hx, -2, 3);
          if (crossed(g, 3.9 + i * 2.2 + 1.23)) g.puff(gm.to - hx, -2, 4);
        }
      },
    },
    // Flipping through a huge book: skims, slows down to read, finds something, skims again.
    book: {
      geom(g) { const S = g.S; return { W: Math.max(1.4 * S, g.A + .45 * S), y0: -.04 * S, depth: .44 * S, thick: .58 * S }; },
      fast(u) { return u < 3 || (u >= 6.9 && u < 8.5); },
      // Progress of the page currently turning (0..1), or -1 while just reading.
      flip(u) {
        if (u >= 6 && u < 6.9) return -1;
        const fast = this.fast(u), per = fast ? .42 : 1.5, base = u < 3 ? 0 : u < 6 ? 3 : u < 8.5 ? 6.9 : 8.5, f = ((u - base) / per) % 1, dur = fast ? .85 : .35;
        return f < dur ? f / dur : -1;
      },
      pose(P, g) {
        const u = g.u, found = u >= 6 && u < 6.9, fast = this.fast(u);
        P.sy = .93; P.sx = 1.05; P.off = 0; P.step = false; P.yaw = 0; P.hold = true; P.heat = fast ? .3 : .15;
        if (found) { mood(P, "excited"); P.over = "idea"; P.overQ = seg(u, 6, 6.6); P.off = -Math.sin(seg(u, 6, 6.35) * Math.PI) * 6; }
        else if (fast) { mood(P, "focus"); P.scan = [Math.sin(g.t * 9) * .7, .7]; }
        else { mood(P, "tired"); P.scan = [Math.sin(g.t * 2.2) * .6, .7]; if (u > 9 && u < 9.7) { P.mouth = "yawn"; P.mode = "closed"; } }
      },
      front(L, g) {
        const S = g.S, u = g.u, sp = g.sp, gm = this.geom(g), W = gm.W, y0 = gm.y0;
        const thR = gm.thick * (1 - .45 * u / 10), thL = gm.thick * (.55 + .45 * u / 10);
        const page = (sd, th) => { const yn = y0 - th, yf = yn - gm.depth; return [[sd * S * .03, yn], [sd * W, yn + S * .02], [sd * W * .93, yf], [sd * S * .03, yf - S * .04]]; };
        const poly = (pts) => { L.beginPath(); pts.forEach((p, i) => (i ? L.lineTo(p[0], p[1]) : L.moveTo(p[0], p[1]))); L.closePath(); };
        // Cover and spine.
        L.fillStyle = "#7A3E48"; rrect(L, -W - S * .07, y0 - Math.max(thL, thR) * .3, 2 * W + S * .14, Math.max(thL, thR) * .3 + S * .05, S * .05); L.fill();
        // The two page blocks: thick stacks of edges, then the open pages on top.
        [[-1, thL], [1, thR]].forEach(([sd, th]) => {
          L.fillStyle = "#EFE3C8"; L.fillRect(Math.min(sd * S * .03, sd * W), y0 - th, W - S * .03, th);
          L.strokeStyle = "#D8C9A8"; L.lineWidth = 1;
          for (let yy = y0 - th + 2.5; yy < y0 - 1; yy += 2.5) { L.beginPath(); L.moveTo(sd * S * .03, yy); L.lineTo(sd * W, yy); L.stroke(); }
          L.fillStyle = "#FBF5E6"; poly(page(sd, th)); L.fill();
          L.strokeStyle = "#CFC6B4"; L.lineWidth = Math.max(1, S * .03); L.lineCap = "round";
          const pg = page(sd, th);
          for (let i = 1; i <= 4; i++) { const f = i / 5, xa = pg[0][0] + (pg[3][0] - pg[0][0]) * f + sd * S * .12, ya = pg[0][1] + (pg[3][1] - pg[0][1]) * f, xb = pg[1][0] + (pg[2][0] - pg[1][0]) * f - sd * S * .12, yb = pg[1][1] + (pg[2][1] - pg[1][1]) * f; L.beginPath(); L.moveTo(xa, ya); L.lineTo(xb, yb); L.stroke(); }
        });
        // Ribbon bookmark.
        L.strokeStyle = "#E4572E"; L.lineWidth = Math.max(1.2, S * .04); L.beginPath(); L.moveTo(0, y0 - Math.max(thL, thR) - gm.depth); L.quadraticCurveTo(S * .05, y0 - Math.max(thL, thR) * .5, -S * .02, y0 + S * .08); L.stroke();
        // The page being turned lifts off the right block and lays down on the left.
        const f = this.flip(u);
        let flipEdge = null;
        if (f >= 0) {
          const th = (thL + thR) / 2, yn = y0 - th, yf = yn - gm.depth, a = easeInOut(f) * Math.PI, ex = W * Math.cos(a), lift = Math.sin(a) * W * .6;
          L.fillStyle = PAPER; poly([[0, yn], [ex, yn + S * .02 - lift], [ex * .93, yf - lift * .95], [0, yf - S * .04]]); L.fill();
          L.strokeStyle = "#D8C9A8"; L.lineWidth = 1; L.stroke();
          flipEdge = [ex, yn - lift];
        }
        // Paws rest on top of the pages (the arms reach over the far edge, never through the book);
        // one follows the page it is turning.
        if (sp.arms) {
          const onPage = (sd, th) => { const pg = page(sd, th); return [pg[0][0] + (pg[2][0] - pg[0][0]) * .5, pg[0][1] + (pg[2][1] - pg[0][1]) * .55]; };
          const right = flipEdge && f < .55 ? flipEdge : onPage(1, thR), left = onPage(-1, thL);
          // Short pets' shoulders sit behind the book: the arm only shows from where it clears the far edge.
          const farY = y0 - Math.max(thL, thR) - gm.depth - S * .06;
          const shoulder = (sd) => { const p0 = g.toGround(sd * g.A * .8, g.cy + S * .1); return [p0[0], Math.min(p0[1], farY)]; };
          drawPaw(L, sp, S, shoulder(-1), left, true);
          drawPaw(L, sp, S, shoulder(1), right, true);
        }
      },
    },
    // Stir-frying: tosses the wok, food flies up and lands back, flames flare on the big tosses.
    wok: {
      geom(g) { const S = g.S; return { sx: g.ps * (g.A + 1.25 * S), sw: .62 * S, sh: .5 * S, wy: -.8 * S, wr: .56 * S }; },
      toss(u, g) { const per = 1.5, k = Math.floor(u / per), r = Math.abs(Math.sin(k * 12.9898 + (g ? g.start : 0) * 78.233) * 43758.5453) % 1; return { k, v: (u - k * per) / per, big: k > 0 && r < .3 }; },
      pan(g, tz) {
        const gm = this.geom(g), v = tz.v, lift = v < .15 ? 0 : v < .3 ? Math.sin((v - .15) / .15 * Math.PI / 2) : v < .5 ? Math.cos((v - .3) / .2 * Math.PI / 2) : 0;
        const shake = v > .55 ? Math.sin(g.t * 22) * .03 * g.S : 0;
        const x = gm.sx + shake, y = gm.wy - lift * g.S * (tz.big ? .28 : .16);
        return { x, y, tilt: -g.ps * lift * .35, handle: [x - g.ps * (gm.wr + .6 * g.S), y - .14 * g.S] };
      },
      pose(P, g) {
        const tz = this.toss(g.u, g), pan = this.pan(g, tz);
        P.step = false; P.yaw = g.ps * .45; P.arms[1 - g.k] = .5; P.heat = tz.big ? .65 : .45;
        if (tz.big && tz.v > .22 && tz.v < .5) mood(P, "surprised");
        else if (tz.v > .22 && tz.v < .6) { mood(P, "excited"); P.scan = [g.ps * .3, -.9]; }
        else { mood(P, "focus"); P.scan = [g.ps * .7, .5]; }
        P.off = tz.v > .15 && tz.v < .4 ? -3 : 0;
        g.aimAt(pan.handle[0], pan.handle[1]);
      },
      back(L, g) {
        const S = g.S, gm = this.geom(g), tz = this.toss(g.u, g), flare = tz.big && tz.v > .2 && tz.v < .55 ? 1 - Math.abs(tz.v - .37) / .18 : 0;
        // Flames under the pan.
        for (let i = 0; i < 5; i++) {
          const fx = gm.sx + (i - 2) * gm.sw * .3, h = S * (.2 + .07 * Math.sin(g.t * 17 + i * 1.7)) * (1 + 2.2 * Math.max(0, flare)) * (i === 0 || i === 4 ? .7 : 1), w = S * .11 * (1 + .6 * Math.max(0, flare)), by = -gm.sh;
          [["#F28C28", 1], ["#F2B134", .55]].forEach(([col, k]) => { L.fillStyle = col; L.beginPath(); L.moveTo(fx - w * k, by); L.quadraticCurveTo(fx - w * k * .6, by - h * k * .6, fx, by - h * k); L.quadraticCurveTo(fx + w * k * .6, by - h * k * .6, fx + w * k, by); L.closePath(); L.fill(); });
        }
        // Stove.
        L.fillStyle = "#5B6270"; rrect(L, gm.sx - gm.sw, -gm.sh, gm.sw * 2, gm.sh, S * .06); L.fill();
        L.fillStyle = "#3E434D"; L.fillRect(gm.sx - gm.sw, -gm.sh, gm.sw * 2, S * .07);
        L.fillStyle = PAPER; [-1, 1].forEach((sd) => { L.beginPath(); L.arc(gm.sx + sd * gm.sw * .45, -gm.sh * .45, S * .05, 0, 7); L.fill(); });
      },
      front(L, g) {
        const S = g.S, gm = this.geom(g), tz = this.toss(g.u, g), pan = this.pan(g, tz), ps = g.ps, H = g.hand;
        // Handle from the rim to the paw.
        stick(L, pan.x - ps * gm.wr * .9, pan.y - S * .04, H[0], H[1], Math.max(1.6, S * .08), "#2E323B");
        // Food: sits in the pan, flies up on each toss (higher on the big ones), tumbling.
        const FOOD = ["#7DBE5A", "#F28C28", "#E4572E", "#F2B134", "#FFF5E0", "#7DBE5A", "#E4572E"];
        const air = tz.v > .25 && tz.v < .72 ? (tz.v - .25) / .47 : -1;
        L.save(); L.translate(pan.x, pan.y); L.rotate(pan.tilt);
        L.fillStyle = "#373C47"; L.beginPath(); L.arc(0, -S * .02, gm.wr, 0, Math.PI); L.closePath(); L.fill();
        L.strokeStyle = "#59606E"; L.lineWidth = Math.max(1.4, S * .06); L.lineCap = "round"; L.beginPath(); L.moveTo(-gm.wr, -S * .02); L.lineTo(gm.wr, -S * .02); L.stroke();
        L.restore();
        FOOD.forEach((col, i) => {
          const h = .7 + .3 * ((i * 37) % 10) / 10, ox = (i / (FOOD.length - 1) - .5) * gm.wr * 1.3;
          let x = pan.x + ox, y = pan.y - S * .07 + Math.sin(g.t * 14 + i) * S * .01, rot = i;
          if (air >= 0) { y -= Math.sin(air * Math.PI) * S * (tz.big ? 1.4 : .8) * h; x += ox * .4 * Math.sin(air * Math.PI) - ps * S * .1 * Math.sin(air * Math.PI); rot += air * 9 * (i % 2 ? 1 : -1); }
          L.save(); L.translate(x, y); L.rotate(rot); L.fillStyle = col; rrect(L, -S * .08, -S * .05, S * .16, S * .1, S * .035); L.fill(); L.restore();
        });
        g.panTop = [pan.x, pan.y - S * .15];
      },
      fx(g) {
        if (g.panTop && g.every("wokSteam", .32)) g.wisp(g.panTop[0] + (Math.random() - .5) * g.S * .5, g.panTop[1]);
        const tz = this.toss(g.u, g);
        if (tz.big && g.panTop && crossed(g, tz.k * 1.5 + .4)) g.sparkle(g.panTop[0], g.panTop[1] - g.S * .3, 5);
      },
    },
    // Chopping vegetables as fast as it can (editing code); the slices pile up, then it admires the work.
    chop: {
      geom(g) { const S = g.S; return { bx: g.ps * (g.A + 1.1 * S), bw: 1.4 * S, bh: .14 * S }; },
      cut(g) {
        const gm = this.geom(g), S = g.S, ps = g.ps, p = clamp01(g.u / 5.4), chopping = g.u < 5.4;
        const x = gm.bx - ps * gm.bw * .4 + ps * gm.bw * .66 * p, up = chopping ? Math.abs(Math.sin(g.t * 15)) : 1;
        return { x, y: -gm.bh - S * .2 - up * S * .24, p, chopping };
      },
      pose(P, g) {
        const c = this.cut(g);
        P.step = false; P.yaw = g.ps * .45; P.arms[1 - g.k] = .45;
        if (c.chopping) { mood(P, (g.u % 2.4) < 1.6 ? "focus" : "determined"); P.scan = [g.ps * .7, .7]; P.off = -Math.abs(Math.sin(g.t * 15)) * 1.2; P.heat = .5; }
        else { mood(P, "happy"); P.off = -Math.abs(Math.sin(g.t * 5)) * 3; P.heat = .2; }
        g.aimAt(c.x - g.ps * .3 * g.S, c.y - .32 * g.S);
      },
      back(L, g) {
        const S = g.S, gm = this.geom(g), c = this.cut(g), ps = g.ps, fade = 1 - seg(g.u, 6.4, 7);
        L.fillStyle = PROP.woodD; rrect(L, gm.bx - gm.bw / 2, -gm.bh, gm.bw, gm.bh, S * .04); L.fill();
        L.fillStyle = PROP.wood; rrect(L, gm.bx - gm.bw / 2, -gm.bh, gm.bw, gm.bh * .55, S * .04); L.fill();
        const col = ["#F28C28", "#7DBE5A", "#8A6FC2"][g.n % 3], far = gm.bx + ps * gm.bw * .42;
        // What's left of the vegetable, then the slices it has cut so far.
        if (Math.abs(far - c.x) > S * .05) { L.fillStyle = col; rrect(L, Math.min(c.x, far), -gm.bh - S * .2, Math.abs(far - c.x), S * .2, S * .09); L.fill(); }
        L.globalAlpha = fade; L.fillStyle = col;
        const n = Math.floor(c.p * 12);
        for (let i = 0; i < n; i++) { const sx = gm.bx - ps * gm.bw * .4 + ps * (i % 6) * S * .1 - ps * S * .05, sy = -gm.bh - S * .05 - Math.floor(i / 6) * S * .07; L.beginPath(); L.ellipse(sx, sy, S * .035, S * .08, ps * .5, 0, 7); L.fill(); }
        L.globalAlpha = 1;
      },
      front(L, g) {
        const S = g.S, c = this.cut(g), ps = g.ps, H = g.hand;
        stick(L, H[0], H[1], c.x - ps * .12 * S, c.y - .3 * S, Math.max(1.6, S * .08), "#3A3F4A");
        L.fillStyle = PROP.metal; L.beginPath(); L.moveTo(c.x - ps * .12 * S, c.y - .32 * S); L.lineTo(c.x + ps * .06 * S, c.y - .32 * S); L.lineTo(c.x + ps * .02 * S, c.y); L.lineTo(c.x - ps * .12 * S, c.y); L.closePath(); L.fill();
        g.knife = [c.x, c.y];
      },
      fx(g) { if (g.u < 5.4 && g.knife && g.every("chop", .21)) g.puff(g.knife[0], -g.S * .16, 1); if (crossed(g, 5.5)) g.sparkle(g.knife ? g.knife[0] : 0, -g.S * .5, 5); },
    },
    // Reading a scroll so long it runs down to the ground and across it; then it rolls it back up.
    scroll: {
      len(g) { const S = g.S, u = g.u; return u < 5.5 ? S * (.4 + 3 * easeOut(u / 5.5)) : u < 6.3 ? S * 3.4 : u < 7.4 ? S * (.4 + 3 * (1 - easeIn(seg(u, 6.3, 7.4)))) : S * .4; },
      pose(P, g) {
        const u = g.u;
        P.step = false; P.yaw = 0; P.hold = true; P.heat = .25; P.off = 0;
        if (u < 5.5) { mood(P, u < 2.5 ? "focus" : "tired"); P.scan = [Math.sin(g.t * 4) * .4, .8]; }
        else if (u < 6.3) { mood(P, "excited"); P.over = "idea"; P.overQ = seg(u, 5.5, 6); P.off = -Math.sin(seg(u, 5.5, 5.85) * Math.PI) * 6; }
        else if (u < 7.4) { mood(P, "confused"); P.mode = "dizzy"; }
        else mood(P, "sigh");
      },
      front(L, g) {
        const S = g.S, ps = g.ps, sp = g.sp, C = g.toGround(0, g.cy + g.B * .3), total = this.len(g), down = Math.max(0, -S * .05 - C[1]), w = S * .5;
        const path = () => { L.beginPath(); L.moveTo(C[0], C[1]); if (total <= down) L.lineTo(C[0], C[1] + total); else { L.lineTo(C[0], C[1] + down); L.lineTo(C[0] + ps * (total - down), C[1] + down); } };
        L.save(); L.lineCap = "butt"; L.lineJoin = "round";
        L.strokeStyle = "#E2DCCD"; L.lineWidth = w + 2; path(); L.stroke();
        L.strokeStyle = PAPER; L.lineWidth = w; path(); L.stroke();
        // Lines of text sliding along as it scrolls.
        L.strokeStyle = "#D5CCBA"; L.lineWidth = w * .55; L.setLineDash([S * .05, S * .09]); L.lineDashOffset = -g.u * S * .5; path(); L.stroke(); L.setLineDash([]);
        L.restore();
        L.fillStyle = PROP.wood; rrect(L, C[0] - w * .65, C[1] - S * .1, w * 1.3, S * .17, S * .08); L.fill();
        if (sp.arms) [-1, 1].forEach((sd) => drawPaw(L, sp, S, g.toGround(sd * g.A * .86, g.cy + S * .2), [C[0] + sd * w * .6, C[1] - S * .02]));
      },
    },
    // Hammering nails into a plank, bang by bang; every other round it hits its own paw.
    hammer: {
      geom(g) { const S = g.S; return { px: g.ps * (g.A + 1.05 * S), pw: 1.5 * S, ph: .16 * S }; },
      // Which nail, which hit, swing phase; and the "ouch" pause on odd rounds.
      state(g) {
        const u = g.u, ouch = g.n % 2 === 1, starts = [0, 1.8, ouch ? 4.4 : 3.6];
        if (ouch && u >= 3.6 && u < 4.4) return { ouch: true, nail: 2, hits: 0 };
        for (let i = 2; i >= 0; i--) if (u >= starts[i]) { const k = (u - starts[i]) / .45; if (k >= 4) return { nail: i, hits: 4, v: 1, done: i === 2 }; return { nail: i, hits: Math.floor(k), v: k - Math.floor(k) }; }
        return { nail: 0, hits: 0, v: 0 };
      },
      nailX(g, i) { const gm = this.geom(g); return gm.px + g.ps * (i - 1) * .42 * g.S; },
      nailH(g, i, st) { const S = g.S; if (i < st.nail || (i === st.nail && st.hits >= 4)) return S * .02; if (i > st.nail) return S * .3; return S * (.3 - .07 * st.hits); },
      head(g) {
        const S = g.S, st = this.state(g), i = Math.min(2, st.nail), x = this.nailX(g, i), top = -this.geom(g).ph - this.nailH(g, i, st);
        const raise = st.ouch || st.done ? .8 : st.v < .6 ? Math.sin(st.v / .6 * Math.PI / 2) : st.v < .72 ? 1 - (st.v - .6) / .12 : 0;
        return { x: x - g.ps * raise * .25 * S, y: top - S * .07 - raise * .55 * S, st };
      },
      pose(P, g) {
        const h = this.head(g), st = h.st;
        P.step = false; P.yaw = g.ps * .4; P.arms[1 - g.k] = .5;
        if (st.ouch) { mood(P, "sad"); P.mouth = "open"; P.shx = Math.sin(g.t * 30) * 1.5; P.arms[1 - g.k] = 2.4 + Math.sin(g.t * 20) * .3; P.heat = .5; }
        else if (st.done && g.u > 6.4) { mood(P, "happy"); P.off = -Math.abs(Math.sin(g.t * 5)) * 3; P.heat = .25; }
        else { mood(P, "determined"); if (st.v > .6 && st.v < .8) { P.mode = "effort"; P.mouth = "clench"; P.sy = .95; P.sx = 1.04; } P.scan = [g.ps * .7, .6]; P.heat = .4 + .1 * st.nail; }
        g.aimAt(h.x - g.ps * .45 * g.S, h.y + .1 * g.S);
      },
      back(L, g) {
        const S = g.S, gm = this.geom(g), st = this.state(g), fade = 1 - seg(g.u, 8.3, 9);
        L.globalAlpha = fade;
        L.fillStyle = PROP.wood; rrect(L, gm.px - gm.pw / 2, -gm.ph, gm.pw, gm.ph, S * .03); L.fill();
        L.strokeStyle = PROP.woodD; L.lineWidth = 1; L.beginPath(); L.moveTo(gm.px - gm.pw * .45, -gm.ph * .5); L.lineTo(gm.px + gm.pw * .45, -gm.ph * .5); L.stroke();
        for (let i = 0; i < 3; i++) { const x = this.nailX(g, i), h = this.nailH(g, i, st); stick(L, x, -gm.ph, x, -gm.ph - h, Math.max(1.2, S * .045), PROP.metalD); L.fillStyle = PROP.metalD; L.fillRect(x - S * .06, -gm.ph - h - S * .03, S * .12, S * .03); }
        L.globalAlpha = 1;
      },
      front(L, g) {
        const S = g.S, h = this.head(g), H = g.hand, ps = g.ps;
        if (h.st.ouch) return;
        stick(L, H[0], H[1], h.x, h.y, Math.max(1.6, S * .08), PROP.woodD);
        L.save(); L.translate(h.x, h.y); L.rotate(Math.atan2(h.y - H[1], h.x - H[0]) + Math.PI / 2);
        L.fillStyle = "#4A505C"; rrect(L, -S * .17, -S * .08, S * .34, S * .16, S * .04); L.fill(); L.restore();
        g.hit = [h.x, h.y];
      },
      fx(g) {
        const st = this.state(g);
        if (!st.ouch && !st.done && st.v >= .62 && g.prevV !== undefined && g.prevV < .62 && g.hit) { g.puff(g.hit[0], -this.geom(g).ph, 2); g.sparkle(g.hit[0], g.hit[1] + g.S * .05, 3); }
        g.prevV = st.v;
        if (g.n % 2 === 1 && crossed(g, 3.62)) g.sparkle(g.hand ? g.hand[0] : 0, g.headY, 5);
      },
    },
    // Coffee break: lifts the mug, a long blissful sip, "ahh", back to work.
    coffee: {
      pose(P, g) {
        const u = g.u;
        P.step = false; P.yaw = 0; P.hold = true; P.heat = .1; P.off = 0;
        if (u < .8) mood(P, "calm");
        else if (u < 2.2) { mood(P, "happy"); P.mouth = "small"; }
        else if (u < 2.9) { mood(P, "excited"); P.mouth = "open"; }
        else mood(P, "determined");
      },
      front(L, g) {
        const S = g.S, u = g.u, sp = g.sp, low = g.toGround(0, g.cy + g.B * .35), lip = [g.mouth[0] + g.ps * S * .12, g.mouth[1] + S * .05];
        const k = u < .8 ? easeInOut(u / .8) : u < 2.2 ? 1 : u < 2.9 ? .7 : 1 - easeInOut(seg(u, 2.9, 3.6)) * .7;
        const x = low[0] + (lip[0] - low[0]) * k, y = low[1] + (lip[1] - low[1]) * k, tilt = u > .8 && u < 2.2 ? -g.ps * .5 : 0;
        L.save(); L.translate(x, y); L.rotate(tilt);
        L.strokeStyle = PAPER; L.lineWidth = Math.max(1.5, S * .06); L.beginPath(); L.arc(g.ps * S * .2, 0, S * .09, -1.3, 1.3); L.stroke();
        L.fillStyle = PAPER; rrect(L, -S * .17, -S * .18, S * .34, S * .36, S * .06); L.fill();
        L.fillStyle = FUN[g.n % FUN.length]; L.fillRect(-S * .17, -S * .02, S * .34, S * .08);
        L.restore();
        if (sp.arms) [-1, 1].forEach((sd) => drawPaw(L, sp, S, g.toGround(sd * g.A * .86, g.cy + S * .2), [x + sd * S * .17, y + S * .05]));
        g.mug = [x, y - S * .2];
      },
      fx(g) {
        if (g.mug && g.u < 2.2 && g.every("mug", .4)) g.wisp(g.mug[0], g.mug[1]);
        if (crossed(g, 2.25) && g.mouth) g.sigh(g.mouth[0], g.mouth[1]);
      },
    },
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
        // Each dig adds a little more heat; finding the treasure is a relief.
        P.yaw = g.ps * .35; P.step = false; P.arms[1 - g.k] = .5; P.heat = digging ? .3 + .12 * Math.floor(u / 1.1) : .15;
        if (digging) { mood(P, "determined"); P.sy = push ? .94 : 1.02; P.sx = push ? 1.04 : .98; P.off = push ? 0 : -3 * Math.sin((v - .45) / .55 * Math.PI); if (push) P.mode = "effort"; P.mouth = push ? "clench" : "pant"; P.tilt = g.ps * (push ? .06 : -.04); }
        else { mood(P, g.n % 3 === 2 ? "happy" : "excited"); P.off = -Math.abs(Math.sin(g.t * 6)) * 5; P.scan = [g.ps * .5, -.6]; }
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
        const S = g.S, H = g.hand, gm = this.geom(g);
        // The shovel is one rigid piece: the blade lines up with the handle running from the tip to the
        // paw, so it only tilts when the handle does (the arm can't always reach where geom aimed it).
        const hdx = H[0] - gm.tx, hdy = H[1] - gm.tipY, hm = Math.hypot(hdx, hdy) || 1, d = [hdx / hm, hdy / hm];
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
  };

  function drop(X, x, y, r, ang, col) { X.save(); X.translate(x, y); X.rotate(ang); X.fillStyle = col; X.beginPath(); X.moveTo(0, -2.4 * r); X.bezierCurveTo(r * 1.1, -r * .8, r, r, 0, r); X.bezierCurveTo(-r, r, -r * 1.1, -r * .8, 0, -2.4 * r); X.fill(); X.restore(); }
  // P carries the mood (lids, pupil size, sparkle); k picks the left/right lid; lidCol is the body color.
  function drawEye(L, x, y, r, style, mode, lx, ly, t, sd, P, k, lidCol) {
    L.lineCap = "round"; L.lineJoin = "round"; const lw = Math.max(1, r * .36);
    if (mode === "closed") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); L.arc(x, y - r * .2, r * .62, .15 * Math.PI, .85 * Math.PI); L.stroke(); return; }
    if (mode === "happy") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); L.arc(x, y + r * .35, r * .62, 1.15 * Math.PI, 1.85 * Math.PI); L.stroke(); return; }
    if (mode === "blink") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); L.moveTo(x - r * .65, y); L.lineTo(x + r * .65, y); L.stroke(); return; }
    if (mode === "effort") { L.strokeStyle = INK; L.lineWidth = lw; L.beginPath(); if (!sd) { L.moveTo(x - r * .7, y - r * .2); L.lineTo(x - r * .25, y + r * .2); L.lineTo(x + r * .25, y - r * .2); L.lineTo(x + r * .7, y + r * .2); } else { const d = -sd; L.moveTo(x - d * r * .55, y - r * .5); L.lineTo(x + d * r * .45, y); L.lineTo(x - d * r * .55, y + r * .5); } L.stroke(); return; }
    if (mode === "dizzy") { L.strokeStyle = INK; L.lineWidth = Math.max(1, r * .26); L.beginPath(); for (let i = 0; i <= 26; i++) { const an = i / 26 * Math.PI * 4 + t * 3, rr = r * .95 * i / 26, px = x + Math.cos(an) * rr, py = y + Math.sin(an) * rr; if (i) L.lineTo(px, py); else L.moveTo(px, py); } L.stroke(); return; }
    if (mode === "shock") { L.fillStyle = PAPER; L.beginPath(); L.arc(x, y, r * 1.05, 0, 7); L.fill(); L.fillStyle = INK; L.beginPath(); L.arc(x, y, r * .28, 0, 7); L.fill(); return; }
    const lid = P ? (k < 0 ? Math.max(P.lids[0], P.lids[1]) : P.lids[k] || 0) : 0, pupil = P ? P.pupil : 1, sparkle = P && P.sparkle;
    if (style === "dot") {
      const dx = x + lx * r * .3, dy = y + ly * r * .3, rx = r * .62 * Math.sqrt(pupil), ry = r * .7 * Math.sqrt(pupil);
      L.fillStyle = INK; L.beginPath(); L.ellipse(dx, dy, rx, ry, 0, 0, 7); L.fill();
      L.fillStyle = "#fff"; L.beginPath(); L.arc(dx - rx * .32, dy - ry * .35, rx * .3, 0, 7); L.fill();
      if (sparkle) { L.beginPath(); L.arc(dx + rx * .3, dy + ry * .3, rx * .15, 0, 7); L.fill(); }
      if (lid > 0) { L.fillStyle = lidCol; L.fillRect(dx - rx * 1.3, dy - ry * 1.3, rx * 2.6, ry * .3 + ry * 2 * lid); }
      return;
    }
    L.fillStyle = PAPER; L.beginPath(); L.arc(x, y, r, 0, 7); L.fill();
    const pr = Math.min(r * .72, r * .42 * pupil), px = x + lx * (r - pr) * .65, py = y + ly * (r - pr) * .65;
    L.fillStyle = INK; L.beginPath(); L.arc(px, py, pr, 0, 7); L.fill();
    // Catchlights make the eyes read as alive; a second one for sparkly eyes.
    L.fillStyle = "#fff"; L.beginPath(); L.arc(px - pr * .36, py - pr * .38, pr * .36, 0, 7); L.fill();
    if (sparkle) { L.beginPath(); L.arc(px + pr * .38, py + pr * .32, pr * .18, 0, 7); L.fill(); }
    if (lid > 0) {
      const ly0 = y - r + 2 * r * lid;
      L.save(); L.beginPath(); L.arc(x, y, r * 1.04, 0, 7); L.clip();
      L.fillStyle = lidCol; L.fillRect(x - r * 1.2, y - r * 1.2, r * 2.4, ly0 - (y - r * 1.2)); L.restore();
      const hw = Math.sqrt(Math.max(0, r * r - (ly0 - y) * (ly0 - y)));
      L.strokeStyle = INK; L.lineWidth = lw * .8; L.beginPath(); L.moveTo(x - hw, ly0); L.lineTo(x + hw, ly0); L.stroke();
    }
  }
  // Head features sit on the left/right of the head, so turning swings them in toward the middle
  // (x * cos(yaw)) while topAt() keeps their base on the outline. Flat ears thin out side-on.
  function drawTop(L, sp, I, S, cy, t, mode, lx, ly, st, yaw, P) {
    const a = sp.sh.a * S, c = sp.c, cyw = Math.cos(yaw || 0), flat = Math.sign(cyw || 1) * (.45 + .55 * Math.abs(cyw));
    if (sp.top === "horns") {
      [-1, 1].forEach((sd) => { const x = sd * a * .48 * cyw, y = topAt(sp, S, cy, x) + S * .06; L.save(); L.translate(x, y); L.rotate(sd * .3 * cyw); L.fillStyle = CREAM; L.beginPath(); L.moveTo(-S * .11, 0); L.quadraticCurveTo(-S * .09 + sd * S * .03, -S * .28, sd * S * .09, -S * .4); L.quadraticCurveTo(S * .03, -S * .2, S * .11, 0); L.closePath(); L.fill();
        if (I.hot > .05) { L.save(); L.clip(); L.globalAlpha = I.hot; L.fillStyle = "#E4572E"; L.fillRect(-S * .2, -S * .45, S * .4, S * .22); L.restore(); }
        L.restore(); });
    } else if (sp.top === "ears") {
      [-1, 1].forEach((sd, k) => { const ang = I.ear ? I.ear[k] : I.earA; const x = sd * a * .5 * cyw, y = topAt(sp, S, cy, x) + S * .1; L.save(); L.translate(x, y); L.rotate(sd * ang * cyw); L.scale(flat, 1); L.fillStyle = c.b; L.beginPath(); L.moveTo(-S * .22, S * .05); L.quadraticCurveTo(-S * .08, -S * .3, 0, -S * .42); L.quadraticCurveTo(S * .08, -S * .3, S * .22, S * .05); L.closePath(); L.fill(); L.fillStyle = c.s; L.globalAlpha = .5; L.beginPath(); L.moveTo(-S * .1, -S * .02); L.quadraticCurveTo(-S * .04, -S * .2, 0, -S * .27); L.quadraticCurveTo(S * .04, -S * .2, S * .1, -S * .02); L.closePath(); L.fill(); L.globalAlpha = 1; L.restore(); });
    } else if (sp.top === "tuft") {
      drawTuft(L, sp, I, S, cy, t, cyw, (P && P.tuft) || "up");
    } else if (sp.top === "sprout") {
      const y = topAt(sp, S, cy, 0) + S * .04; L.save(); L.translate(0, y); L.scale(Math.sign(cyw || 1) * Math.max(.3, Math.abs(cyw)), 1); L.rotate(I.sprA === undefined ? (I.earA - .25) * .9 : I.sprA);
      L.strokeStyle = c.b; L.lineWidth = S * .07; L.lineCap = "round"; L.beginPath(); L.moveTo(0, 0); L.quadraticCurveTo(S * .02, -S * .25, S * .14, -S * .36); L.stroke();
      L.fillStyle = sp.acc; L.beginPath(); L.arc(S * .16, -S * .38, S * .08 * (P && P.mood === "surprised" ? 1.3 : 1), 0, 7); L.fill(); L.restore();
    }
    if (sp.eyes === "stalks") {
      [-1, 1].forEach((sd, k) => {
        const x = sd * a * .34 * cyw, y = topAt(sp, S, cy, x) + S * .05, ang = sd * .22 + I.stalk[k], Ls = S * .5 * (I.stalkLen || 1), tx = x + Math.sin(ang) * Ls * cyw, ty = y - Math.cos(ang) * Ls, wob = Math.sin(t * 3 + k) * S * .03 * cyw;
        L.strokeStyle = c.b; L.lineWidth = S * .1; L.lineCap = "round"; L.beginPath(); L.moveTo(x, y + S * .05); L.quadraticCurveTo(x + Math.sin(ang) * Ls * .5 + wob, y - Math.cos(ang) * Ls * .5, tx, ty); L.stroke();
        L.fillStyle = c.b; L.beginPath(); L.arc(tx, ty, S * .2, 0, 7); L.fill();
        // Seen from behind, the eyeballs show their backs.
        if (cyw > -.15) drawEye(L, tx + Math.sin(yaw || 0) * S * .06, ty, S * .15, "white", mode, lx, ly, t, sd, P, k, c.b);
      });
    }
  }
  // Three hair strands; the middle one is the cowlick. Shapes: up, wag (happy sway), spring (bouncy,
  // excited), tall (shock), droop (flopped over), zig (frizzy, cross), curl (a "?" hook, confused),
  // bend (one side, skeptical). The follow-through sway (I.flop) bends them as the body moves.
  function drawTuft(L, sp, I, S, cy, t, cyw, shape) {
    const flop = I.flop || 0, puff = I.puff || 0;
    let h = 1, lean = 0, droop = 0, sw = Math.sin(t * 3) * S * .02;
    if (shape === "wag") sw = Math.sin(t * 7) * S * .07;
    else if (shape === "spring") { h = 1.25 + .15 * Math.sin(t * 14); sw = Math.sin(t * 9) * S * .03; }
    else if (shape === "tall") { h = 1.45; sw = Math.sin(t * 40) * S * .008; }
    else if (shape === "droop") { h = .85; lean = .34 * sp.side; droop = .09; sw = Math.sin(t * 1.5) * S * .01; }
    else if (shape === "bend") { lean = .16 * sp.side; h = .9; }
    lean += flop * .45;
    L.strokeStyle = sp.c.b; L.lineWidth = S * .07; L.lineCap = "round"; L.lineJoin = "round"; L.beginPath();
    [-1, 0, 1].forEach((k) => {
      const x = k * S * .07 * cyw, y = topAt(sp, S, cy, x) + S * .04;
      const tx = x + ((k * S * .1 + S * .04) + lean * S + sw) * cyw, ty = y - S * .26 * h * (1 + puff * .6) + droop * S * (1 + Math.abs(k) * .3);
      const cx = x + ((k * S * .04) + lean * S * .5 + sw * .6) * cyw, cyy = y - S * .17 * h;
      L.moveTo(x, y);
      if (shape === "zig") { for (let i = 1; i <= 4; i++) { const f = i / 4; L.lineTo(x + (tx - x) * f + (i % 2 ? 1 : -1) * S * .05, y + (ty - y) * f); } }
      else L.quadraticCurveTo(cx, cyy, tx, ty);
      // Confused: the cowlick curls into a little hook.
      if (shape === "curl" && k === 0) { L.moveTo(tx, ty); L.arc(tx + S * .06 * cyw, ty, S * .06, Math.PI, Math.PI * 2.3); }
    });
    L.stroke();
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
  // Mouths use the body's own darker tones (like the brows): lines in the brow shade, open mouths a
  // deeper shade of the same color, never black.
  function drawMouth(L, sp, S, my, m, t) {
    const line = sp.browCol || (sp.browCol = mixHex(sp.c.s, INK, .3)), inside = sp.mouthCol || (sp.mouthCol = mixHex(sp.c.s, INK, .55));
    const openish = ["teeth", "grin", "wide", "pant", "yawn", "chomp", "open", "clench", "pout", "o", "small"].includes(m);
    L.strokeStyle = line; L.fillStyle = openish ? inside : line; L.lineWidth = S * .055; L.lineCap = "round"; L.lineJoin = "round";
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
    else if (m === "frown") { L.beginPath(); L.arc(0, my + S * .1, S * .1, 1.2 * Math.PI, 1.8 * Math.PI); L.stroke(); }
    else if (m === "smirk") { L.beginPath(); L.moveTo(-S * .09, my + S * .01); L.quadraticCurveTo(S * .02, my + S * .035, S * .1, my - S * .04); L.stroke(); }
    else if (m === "tongue") { L.beginPath(); L.arc(0, my - S * .07, S * .11, .2 * Math.PI, .8 * Math.PI); L.stroke(); L.fillStyle = "#F28C9B"; L.beginPath(); L.ellipse(S * .065, my + S * .045, S * .04, S * .05, -.4, 0, 7); L.fill(); }
    else { L.beginPath(); for (let i = 0; i <= 8; i++) { const x = -S * .12 + i / 8 * S * .24, y = my + Math.sin(i / 8 * Math.PI * 2) * S * .025; if (i) L.lineTo(x, y); else L.moveTo(x, y); } L.stroke(); }
  }
  function mixHex(a, b, k) {
    const p = (h, i) => parseInt(h.slice(i, i + 2), 16), c = [1, 3, 5].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k));
    return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  function drawFace(L, sp, S, cy, P, mode, lx, ly, t) {
    const a = sp.sh.a * S, fg = faceGeom(sp, S, cy), ey = fg.ey, my = fg.my;
    let dx = 0, r = 0;
    if (sp.eyes === "white2" || sp.eyes === "dots2") {
      const dots = sp.eyes === "dots2"; r = S * (dots ? .14 : (sp.key === "fe" ? .17 : .14)); dx = Math.min(a * .36, S * .36);
      [-1, 1].forEach((sd, k) => drawEye(L, sd * dx, ey, r, dots ? "dot" : "white", mode, lx, ly, t, sd, P, k, sp.c.b));
    } else if (sp.eyes === "one") { r = S * .26; drawEye(L, 0, ey, r, "white", mode, lx, ly, t, 0, P, -1, sp.c.b); }
    const open = mode !== "closed" && mode !== "happy" && mode !== "blink";
    // Tired eyes get soft bags underneath.
    if (P.bags && open && r) { L.strokeStyle = sp.c.s; L.lineWidth = Math.max(1, S * .035); L.lineCap = "round"; (sp.eyes === "one" ? [0] : [-dx, dx]).forEach((x) => { L.beginPath(); L.arc(x, ey + r * .55, r * .75, .3 * Math.PI, .7 * Math.PI); L.stroke(); }); }
    // Brows carry most of the feeling: two little bean-shaped dots in the body's darker tone. They rise,
    // drop and tilt (inner end down when cross, up when worried) instead of being drawn as lines.
    if (P.brows && r && (P.browA === undefined || P.browA > .02)) {
      L.globalAlpha = P.browA === undefined ? 1 : P.browA;
      L.fillStyle = sp.browCol || (sp.browCol = mixHex(sp.c.s, INK, .3));
      const one = sp.eyes === "one", bx = one ? r * .52 : dx, rx = one ? r * .28 : r * .46, ry = one ? r * .17 : r * .29;
      [-1, 1].forEach((sd, k) => {
        const tilt = P.brows[k][0], lift = P.brows[k][1];
        const x = sd * bx - sd * tilt * r * .1, y = ey - r * (one ? 1.32 : 1.5) - lift * r * .9 + tilt * r * .22;
        L.beginPath(); L.ellipse(x, y, rx, ry, -sd * tilt * .75, 0, 7); L.fill();
      });
      L.globalAlpha = 1;
    }
    // A tear sliding down from the outer corner.
    if (P.tear && r) { const q = (t * .55) % 1, tx = sp.eyes === "one" ? r * .7 : dx + r * .55; L.globalAlpha = 1 - q * q; drop(L, tx, ey + r * .7 + q * S * .32, S * .05, 0, SWEAT); L.globalAlpha = 1; }
    // The little cross mark on the side of the head.
    if (P.vein) {
      const vx = -sp.side * a * .58, vy = ey - S * .38, vr = S * .07; L.strokeStyle = "#E4572E"; L.lineWidth = Math.max(1.2, S * .045); L.lineCap = "round";
      [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([qx, qy]) => { L.beginPath(); L.arc(vx + qx * vr * 1.25, vy + qy * vr * 1.25, vr, Math.atan2(-qy, -qx) - .9, Math.atan2(-qy, -qx) + .9); L.stroke(); });
    }
    drawMouth(L, sp, S, my, P.mouth || sp.mouth, t);
    const bx = sp.eyes === "one" ? S * .38 : sp.eyes === "stalks" ? a * .55 : dx + S * .17;
    if (P.flush > 0) { L.fillStyle = "rgba(255,90,90," + (.55 * P.flush) + ")"; [-1, 1].forEach((sd) => { L.beginPath(); L.ellipse(sd * bx, ey + S * .16, S * .09, S * .05, 0, 0, 7); L.fill(); }); }
    else if (sp.blush && mode !== "shock" && mode !== "dizzy") { L.fillStyle = "rgba(255,140,150,.5)"; [-1, 1].forEach((sd) => { L.beginPath(); L.ellipse(sd * bx, ey + S * .16, S * .07, S * .04, 0, 0, 7); L.fill(); }); }
    if (P.bigSweat) { const q = (t * .7) % 1; L.globalAlpha = 1 - q * q; drop(L, a * .62, ey - S * .35 + q * S * .35, S * .065, 0, SWEAT); L.globalAlpha = 1; }
    // Thinking pose: a paw comes up under the chin.
    if (P.chin && sp.arms) {
      const sd = sp.side, sx = sd * a * .86, sy = cy + S * .2, cx = sd * S * .12, cyy = my + S * .14;
      L.strokeStyle = sp.c.s; L.lineCap = "round"; L.lineWidth = sp.arms.w * S; L.beginPath(); L.moveTo(sx, sy); L.quadraticCurveTo(sd * a * .7, cyy + S * .2, cx, cyy); L.stroke();
      L.fillStyle = sp.c.s; L.beginPath(); L.arc(cx, cyy, sp.arms.w * S * .75, 0, 7); L.fill();
    }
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

  // ---------- thought clutter over the head ----------
  // A scribble that tangles up as it thinks, a loading spinner, popping question marks, the moment it clicks.
  const TANGLE = (function () { const r = rng(7), pts = []; let a = 0; for (let i = 0; i < 46; i++) { a += 1.9 + r() * 1.6; const rr = .35 + .65 * r(); pts.push([Math.cos(a) * rr, Math.sin(a) * rr * .8]); } return pts; })();
  // Dark line on a white halo, so it reads on light and dark desktops alike.
  function halo(X, path, w) { X.strokeStyle = "rgba(255,255,255,.92)"; X.lineWidth = w + 2.6; path(); X.stroke(); X.strokeStyle = INK; X.lineWidth = w; path(); X.stroke(); }
  function mark(X, ch, x, y, size, col) { X.font = `800 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`; X.textAlign = "center"; X.textBaseline = "middle"; X.lineWidth = 3; X.strokeStyle = "rgba(255,255,255,.92)"; X.strokeText(ch, x, y); X.fillStyle = col || INK; X.fillText(ch, x, y); X.textAlign = "start"; X.textBaseline = "alphabetic"; }
  function drawOver(X, kind, x, y, S, t, q, A) {
    X.globalAlpha = A;
    X.lineCap = "round"; X.lineJoin = "round";
    if (kind === "spinner") {
      const R = S * .3, n = 8, head = Math.floor(t * 10) % n;
      for (let i = 0; i < n; i++) {
        const an = i / n * 6.283 - 1.57, age = (head - i + n) % n;
        X.globalAlpha = A * (1 - age / n * .85);
        halo(X, () => { X.beginPath(); X.moveTo(x + Math.cos(an) * R * .5, y + Math.sin(an) * R * .5); X.lineTo(x + Math.cos(an) * R, y + Math.sin(an) * R); }, 2.6);
      }
      X.globalAlpha = A;
    } else if (kind === "scribble" || kind === "tangle") {
      const big = kind === "tangle", R = S * (big ? .2 + .4 * Math.min(1, q) : .18 + .12 * q), n = Math.max(8, Math.round(TANGLE.length * (big ? Math.min(1, q) : .45))), cy = y - (big ? R * .4 : 0);
      halo(X, () => { X.beginPath(); for (let i = 0; i < n; i++) { const p = TANGLE[i], j = Math.sin(t * 3 + i) * .06, px = x + (p[0] + j) * R, py = cy + (p[1] - j) * R; if (i) X.lineTo(px, py); else X.moveTo(px, py); } }, 1.5);
      if (big && q > .45) for (let i = 0; i < 2; i++) { const an = t * 1.5 + i * 3.14; mark(X, "?", x + Math.cos(an) * R * 1.25, cy + Math.sin(an) * R * .9, 11 + i * 3); }
    } else if (kind === "question") {
      for (let i = 0; i < 3; i++) { const ph = (t * .7 + i / 3) % 1; X.globalAlpha = A * Math.sin(ph * Math.PI); mark(X, "?", x + (i - 1) * S * .32, y - ph * S * .45, 11 + i * 2); }
      X.globalAlpha = A;
    } else if (kind === "dots") {
      const n = Math.floor(t * 2.2) % 4, w = S * .46, h = S * .28;
      X.fillStyle = "rgba(255,255,255,.95)"; X.strokeStyle = "#CFC8B8"; X.lineWidth = 1;
      [[x - w * .45, y + h * .75, 2.2], [x - w * .62, y + h * 1.15, 1.4]].forEach((b) => { X.beginPath(); X.arc(b[0], b[1], b[2], 0, 7); X.fill(); X.stroke(); });
      X.beginPath(); X.ellipse(x, y, w / 2 + 3, h / 2 + 3, 0, 0, 7); X.fill(); X.stroke();
      X.fillStyle = INK; for (let i = 0; i < n; i++) { X.beginPath(); X.arc(x - w * .28 + i * w * .28, y, 1.8, 0, 7); X.fill(); }
    } else if (kind === "zz") {
      for (let i = 0; i < 2; i++) { const z = (t * .5 + i / 2) % 1; X.globalAlpha = A * Math.sin(z * Math.PI); mark(X, "z", x + z * S * .4, y - z * S * .4, Math.round(10 + z * 6)); }
      X.globalAlpha = A;
    } else if (kind === "hourglass") {
      // Sand runs down for a few seconds, then the glass turns over and starts again.
      const CYC = 5, ph = (t % CYC) / CYC, run = Math.min(1, ph / .88), flip = clamp01((ph - .88) / .12);
      const h = S * .34, w = S * .22;
      X.save(); X.translate(x, y - h * .3); X.rotate(easeInOut(flip) * Math.PI);
      // A pale glass so it reads on any desktop.
      const glass = () => { X.beginPath(); X.moveTo(-w, -h); X.lineTo(w, -h); X.lineTo(w * .16, 0); X.lineTo(w, h); X.lineTo(-w, h); X.lineTo(-w * .16, 0); X.closePath(); };
      X.fillStyle = "rgba(255,255,255,.85)"; glass(); X.fill();
      // Top bulb empties, bottom fills, a thin stream between them.
      X.fillStyle = "#F2B134";
      const top = 1 - run, bot = run;
      if (top > .02) { X.beginPath(); X.moveTo(-w * top * .9, -h * top * .9); X.lineTo(w * top * .9, -h * top * .9); X.lineTo(0, 0); X.closePath(); X.fill(); }
      if (bot > .02) { const k = bot; X.beginPath(); X.moveTo(-w * .9, h * .95); X.lineTo(w * .9, h * .95); X.lineTo(w * .9 * (1 - k), h * (1 - k * .95)); X.lineTo(-w * .9 * (1 - k), h * (1 - k * .95)); X.closePath(); X.fill(); }
      if (flip === 0 && run < 1) X.fillRect(-.7, 0, 1.4, h * (1 - bot * .95));
      // The glass and its two caps.
      halo(X, glass, 1.6);
      halo(X, () => { X.beginPath(); X.moveTo(-w * 1.3, -h); X.lineTo(w * 1.3, -h); X.moveTo(-w * 1.3, h); X.lineTo(w * 1.3, h); }, 2.6);
      X.restore();
    } else if (kind === "idea") {
      const k = easeBack(clamp01(q * 2.5)), R = S * .32 * k;
      X.strokeStyle = "#F2B134"; X.lineWidth = 2.2;
      for (let i = 0; i < 7; i++) { const an = -Math.PI + i / 6 * Math.PI; X.beginPath(); X.moveTo(x + Math.cos(an) * R * .75, y + Math.sin(an) * R * .75); X.lineTo(x + Math.cos(an) * R * 1.15, y + Math.sin(an) * R * 1.15); X.stroke(); }
      if (k > .1) mark(X, "!", x, y - R * .1, Math.round(16 * k), "#E4572E");
    }
    X.globalAlpha = 1;
  }

  // A small alarm clock standing on the ground, ticking.
  function drawClock(X, x, y, S, t) {
    const r = S * .3, tick = Math.floor(t) % 2 ? .05 : -.05;
    X.save(); X.translate(x, y); X.rotate(tick);
    X.lineCap = "round"; X.lineJoin = "round";
    // Bells and feet.
    X.fillStyle = "#E4572E";
    [-1, 1].forEach((d) => { X.beginPath(); X.arc(d * r * .68, -r * .92, r * .34, Math.PI, 0); X.closePath(); X.fill(); });
    [-1, 1].forEach((d) => halo(X, () => { X.beginPath(); X.arc(d * r * .68, -r * .92, r * .34, Math.PI, 0); X.closePath(); }, 1.4));
    halo(X, () => { X.beginPath(); X.moveTo(-r * .55, r * .78); X.lineTo(-r * .82, r * 1.12); X.moveTo(r * .55, r * .78); X.lineTo(r * .82, r * 1.12); }, 1.6);
    // Face and hands.
    X.fillStyle = PAPER; X.beginPath(); X.arc(0, 0, r, 0, 7); X.fill();
    halo(X, () => { X.beginPath(); X.arc(0, 0, r, 0, 7); }, 1.6);
    const m = t * .5, hr = t * .04;
    X.strokeStyle = INK; X.lineWidth = 1.5;
    X.beginPath(); X.moveTo(0, 0); X.lineTo(Math.sin(m) * r * .72, -Math.cos(m) * r * .72); X.moveTo(0, 0); X.lineTo(Math.sin(hr) * r * .45, -Math.cos(hr) * r * .45); X.stroke();
    X.restore();
  }

  // ---------- name tags ----------
  // Every pet wears what kind of project it works on, so they can be told apart at a glance. Each
  // species wears it its own way: a sign held up on a stick, a bib, a headband, a sash, an ID badge on
  // a lanyard, a sticky note or a pinned nameplate.
  // They turn with the pet like everything else on it: a point at angle th round the body (0 = front
  // centre) shows at x = R*sin(th + yaw) and is in front of the body while cos(th + yaw) > 0. Painted
  // parts (the band, the lanyard) go into the front and back decals; the card, the knot and the sign
  // stick out, so they are drawn as objects in front of or behind the body.
  const TAG_TEXT = { fe: "Frontend", be: "Backend", da: "Data", ops: "Infra", mo: "Client", doc: "Docs", misc: "Other" };
  const TAG_KIND = { fe: "sign", be: "bib", da: "band", ops: "sash", mo: "badge", doc: "note", misc: "plate" };
  // Kinds painted on the body that also go round the back (the rest only show from the front).
  const TAG_BACK = new Set(["band", "badge", "bib", "sash"]);
  const LANYARD = "#3A5A8C", SIGN_ARM = 2.45, CARDBOARD = "#D9BE8F", BIB_TRIM = "#E4572E", GOLD = "#C9A227";
  const SASH = "#F2C14E", SASH_D = "#C99A2E", NOTE = "#FFE27A", NOTE_D = "#E9C451";
  // The knot sits behind the head, a little toward the side the pet doesn't work on.
  const knotAngle = (sp) => Math.PI + sp.side * 1.15;
  function tagSize(S) { return Math.max(8, Math.round(S * .56) / 2); }
  function tagFont(L, S) {
    const fs = tagSize(S);
    L.font = `700 ${fs}px -apple-system, "Segoe UI", "Helvetica Neue", sans-serif`;
    L.textAlign = "center"; L.textBaseline = "middle";
    return fs;
  }
  // Half the body's width at height y (body coordinates).
  function halfWidthAt(sp, S, cy, y) {
    const a = sp.sh.a * S, b = sp.sh.b * S, v = Math.min(.98, Math.abs(y - cy) / b);
    return a * Math.pow(1 - Math.pow(v, sp.sh.n), 1 / sp.sh.n);
  }

  // Badge: a lanyard round the neck (the body's sides just under the mouth) and a card on the belly.
  function badgeGeom(sp, S, cy) {
    const fg = faceGeom(sp, S, cy), ny = fg.my + S * .16;
    return { ny, nx: halfWidthAt(sp, S, cy, ny) * .92, clipY: ny + S * .1 };
  }
  // back: the strap running behind the neck instead of the two cords down to the card.
  // wrap: drawn into a decal, which is wrapped round the body as a cylinder as wide as its widest
  // point, so paint runs out to the decal's edge (the body outline crops it later). Drawn flat, it is
  // cropped to the outline here.
  function drawLanyard(L, sp, S, cy, back, wrap) {
    const { ny, nx, clipY } = badgeGeom(sp, S, cy), E = wrap ? sp.sh.a * S * 1.6 : nx * 1.1;
    L.save(); if (!wrap) { bodyPath(L, sp, S, cy); L.clip(); }
    L.strokeStyle = LANYARD; L.lineWidth = Math.max(1, S * .05); L.lineCap = "round";
    L.beginPath();
    if (back) { L.moveTo(-E, ny); L.quadraticCurveTo(0, ny + S * .1, E, ny); }
    else for (const sd of [-1, 1]) { L.moveTo(sd * E, ny); L.lineTo(sd * nx, ny); L.quadraticCurveTo(sd * nx * .45, clipY - S * .04, sd * S * .05, clipY); }
    L.stroke(); L.restore();
  }
  // The card hangs flat in front of the belly; turning slides it over (shift) and narrows it (squash).
  function drawCard(L, sp, S, cy, text, swing, shift, squash) {
    const { clipY } = badgeGeom(sp, S, cy), fs = tagFont(L, S);
    const w = Math.max(S * .75, L.measureText(text).width + S * .26), h = fs + S * .24, y0 = S * .06, r = S * .07;
    L.save(); L.translate(shift, clipY); L.rotate(swing); L.scale(squash, 1);
    L.fillStyle = PAPER; rrect(L, -w / 2, y0, w, h, r); L.fill();
    L.save(); rrect(L, -w / 2, y0, w, h, r); L.clip(); L.fillStyle = LANYARD; L.fillRect(-w / 2, y0, w, S * .1); L.restore();
    L.strokeStyle = "rgba(30,36,51,.3)"; L.lineWidth = Math.max(.8, S * .025); rrect(L, -w / 2, y0, w, h, r); L.stroke();
    L.fillStyle = "#8C99A4"; L.fillRect(-S * .06, -S * .01, S * .12, S * .11);
    if (squash > .3) { L.fillStyle = INK; L.fillText(text, 0, y0 + S * .1 + (h - S * .1) / 2 + .5); }
    L.restore();
  }

  // Headband: a cloth band round the forehead above the brows, knotted at the back.
  function bandGeom(sp, S, cy) {
    const b = sp.sh.b * S, fg = faceGeom(sp, S, cy), h = tagSize(S) + S * .1;
    return { h, bow: S * .06, yc: Math.max(fg.ey - S * .38 - h / 2, cy - b * .86 + h / 2) };
  }
  // The half of the band facing out of this decal (or the flat front view); text only on the front.
  // wrap: as for the lanyard. The head is narrower than the body, so a band cropped to the head's
  // outline would stop short of the sides once wrapped.
  function drawBand(L, sp, S, cy, text, wrap) {
    const E = sp.sh.a * S * (wrap ? 1.6 : 1.1), { h, bow, yc } = bandGeom(sp, S, cy);
    const band = () => {
      L.beginPath();
      L.moveTo(-E, yc - h / 2); L.quadraticCurveTo(0, yc - h / 2 + bow * 2, E, yc - h / 2);
      L.lineTo(E, yc + h / 2); L.quadraticCurveTo(0, yc + h / 2 + bow * 2, -E, yc + h / 2); L.closePath();
    };
    L.save(); if (!wrap) { bodyPath(L, sp, S, cy); L.clip(); }
    L.fillStyle = PAPER; band(); L.fill();
    L.strokeStyle = "rgba(30,36,51,.22)"; L.lineWidth = Math.max(.8, S * .03); band(); L.stroke();
    if (text) { tagFont(L, S); L.fillStyle = INK; L.fillText(text, 0, yc + bow + .5); }
    L.restore();
  }
  // The knot at angle th round the head, its two tails hanging out and down.
  function drawKnot(L, sp, S, cy, th) {
    const { h, yc } = bandGeom(sp, S, cy), sn = Math.sin(th), out = sn >= 0 ? 1 : -1;
    const kx = sn * halfWidthAt(sp, S, cy, yc), reach = S * .42 * Math.max(.2, Math.abs(sn));
    L.fillStyle = PAPER; L.strokeStyle = "rgba(30,36,51,.22)"; L.lineWidth = Math.max(.8, S * .03); L.lineJoin = "round";
    for (const [k, dy, spread] of [[1, -.1, -.08], [.85, .26, .08]]) {
      const tx = kx + out * reach * k + spread * S * (1 - Math.abs(sn)), ty = yc + S * dy + S * .18 * (1 - Math.abs(sn));
      L.beginPath(); L.moveTo(kx, yc - h * .3); L.lineTo(tx, ty - S * .07); L.lineTo(tx - out * S * .03, ty + S * .08); L.lineTo(kx, yc + h * .3); L.closePath(); L.fill(); L.stroke();
    }
    L.beginPath(); L.arc(kx, yc, S * .07, 0, 7); L.fill(); L.stroke();
  }

  // Bib: tied round the neck just under the mouth, hanging over the belly.
  function drawBib(L, sp, S, cy, text, wrap, back) {
    const fg = faceGeom(sp, S, cy), b = sp.sh.b * S, ny = fg.my + S * .2, E = sp.sh.a * S * (wrap ? 1.6 : 1.1);
    L.save(); if (!wrap) { bodyPath(L, sp, S, cy); L.clip(); }
    L.strokeStyle = BIB_TRIM; L.lineWidth = Math.max(1.2, S * .06); L.lineCap = "round";
    L.beginPath(); L.moveTo(-E, ny); if (back) L.quadraticCurveTo(0, ny + S * .08, E, ny); else L.lineTo(E, ny); L.stroke();
    if (!back) {
      const fs = tagFont(L, S), bot = Math.min(cy + b * .97, ny + S * .72);
      const w = Math.min(halfWidthAt(sp, S, cy, ny + S * .2) * 1.7, Math.max(S * 1.05, L.measureText(text).width + S * .4)), r = Math.min(w / 2, (bot - ny) * .8);
      const bib = () => { L.beginPath(); L.moveTo(-w / 2, ny); L.lineTo(w / 2, ny); L.arcTo(w / 2, bot, 0, bot, r); L.arcTo(-w / 2, bot, -w / 2, ny, r); L.closePath(); };
      L.fillStyle = PAPER; bib(); L.fill();
      L.lineWidth = Math.max(1, S * .05); bib(); L.stroke();
      L.save(); bib(); L.clip(); L.setLineDash([S * .06, S * .05]); L.lineWidth = Math.max(.7, S * .025); L.translate(0, ny); L.scale(.82, .8); L.translate(0, -ny); bib(); L.stroke(); L.restore();
      L.fillStyle = INK; L.fillText(text, 0, (ny + bot) / 2 + S * .03);
    }
    L.restore();
  }
  // Sash: a ring round the lower body, tipped up toward the side the pet works on. It is drawn as a
  // curve sampled by angle round the body, so the front and back halves meet at the sides.
  function drawSash(L, sp, S, cy, text, wrap, back) {
    const R = sp.sh.a * S, b = sp.sh.b * S, h = tagSize(S) + S * .14, yMid = cy + b * .55, A = S * .32 * sp.side;
    const ph = wrap ? HALF_PI + WRAP_EXT : HALF_PI, N = 24, top = [], bot = [];
    for (let i = 0; i <= N; i++) {
      const p = -ph + 2 * ph * i / N, x = R * (wrap ? wrapX(p) : Math.sin(p)), y = yMid - A * Math.sin(back ? Math.PI + p : p);
      top.push([x, y - h / 2]); bot.push([x, y + h / 2]);
    }
    L.save(); if (!wrap) { bodyPath(L, sp, S, cy); L.clip(); }
    L.beginPath(); top.forEach((q, i) => (i ? L.lineTo(q[0], q[1]) : L.moveTo(q[0], q[1]))); for (let i = N; i >= 0; i--) L.lineTo(bot[i][0], bot[i][1]); L.closePath();
    L.fillStyle = SASH; L.fill();
    L.strokeStyle = SASH_D; L.lineWidth = Math.max(.8, S * .035);
    for (const edge of [top, bot]) { L.beginPath(); edge.forEach((q, i) => (i ? L.lineTo(q[0], q[1]) : L.moveTo(q[0], q[1]))); L.stroke(); }
    if (!back && text) { tagFont(L, S); L.save(); L.translate(0, yMid); L.rotate(Math.atan2(-A, R)); L.fillStyle = INK; L.fillText(text, 0, .5); L.restore(); }
    L.restore();
  }
  // Nameplate: a small white plate in a gold frame, pinned on the chest a little off centre.
  function drawPlate(L, sp, S, cy, text, wrap) {
    const fg = faceGeom(sp, S, cy), fs = tagFont(L, S), w = L.measureText(text).width + S * .34, h = fs + S * .18;
    const x = -sp.side * sp.sh.a * S * .2, y = fg.my + S * .3 + h / 2;
    L.save(); if (!wrap) { bodyPath(L, sp, S, cy); L.clip(); }
    L.fillStyle = PAPER; rrect(L, x - w / 2, y - h / 2, w, h, S * .06); L.fill();
    L.strokeStyle = GOLD; L.lineWidth = Math.max(1, S * .055); rrect(L, x - w / 2, y - h / 2, w, h, S * .06); L.stroke();
    L.fillStyle = INK; L.fillText(text, x, y + .5);
    L.restore();
  }
  // Sticky note: a yellow square slapped on the lower body at a slant, one corner folded up.
  function drawSticky(L, sp, S, cy, text, wrap) {
    const b = sp.sh.b * S, fs = tagFont(L, S), w = Math.max(S * .75, L.measureText(text).width + S * .26), h = Math.max(S * .62, fs + S * .3), f = S * .16;
    L.save(); if (!wrap) { bodyPath(L, sp, S, cy); L.clip(); }
    L.translate(-sp.side * sp.sh.a * S * .22, cy + b * .62); L.rotate(-.12 * sp.side);
    L.beginPath(); L.moveTo(-w / 2, -h / 2); L.lineTo(w / 2, -h / 2); L.lineTo(w / 2, h / 2 - f); L.lineTo(w / 2 - f, h / 2); L.lineTo(-w / 2, h / 2); L.closePath();
    L.fillStyle = NOTE; L.fill(); L.strokeStyle = NOTE_D; L.lineWidth = Math.max(.8, S * .03); L.stroke();
    L.beginPath(); L.moveTo(w / 2, h / 2 - f); L.lineTo(w / 2 - f, h / 2 - f); L.lineTo(w / 2 - f, h / 2); L.closePath(); L.fillStyle = NOTE_D; L.fill();
    L.fillStyle = INK; L.fillText(text, -f * .15, -f * .2);
    L.restore();
  }
  // What a tag paints on the body: the front (with the text) or the back. wrap: into a decal.
  function paintTag(L, kind, sp, S, cy, text, wrap, back) {
    if (kind === "band") drawBand(L, sp, S, cy, back ? null : text, wrap);
    else if (kind === "badge") drawLanyard(L, sp, S, cy, back, wrap);
    else if (kind === "bib") drawBib(L, sp, S, cy, text, wrap, back);
    else if (kind === "sash") drawSash(L, sp, S, cy, text, wrap, back);
    else if (kind === "plate" && !back) drawPlate(L, sp, S, cy, text, wrap);
    else if (kind === "note" && !back) drawSticky(L, sp, S, cy, text, wrap);
  }

  // A sign on a stick, (x, y) being the bottom of the stick: the paw holding it, or the ground it is
  // stuck in. face is the cosine of the angle between the board and the viewer: below 0 we see its back,
  // near 0 it is edge-on.
  function drawSign(L, x, y, S, text, lean, alpha, len, paw, face) {
    if (alpha <= .01) return;
    L.save(); L.globalAlpha *= alpha; L.translate(x, y); L.rotate(lean);
    const fs = tagFont(L, S), w = Math.max(S * .9, L.measureText(text).width + S * .36), h = fs + S * .32;
    const sw = Math.max(1.6, S * .08), back = face < 0;
    stick(L, 0, paw ? S * .1 : 0, 0, -len, sw, PROP.woodD);
    L.save(); L.scale(Math.max(.06, Math.abs(face)), 1);
    L.fillStyle = back ? CARDBOARD : PAPER; rrect(L, -w / 2, -len - h, w, h, S * .07); L.fill();
    L.strokeStyle = PROP.woodD; L.lineWidth = Math.max(1, S * .05); rrect(L, -w / 2, -len - h, w, h, S * .07); L.stroke();
    if (!back && face > .3) { L.fillStyle = INK; L.fillText(text, 0, -len - h / 2 + .5); }
    L.restore();
    // From behind, the stick runs up the back of the board it is nailed to.
    if (back) stick(L, 0, -len, 0, -len - h * .82, sw, PROP.woodD);
    if (paw) { L.fillStyle = paw; L.beginPath(); L.arc(0, 0, S * .1, 0, 7); L.fill(); }
    L.restore();
  }

  // Hula hoop round the waist: the back half is drawn behind the body, the front half in front.
  function drawHoop(L, sp, S, cy, w, half, fat) {
    const rx = sp.sh.a * S * (1.2 + .12 * fat), y = cy + sp.sh.b * S * .3, ry = S * .2;
    L.save(); L.translate(Math.cos(w) * rx * .16, y); L.rotate(Math.sin(w) * .12);
    const arc = () => { L.beginPath(); L.ellipse(0, 0, rx, ry, 0, half === "back" ? Math.PI : 0, half === "back" ? 2 * Math.PI : Math.PI); };
    L.lineWidth = S * .1; L.lineCap = "butt";
    L.strokeStyle = "#E4572E"; arc(); L.stroke();
    L.setLineDash([S * .16, S * .16]); L.lineDashOffset = -w * S * .4; L.strokeStyle = "#F2B134"; arc(); L.stroke(); L.setLineDash([]);
    L.restore();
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
        else if (p.type === "wisp") { const w = 2.4, q = p.a; X.strokeStyle = "rgba(160,170,186,.75)"; X.lineWidth = 1.5; X.lineCap = "round"; X.beginPath(); X.moveTo(p.x, p.y); X.bezierCurveTo(p.x + w * Math.sin(q), p.y - 3, p.x - w * Math.sin(q), p.y - 6, p.x + w * Math.sin(q + 1), p.y - 9); X.stroke(); }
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
    if (I.sid !== env.sid) { I.sid = env.sid; I.sparked = false; I.prevPh = 0; I.prevSt = null; }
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
      // A new kind of tool cuts a mismatched scene short, so the pet switches jobs promptly.
      const kind = toolKind(env.tool);
      if (st === "busy" && kind !== I.toolKind) { I.toolKind = kind; if (kind && SCENE_TIME[I.act] && !ACTS.busy[kind].includes(I.act)) I.actUntil = Math.min(I.actUntil || 0, T + .5); }
      if (env.act) {
        let want = env.act;
        if (SCENES[want] && NEEDS_ARMS.has(want) && !sp.arms) want = "haul";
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
    // A fixed facing angle or mood (the gallery uses these to show them one by one).
    if (env.yaw !== undefined) { P.yaw = env.yaw; P.yawDirect = true; }
    if (env.mood) mood(P, env.mood);
    // Asleep: a cushion pops in under it and it settles onto it.
    if (P.zz) { if (!I.zzSince) I.zzSince = T; } else I.zzSince = 0;
    const cozy = P.zz ? easeBack(clamp01((T - I.zzSince) / .4)) : 0;
    if (P.zz) P.off -= S * .12 * Math.min(1, cozy);
    const e = Math.min(1, dt * 7);
    I.puff += (P.pt - I.puff) * e; I.earA += (P.earT - I.earA) * e; I.fall += (P.fall - I.fall) * Math.min(1, dt * 5); I.fringe += (P.fringe - I.fringe) * Math.min(1, dt * 4);
    I.roll += (P.roll - I.roll) * Math.min(1, dt * 10);
    let pf = I.puff; const a = sp.sh.a, b = sp.sh.b, legH = (sp.legs && !hop) ? .18 : .02, cy = -(b * S) - legH * S, fg = faceGeom(sp, S, cy);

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
    }
    // Name tag. A sign holder keeps the sign up in its free hand; asleep, fainted, or with both hands
    // full, it sticks the sign in the ground beside it instead.
    const tag = hop || env.noTag ? null : TAG_KIND[sp.key];
    const signUp = tag === "sign" && !!sp.arms && !P.zz && !P.hold && !P.akimbo && !hole && Math.max(P.fall || 0, I.fall) < .3;
    if (signUp) P.arms[sp.side > 0 ? 0 : 1] = SIGN_ARM;
    // When the activity or state changes, ease from the last pose for a moment instead of snapping.
    const poseKey = st + "|" + (I.act || "");
    if (I.poseKey !== poseKey) {
      if (I.lastPose) { I.blendFrom = I.lastPose; I.blendAt = T; I.blendDur = QUICK.has(st) ? .12 : .45; }
      I.poseKey = poseKey;
    }
    if (I.blendFrom) {
      const q = (T - I.blendAt) / I.blendDur;
      if (q >= 1) I.blendFrom = null; else blendPose(P, I.blendFrom, easeInOut(q));
    }
    I.lastPose = snapPose(P);
    if (g) { g.headY = cy - b * S + P.off; g.hx = P.hx || 0; }
    // Belly: grows slowly as the session's context fills up, slims down during compaction, and stays
    // slim afterwards until fresh numbers arrive.
    let fatWant = 0;
    if (!hop && typeof env.ctx === "number") {
      fatWant = clamp01((env.ctx - .1) / .75);
      if (st === "compact" && I.prevSt !== "compact") { I.compactAt = T; I.ctxAtCompact = env.ctx; }
      if (st === "compact") fatWant *= 1 - .75 * clamp01((T - I.compactAt) / 7);
      else if (I.compactAt) { if (Math.abs(env.ctx - I.ctxAtCompact) < .005 && T - I.compactAt < 900) fatWant *= .25; else I.compactAt = 0; }
    }
    I.prevSt = st;
    pf = Math.max(pf, expressFeatures(I, P, st, t, T, dt));
    I.fat = (I.fat || 0) + (fatWant - (I.fat || 0)) * Math.min(1, dt * (st === "compact" ? 1.2 : .5));
    const fat = I.fat;
    P.sx *= 1 + .26 * fat; P.sy *= 1 + .05 * fat;
    // Heat: how worked-up the pet is. It builds while working and cools off slowly; easy scenes stay
    // cool, hard ones warm up, and a long stretch of work makes everything run hotter. Blush, panting,
    // sweat and heat wisps all follow it, so a busy pet isn't sweating and steaming all the time.
    const working = st === "busy" || st === "think" || st === "compact";
    I.workT = working ? (I.workT || 0) + dt : Math.max(0, (I.workT || 0) - dt * 2);
    const fatigue = clamp01((I.workT - 20) / 200), heat0 = I.heat || 0;
    const heatWant = st === "busy" || st === "compact" ? Math.min(1, (P.heat || 0) * (.6 + .55 * fatigue)) : 0;
    I.heat = heat0 + (heatWant - heat0) * Math.min(1, dt * (heatWant > heat0 ? 1.2 : .5));
    if (st === "busy" || st === "compact") {
      P.flush = Math.max(P.flush, I.heat);
      P.quiver = I.heat;
      if (!P.mouth && I.heat > .55) P.mouth = "pant";
    }
    let mode = P.mode;
    if (mode !== I.lastMode) { if (I.lastMode) I.swapUntil = T + .09; I.lastMode = mode; }
    if (T < (I.swapUntil || 0) && mode !== "closed" && mode !== "dizzy") mode = "blink";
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
    if (sp.tail === "long") { const tt = tailTarget(st, t, I.tailMood); if (!I.tp) I.tp = tt.map((p) => p.slice()); const e2 = Math.min(1, dt * 5); I.tp.forEach((p, i) => { p[0] += (tt[i][0] - p[0]) * e2; p[1] += (tt[i][1] - p[1]) * e2; }); }
    let lx = 0, ly = st === "wait" ? -.6 : 0;
    if (P.scan) { lx = P.scan[0]; ly = P.scan[1]; }
    else if (env.cursor && (mode === "open" || mode === "blink")) { const vx = env.cursor.x - wx, vy = env.cursor.y - (I.gy + P.off + cy), m = Math.hypot(vx, vy) || 1; lx = vx / m; ly = vy / m; }
    if (sp.eyes === "stalks") { const tg = st === "wait" ? [lx * .45, lx * .45] : P.stalks, es = Math.min(1, dt * 8); I.stalk[0] += (tg[0] - I.stalk[0]) * es; I.stalk[1] += (tg[1] - I.stalk[1]) * es; }
    if (env.cursor && !P.scan && ["calm", "happy", "pleading", "excited"].includes(P.mood)) P.tilt += Math.max(-1, Math.min(1, lx)) * .06;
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
      g.mouth = g.toGround(0, fg.my);
      g.hand = sp.arms ? g.toGround(...handAt(sp, I, S, cy, g.k)) : [g.ps * a * S, cy];

    }

    // Props fade in as a scene starts and out just before it ends; if the state changes mid-scene
    // they linger a moment and fade instead of vanishing.
    let propScene = scene, propG = g, propA = 0;
    if (scene) propA = Math.min(seg(I.actT || 0, 0, .35), I.actUntil && !env.act ? 1 - seg(T, I.actUntil - .35, I.actUntil) : 1);
    else if (I.g && !hop) {
      if (!I.g.endAt) I.g.endAt = T;
      propA = 1 - (T - I.g.endAt) / .35; propScene = SCENES[I.g.act]; propG = I.g;
      if (propA <= 0) { I.g = null; propScene = null; }
    }
    const propLayer = (fn) => {
      if (propA >= .999) { L.save(); L.translate(GX, LGY); fn(L); L.restore(); return; }
      if (propA <= 0) return;
      if (!I.Q || I.Q.canvas.width !== L.canvas.width || I.Q.canvas.height !== L.canvas.height) { const c2 = document.createElement("canvas"); c2.width = L.canvas.width; c2.height = L.canvas.height; I.Q = c2.getContext("2d"); }
      const Q = I.Q; Q.setTransform(1, 0, 0, 1, 0, 0); Q.clearRect(0, 0, Q.canvas.width, Q.canvas.height); Q.setTransform(pr, 0, 0, pr, GX * pr, LGY * pr); fn(Q);
      L.save(); L.setTransform(1, 0, 0, 1, 0, 0); L.globalAlpha = propA; L.drawImage(Q.canvas, 0, 0); L.restore();
    };
    if (propScene && propScene.back) propLayer((C) => propScene.back(C, propG));

    const yaw = I.yaw, turned = Math.abs(Math.sin(yaw)) > .015 || Math.cos(yaw) < 0;
    // The badge swings back as the pet walks and sways a little on its own.
    const badgeSwing = Math.max(-.5, Math.min(.5, -I.vx * .003)) + Math.sin(t * 1.9) * .03;
    // The sign turns with the pet (from behind we see the back of the board) and goes behind the body
    // when the hand holding it is on the far side.
    let drawSigns = null;
    if (tag === "sign" && !hole) {
      const want = signUp ? 1 : 0;
      I.signA = I.signA === undefined ? want : I.signA + (want - I.signA) * Math.min(1, dt * 8);
      const text = TAG_TEXT[sp.key], hand = Bm.transformPoint(new DOMPoint(...handAt(sp, I, S, cy, sp.side > 0 ? 0 : 1)));
      const lean = Math.sin(t * 1.6) * .05 - Math.max(-.3, Math.min(.3, I.vx * .002));
      drawSigns = () => {
        drawSign(L, hand.x, hand.y, S, text, lean, I.signA, S * .8, c.b, Math.cos(yaw));
        drawSign(L, GX + sp.side * (a * S + S * .7), LGY, S, text, 0, 1 - I.signA, S * 1.05, null, 1);
      };
      if (sp.side * Math.sin(yaw) < -.2) { drawSigns(); drawSigns = null; }
    }

    L.save();
    L.setTransform(new DOMMatrix([pr, 0, 0, pr, 0, 0]).multiplySelf(Bm));
    if (!hop) {
      if (sp.tail) { L.save(); L.scale(tailScale(sp, yaw), 1); drawTail(L, sp, I, S, cy, pf, t, st); L.restore(); }
      drawLimbs(L, sp, I, S, cy, t, P);
    }
    if (P.hoop !== undefined && !hop) drawHoop(L, sp, S, cy, P.hoop, "back", fat);
    L.save(); L.translate(0, cy); L.rotate(I.roll); L.translate(0, -cy);
    drawTop(L, sp, I, S, cy, t, mode, lx, ly, st, yaw, P);
    if (tag === "band" && Math.cos(knotAngle(sp) + yaw) < 0) drawKnot(L, sp, S, cy, knotAngle(sp) + yaw);
    if (sp.skin === "spiky") drawSpikes(L, sp, S, cy, 1.2 * (1 + pf * 1.5), t, P.quiver);
    else if (pf > .05 && sp.skin !== "shaggy") drawSpikes(L, sp, S, cy, pf, t, 0);
    if (sp.skin === "shaggy") drawShag(L, sp, S, cy, pf, t, P.shake, false, 0);
    L.fillStyle = c.b; bodyPath(L, sp, S, cy); L.fill(); L.strokeStyle = c.b; L.lineWidth = S * .05; L.stroke();
    L.save(); bodyPath(L, sp, S, cy); L.clip();
    if (!turned) drawSkin(L, sp, S, cy, fat);
    L.globalAlpha = .22; L.fillStyle = c.s; L.beginPath(); L.ellipse(S * .35, cy + b * S * .85, a * S, b * S * .55, 0, 0, 7); L.fill(); L.globalAlpha = 1;
    L.restore();
    if (cozy > 0) drawBlanket(L, sp, S, cy, t, cozy);
    if (turned) {
      ensureDecals(I);
      beginDecal(I.D, I);
      drawSkin(I.D, sp, S, cy, fat);
      drawFace(I.D, sp, S, cy, P, mode, lx, ly, t);
      if (sp.skin === "shaggy") drawShag(I.D, sp, S, cy, pf, t, P.shake, true, I.fringe);
      if (tag && tag !== "sign") paintTag(I.D, tag, sp, S, cy, TAG_TEXT[sp.key], true, false);
      L.save(); bodyPath(L, sp, S, cy); L.clip(); wrapDecal(L, I.D, I, a * S, yaw, true); L.restore();
      // The back of the body only carries what goes round it: the band, the sash, or a strap behind the neck.
      if (TAG_BACK.has(tag)) {
        beginDecal(I.DB, I);
        paintTag(I.DB, tag, sp, S, cy, TAG_TEXT[sp.key], true, true);
        L.save(); bodyPath(L, sp, S, cy); L.clip(); wrapDecal(L, I.DB, I, a * S, yaw + Math.PI, true); L.restore();
      }
    } else {
      drawFace(L, sp, S, cy, P, mode, lx, ly, t);
      if (sp.skin === "shaggy") drawShag(L, sp, S, cy, pf, t, P.shake, true, I.fringe);
      if (tag && tag !== "sign") paintTag(L, tag, sp, S, cy, TAG_TEXT[sp.key], false, false);
    }
    if (tag === "badge" && Math.cos(yaw) > 0) drawCard(L, sp, S, cy, TAG_TEXT[sp.key], badgeSwing, a * S * Math.sin(yaw), Math.max(.06, Math.cos(yaw)));
    if (tag === "band" && Math.cos(knotAngle(sp) + yaw) >= 0) drawKnot(L, sp, S, cy, knotAngle(sp) + yaw);
    if (P.food > 0) { drawFood(L, S, 0, fg.my + S * .22, P.food); if (P.hold && !hop) drawHold(L, sp, S, cy, fg.my + S * .22, foodR(S, P.food)); }
    if (P.wipe && !hop) drawWipe(L, sp, S, cy, fg.ey, I.actT || 0);
    const M = L.getTransform(), hp = M.transformPoint(new DOMPoint(0, cy - b * S)), mp = M.transformPoint(new DOMPoint(0, fg.my));
    L.restore();
    if (P.hoop !== undefined && !hop) drawHoop(L, sp, S, cy, P.hoop, "front", fat);
    L.restore();
    if (propScene && propScene.front) propLayer((C) => propScene.front(C, propG));
    if (drawSigns) drawSigns();
    // Paper grain over the whole layer, pet and props alike. It is fixed to the layer, so nothing shimmers.
    L.save(); L.setTransform(pr, 0, 0, pr, 0, 0); L.globalCompositeOperation = "destination-out"; L.globalAlpha = .45; L.fillStyle = I.grain; L.fillRect(0, 0, I.LW, I.LH); L.restore();

    X.save(); X.setTransform(1, 0, 0, 1, 0, 0);
    if (clip && hole) { X.setTransform(pr, 0, 0, pr, 0, 0); const rr = holeR(sp, hole.op); holePath(X, hole.cx, hole.cy, rr[0], rr[1], sp.jag); X.setTransform(1, 0, 0, 1, 0, 0); X.clip(); }
    X.globalAlpha = emA; X.drawImage(L.canvas, Math.round(ox * pr), Math.round(oy * pr)); X.restore();

    // Effects in world coordinates.
    const hx = hp.x / pr + ox, hy = hp.y / pr + oy, mx = mp.x / pr + ox, my = mp.y / pr + oy;
    if (st === "busy" || st === "compact") {
      const heat = I.heat || 0;
      if (heat > .3 && tick(I, "sw", dt, (.16 + (1 - (heat - .3) / .7) * 1.1) * (hop ? 2 : 1))) { const d = R() < .5 ? -1 : 1; parts.emit("sweat", hx + d * S * .3 * R(), hy + S * .3, d * (40 + R() * 55) * (hop ? .6 : 1), -(55 + R() * 45), .8, { g: 330, r: hop ? 1.3 : 2 }); }
      if (!hop && heat > .7 && tick(I, "st", dt, .5 - .25 * (heat - .7) / .3)) parts.emit("wisp", hx + (R() - .5) * S * .6, hy - 2, (R() - .5) * 8, -26, .9, { a: R() * 6, spin: 4 });
      if (P.sigh && I.sighAt !== I.actStart && (I.actT || 0) > .3) { I.sighAt = I.actStart; for (let i = 0; i < 3; i++) parts.emit("steam", mx + sp.side * i * 3, my - i * 2, sp.side * (22 + i * 8), -6 - i * 4, .9, { r: 1.4 + i * .5, grow: 3 }); }
      // Done wiping: flicks the sweat off.
      if (P.wipe && !hop && (I.actT || 0) > 1.25 && I.flickAt !== I.actStart) { I.flickAt = I.actStart; for (let i = 0; i < 4; i++) parts.emit("sweat", hx + sp.side * S * .55, hy + S * .4, sp.side * (70 + R() * 70), -(30 + R() * 50), .6, { g: 330, r: 1.7 }); }
      if (["be", "misc", "da", "fe"].includes(sp.key) && (P.step || P.stomp || hop) && tick(I, "du", dt, hop ? .4 : .18)) parts.emit("dust", wx + rollX + (R() * 2 - 1) * S * .7, I.gy, (R() - .5) * 40, -12, .5, { r: 2, grow: 7 });
      if (sp.key === "ops" && !hop && P.shake > .3 && tick(I, "hr", dt, .07)) parts.emit("hair", hx + (R() - .5) * S * 1.6, hy + S * (.3 + R() * .8), (R() - .5) * 70, -25, .8, { g: 150, a: R() * 6, col: c.b });
      if (P.blast > .3 && tick(I, "blast", dt, .025)) parts.emit("steam", hx + (R() - .5) * S * .5, hy - 4, (R() - .5) * 40, -100 - R() * 70, .9, { r: 3, grow: 11 });
      if (P.sniff && tick(I, "sniff", dt, .45)) parts.emit("dust", mx + (R() - .5) * S * .5, I.gy - 1, (R() - .5) * 24, -8, .45, { r: 1.5, grow: 5 });
    }
    if (g && scene.fx) {
      const W = (x, y) => [wx + rollX + x, I.gy + y];
      g.every = (key, every) => tick(I, "sc-" + key, dt, every);
      g.splash = (x, y, n) => { const p = W(x, y); for (let i = 0; i < n; i++) parts.emit("sweat", p[0], p[1], (R() - .5) * 90, -(60 + R() * 70), .5, { g: 380, r: 1.5 }); };
      g.drop = (x, y, vx, vy, life) => { const p = W(x, y); parts.emit("sweat", p[0], p[1], vx, vy, life, { g: 520, r: 1.4 }); };
      g.sparkle = (x, y, n) => { const p = W(x, y); for (let i = 0; i < n; i++) { const an = -Math.PI * (i / Math.max(1, n - 1)); parts.emit("spark", p[0], p[1], Math.cos(an) * 60, Math.sin(an) * 60 - 15, .7, { g: 60, r: 2.4 }); } };
      g.dirt = (x, y, vx, vy) => { const p = W(x, y); parts.emit("dirt", p[0], p[1], vx, vy, .8, { g: 520, r: 1.6 + R() * 1.6 }); };
      g.puff = (x, y, n) => { const p = W(x, y); for (let i = 0; i < n; i++) parts.emit("dust", p[0] + (R() - .5) * S * .4, p[1], (R() - .5) * 50, -10 - R() * 15, .5, { r: 2, grow: 7 }); };
      g.sigh = (x, y) => { const p = W(x, y); for (let i = 0; i < 3; i++) parts.emit("steam", p[0] + sp.side * i * 3, p[1] - i * 2, sp.side * (22 + i * 8), -6 - i * 4, .9, { r: 1.4 + i * .5, grow: 3 }); };
      g.wisp = (x, y) => { const p = W(x, y); parts.emit("wisp", p[0], p[1], (R() - .5) * 8, -24, 1, { a: R() * 6, spin: 4 }); };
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
      else if (env.bubble === "wait") { X.fillStyle = c.b; X.font = "500 18px -apple-system, 'Segoe UI', sans-serif"; X.fillText("?", bx - 4, by + 2); }
      else if (P.zz) {
        // Three z's of growing size drifting up and away.
        X.fillStyle = c.s;
        for (let i = 0; i < 3; i++) {
          const z = (t * .3 + i / 3) % 1;
          X.globalAlpha = Math.sin(z * Math.PI) * .9;
          X.font = `600 ${Math.round(8 + z * 9)}px -apple-system, "Segoe UI", sans-serif`;
          X.fillText("z", hx + S * .35 + z * S * .7, hy - 2 - z * S * .9);
        }
        X.globalAlpha = 1;
      }
      // Asleep with a wake-up scheduled: a little alarm clock beside it.
      if (P.zz && env.alarm) drawClock(X, wx - sp.side * S * 1.75, I.gy - S * .42, S, t);
      if (P.over) { I.overKind = P.over; I.overQ = P.overQ || 0; }
      I.overA = (I.overA || 0) + ((P.over ? 1 : 0) - (I.overA || 0)) * Math.min(1, dt * 7);
      if (I.overA > .02 && I.overKind) drawOver(X, I.overKind, hx + sp.side * S * .15, hy - S * .55, S, t, I.overQ, I.overA);
    }
    X.restore();
    return { x: wx + rollX, top: I.gy + P.off - (2 * b + legH) * S - S * .45, bottom: I.gy + 2, halfW: Math.max(S * a * 1.2, S) };
  }

  window.Pets = { makeSpecies, makeCreature, renderCreature, Particles, COLORS, TYPE_LABEL, SPECIES_NAME, ACTS, MOODS };
})();
