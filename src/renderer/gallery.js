// Animation gallery: every activity for every species side by side, for reviewing the motion design.
// Open src/renderer/gallery.html through any static server (see README).
(function () {
  "use strict";
  const Pets = window.Pets;
  const W = 230, H = 130;
  const SPECIES = ["fe", "be", "da", "ops", "mo", "doc", "misc"];
  const ROWS = [
    ["表情"],
    ["idle", "mood:happy", "开心"], ["idle", "mood:excited", "兴奋"], ["idle", "mood:sad", "难过"], ["idle", "mood:angry", "生气"],
    ["idle", "mood:worried", "担心"], ["idle", "mood:tired", "累"], ["idle", "mood:skeptical", "怀疑"], ["idle", "mood:surprised", "吃惊"], ["idle", "mood:pleading", "眼巴巴"],
    ["干活中"],
    ["busy", "book", "翻书（读文件、搜索）"], ["busy", "scroll", "看长卷轴（读文件、搜索）"],
    ["busy", "wok", "炒菜（改代码）"], ["busy", "chop", "切菜（改代码）"],
    ["busy", "haul", "搬砖（跑命令）"], ["busy", "hammer", "钉钉子（跑命令）"], ["busy", "shovel", "挖土（跑命令）"],
    ["干活中的小插曲"],
    ["busy", "coffee", "喝咖啡"], ["busy", "stretch", "伸懒腰"], ["busy", "slump", "泄气又振作"], ["busy", "steam", "憋气冒烟"], ["busy", "wipe", "擦汗"],
    ["busy", "spin", "转圈"], ["busy", "lookout", "踮脚张望"], ["busy", "sniff", "低头嗅"],
    ["思考中"],
    ["think", "ponder", "托腮怀疑"], ["think", "loading", "加载中"], ["think", "tangle", "脑子打结"], ["think", "scratch", "挠头"],
    ["think", "mull", "边走边想"], ["think", "stare", "发呆"], ["think", "shake", "甩头"],
    ["等你回复"],
    ["wait", "tap", "跺脚等"], ["wait", "beckon", "招手"], ["wait", "sit", "眼巴巴坐着"], ["wait", "sulk", "背过身生闷气"], ["wait", "doze", "等到打瞌睡"],
    ["闲着"],
    ["idle", "lookaround", "东张西望"], ["idle", "hop", "蹦两下"], ["idle", "sitdown", "坐下"], ["idle", "yawn", "打哈欠"],
    ["上下文"],
    ["idle", "belly", "上下文越多肚子越大"], ["compact", null, "压缩上下文：转呼啦圈瘦身"],
    ["其他状态"],
    ["sleep", null, "睡觉"], ["alert", null, "等你批准（先眼巴巴，再生气）"], ["done", null, "完成 → 打哈欠 → 睡着"], ["faint", null, "出错晕倒"],
    ["bg", null, "后台运行中：坐着盯着，头顶沙漏"], ["sleep", "alarm", "睡着，定了闹钟（定时唤醒）"],
    ["走动"],
    ["walk", null, "左右走，会转身"], ["idle", "turn", "慢慢转一圈"],
  ];
  // Some states are sequences; loop them so the whole thing can be watched.
  const LOOP = { alert: 9, done: 7, compact: 10 };

  const table = document.getElementById("grid");
  const cells = [];
  const head = document.createElement("tr");
  head.append(document.createElement("th"));
  SPECIES.forEach((k) => {
    const th = document.createElement("th");
    th.textContent = Pets.TYPE_LABEL[k] + " · " + Pets.SPECIES_NAME[k];
    head.append(th);
  });
  table.append(head);

  const io = new IntersectionObserver((entries) => entries.forEach((e) => { e.target._cell.visible = e.isIntersecting; }));
  const start = performance.now() / 1000;
  ROWS.forEach((row) => {
    const tr = document.createElement("tr");
    if (row.length === 1) {
      const th = document.createElement("th");
      th.className = "group";
      th.colSpan = SPECIES.length + 1;
      th.textContent = row[0];
      tr.append(th);
      table.append(tr);
      return;
    }
    const [st, act, label] = row;
    const th = document.createElement("th");
    th.className = "row";
    th.textContent = label;
    tr.append(th);
    SPECIES.forEach((k, i) => {
      const td = document.createElement("td");
      const cv = document.createElement("canvas");
      td.append(cv);
      tr.append(td);
      const inst = Pets.makeCreature(Pets.makeSpecies(k, i, "gallery-" + k), false);
      // Scenes put their props on one side, so shift the pet the other way to fit both in the cell.
      // One-sided scenes put their props next to the pet, so shift it the other way to fit both.
      const oneSided = st === "busy" && ["wok", "shovel", "chop", "hammer"].includes(act);
      inst.x = W / 2 - (oneSided ? inst.sp.side * 48 : 0);
      inst.gy = H - 10;
      const cell = { cv, ctx: cv.getContext("2d"), inst, st, act, x0: inst.x, parts: new Pets.Particles(), visible: false };
      cv._cell = cell;
      io.observe(cv);
      cells.push(cell);
    });
    table.append(tr);
  });

  window.__gallery = cells; // for poking at state in devtools
  let last = performance.now() / 1000;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const T = nowMs / 1000;
    const dt = Math.min(0.05, T - last);
    last = T;
    const pr = window.devicePixelRatio || 1;
    const age = T - start;
    for (const c of cells) {
      if (!c.visible) continue;
      if (c.cv.width !== W * pr || c.cv.height !== H * pr) { c.cv.width = W * pr; c.cv.height = H * pr; }
      c.ctx.setTransform(1, 0, 0, 1, 0, 0);
      c.ctx.clearRect(0, 0, c.cv.width, c.cv.height);
      c.ctx.setTransform(pr, 0, 0, pr, 0, 0);
      // The walking row strolls left and right so the turn toward each direction shows.
      if (c.st === "walk") c.inst.x = c.x0 + Math.sin(age * .9) * 45;
      const loop = LOOP[c.st];
      const stT = loop ? age % loop : age;
      const sid = c.st + (loop ? Math.floor(age / loop) : "");
      const yaw = c.act === "turn" ? age * 1.2 : undefined;
      const mood = c.act && c.act.startsWith("mood:") ? c.act.slice(5) : undefined;
      const act = mood || c.act === "turn" || c.act === "alarm" ? undefined : c.act;
      const ctx = c.act === "belly" ? (age * .06) % 1 : c.st === "compact" ? .85 : undefined;
      Pets.renderCreature(c.ctx, c.inst, T, dt, { st: c.st, act, bubble: c.st, stT, sid, cursor: null, pr, parts: c.parts, yaw, mood, ctx, noBubbles: !!mood, alarm: c.act === "alarm" });
      c.parts.step(dt);
      c.parts.draw(c.ctx, pr);
    }
  }
  requestAnimationFrame(frame);
})();
