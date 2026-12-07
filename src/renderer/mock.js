// Stand-in for the Electron bridge so the overlay and console pages can be previewed in a plain browser.
// Does nothing when the real preload bridge (window.board) is present.
(function () {
  "use strict";
  if (window.board) return;
  document.addEventListener("DOMContentLoaded", () => document.body.classList.add("mock"));

  window.MockBoard = {
    create() {
      const listeners = { state: [], cursor: [], settings: [], usage: [], avoid: [], focus: [] };
      const now = Date.now();
      const mk = (id, project, type, colorIdx, state, ago, extra) => Object.assign({
        id, source: "claude", project, root: "/mock/" + project, cwd: "/mock/" + project, type, colorIdx,
        state, stateSince: now - ago * 1000, createdAt: now - 3600_000, tool: null, message: "", task: "", reply: "",
        turnStart: 0, pending: null, subagents: [], background: [], crons: [], ctx: [.12, .41, .06, .88, .23, .65, .02, .5]["abcdefgh".indexOf(id)] || .3,
      }, extra || {});
      const sessions = [
        mk("a", "web-shop", "fe", 0, "busy", 5, { task: "把购物车改成侧边抽屉，顺便修一下移动端的布局", turnStart: now - 192_000, tool: { name: "Edit", kind: "write", verb: "改", label: "改 Cart.tsx", text: "src/Cart.tsx" }, step: "2/4 改购物车抽屉" }),
        mk("b", "payments-api", "be", 1, "busy", 5, { task: "排查退款接口偶发 500", turnStart: now - 610_000, source: "codex", tool: { name: "Bash", kind: "run", verb: "跑", label: "跑 go test ./...", text: "go test ./..." }, subagents: [{ id: "x1", type: "Explore" }] }),
        mk("c", "churn-model", "da", 2, "think", 2, { turnStart: now - 40_000 }),
        mk("d", "infra", "ops", 3, "alert", 1, { task: "升级集群节点", turnStart: now - 300_000, tool: { name: "Bash", kind: "run", verb: "跑", label: "跑 terraform apply", text: "terraform apply" }, pending: { id: "p1", external: false, toolName: "Bash", summary: "terraform apply -auto-approve", danger: true, expiresAt: now + 45000 } }),
        mk("e", "ios-app", "mo", 4, "wait", 3, { task: "登录页加 Face ID", turnStart: now - 900_000, message: "要不要顺便把注册页也改了？", host: "Claude",
          pending: { id: "q1", external: true, kind: "question", toolName: "AskUserQuestion", summary: "", questions: [{ q: "要不要顺便把注册页也改了？", options: ["一起改 (Recommended)", "只改登录页"] }, { q: "Face ID 失败几次后退回密码？", options: ["1 次", "3 次", "不限"] }] } }),
        mk("f", "thesis", "doc", 5, "compact", 1, { task: "润色第三章", turnStart: now - 1200_000 }),
        mk("g", "scripts", "misc", 6, "done", 0.5, { reply: "脚本写好了，生成了 3 个文件。" }),
        mk("i", "agent_board", "mo", 8, "bg", 60, {
          task: "跑一遍 Windows 冒烟测试", reply: "已经推上去了，跑完我再看截图。",
          subagents: [{ id: "a1", type: "general-purpose", since: now - 95_000 }],
          background: [
            { id: "b1", type: "shell", label: "gh run watch 44034544721 --exit-status", since: now - 250_000 },
            { id: "a1", type: "subagent", label: "查 Claude Code 后台任务的 hook", agentType: "general-purpose", since: now - 95_000 },
          ],
          crons: [{ id: "c1", schedule: "*/20 * * * *", recurring: true, prompt: "检查部署" }],
        }),
      ];
      const usage = {
        at: now,
        today: {
          in: 2210, out: 1_820_000, cr: 168_000_000, cw: 3_400_000, tokens: 173_222_210, cost: 61.37,
          costBy: { out: 21.4, cr: 24.9, cw: 15.0, in: 0.07 },
          hours: Array.from({ length: 24 }, (_, h) => {
            const back = new Date().getHours() - h;
            return back >= 0 && back < 10 ? [5.6, 6.3, 5.1, 8.2, 9.4, 7.9, 2.6, 0.8, 3.3, 6.1][back] : 0;
          }),
        },
        block: { start: Math.floor(now / 3600_000) * 3600_000 - 2 * 3600_000, end: Math.floor(now / 3600_000) * 3600_000 + 3 * 3600_000, tokens: 41_200_000, cost: 14.82 },
        // Open console.html?plan to preview the console with a plan-usage reading from Claude Code.
        plan: location.search.includes("plan") ? { fetchedAt: now - 12 * 60_000, windows: [{ key: "five_hour", label: "5 小时额度", pct: 59, resetsAt: Math.floor(now / 3600_000) * 3600_000 + 3 * 3600_000 }] } : null,
        sessions: {
          a: { model: "claude-opus-5-5", tokens: 12_300_000, cost: 4.21, context: 120_000 },
          b: { model: "claude-opus-5-5", tokens: 28_800_000, cost: 9.75, context: 410_000 },
          // No prompt seen since the app started: the console falls back to the transcript's title and last prompt.
          c: { model: "claude-sonnet-5-5", tokens: 3_100_000, cost: 0.62, context: 64_000, title: "流失预测模型重训", lastPrompt: "重新训练一版模型，特征加上最近 30 天的活跃度" },
          d: { model: "claude-opus-4-8", tokens: 7_900_000, cost: 3.88, context: 230_000 },
          e: { model: "claude-sonnet-5-5", tokens: 1_200_000, cost: 0.31, context: 52_000 },
          f: { model: "claude-fable-5-2", tokens: 18_400_000, cost: 12.06, context: 880_000 },
          g: { model: "claude-haiku-5-5", tokens: 410_000, cost: 0.02, context: 18_000 },
        },
      };
      const emit = () => listeners.state.forEach((cb) => cb(JSON.parse(JSON.stringify(sessions))));
      let cursor = { x: -9999, y: -9999 };
      let dragging = null;
      let consoleMode = "full";
      document.addEventListener("mousemove", (e) => { cursor = { x: e.clientX, y: e.clientY }; listeners.cursor.forEach((cb) => cb(cursor)); });
      ["world", "drag", "arrive", "reset"].forEach((k) => { listeners[k] = []; });
      // A new session tears its way in shortly after load.
      setTimeout(() => { sessions.push(mk("h", "new-tool", "misc", 7, "spawn", 0)); emit(); }, 1500);
      return {
        onState(cb) { listeners.state.push(cb); },
        onCursor(cb) { listeners.cursor.push(cb); },
        onSettings(cb) { listeners.settings.push(cb); },
        onUsage(cb) { listeners.usage.push(cb); },
        onAvoid(cb) { listeners.avoid.push(cb); },
        onFocusPet(cb) { listeners.focus.push(cb); },
        setInteractive() {},
        decide(sessionId, pendingId, decision) {
          const s = sessions.find((x) => x.id === sessionId);
          if (s && s.pending && s.pending.id === pendingId) {
            s.pending = null;
            s.state = decision === "allow" ? "busy" : "think";
            s.stateSince = Date.now();
            emit();
          }
          console.log("[mock] decide", sessionId, decision);
        },
        openProject(cwd) { console.log("[mock] open", cwd); },
        focusHost(id) { console.log("[mock] focus host of", id); },
        closeSession(id) {
          const s = sessions.find((x) => x.id === id);
          if (!s) return;
          s.state = "leave";
          s.stateSince = Date.now();
          emit();
          setTimeout(() => { sessions.splice(sessions.indexOf(s), 1); emit(); }, 3000);
        },
        focusPet(id) { console.log("[mock] focus", id); listeners.focus.forEach((cb) => cb(id)); },
        onWorld(cb) { listeners.world.push(cb); },
        onDrag(cb) { listeners.drag.push(cb); },
        onPetArrive(cb) { listeners.arrive.push(cb); },
        onResetHomes(cb) { listeners.reset.push(cb); },
        // Plays main's part for a single display: drop where the cursor is, then the overlay flies it.
        dragStart(id, grabDx, grabDy) { dragging = { id, grabDx, grabDy }; listeners.drag.forEach((cb) => cb(dragging)); },
        dragEnd(id, vx, vy) {
          const g = dragging || { grabDx: 0, grabDy: 0 };
          dragging = null;
          listeners.drag.forEach((cb) => cb(null));
          const x = Math.max(40, Math.min(window.innerWidth - 40, cursor.x + g.grabDx));
          const y = Math.max(110, Math.min(window.innerHeight - 6, cursor.y + g.grabDy));
          console.log("[mock] throw", id, Math.round(vx), Math.round(vy));
          listeners.arrive.forEach((cb) => cb({ id, x, y, vx, vy, mode: "throw" }));
        },
        petHandoff(id) { console.log("[mock] handoff", id); },
        petLanded(id, gx, gy) {
          console.log("[mock] landed", id, Math.round(gx), Math.round(gy));
          const s = sessions.find((x) => x.id === id);
          if (s) { s.home = { gx, gy }; emit(); }
        },
        setConsoleMode(m) { consoleMode = m; console.log("[mock] console", m); listeners.settings.forEach((cb) => cb({ consoleMode })); },
        consoleDrag() {},
        consoleMiniWidth(w) { console.log("[mock] pill width", w); },
        openMenu(x, y) { console.log("[mock] menu at", x, y); },
        ready() {
          setTimeout(() => {
            listeners.world.forEach((cb) => cb({ displayId: 1, primary: true, origin: { x: 0, y: 0 }, displays: [{ id: 1, x: 0, y: 0, w: window.innerWidth, h: window.innerHeight }] }));
            listeners.settings.forEach((cb) => cb({ consoleMode, align: /[?&]align\b/.test(location.search) }));
            emit();
            listeners.usage.forEach((cb) => cb(usage));
            // Pretend the console sits in the top-right corner, like its default spot.
            listeners.avoid.forEach((cb) => cb({ x: window.innerWidth - 396, y: 16, w: 380, h: Math.min(560, window.innerHeight - 40) }));
          }, 50);
        },
      };
    },
  };
})();
