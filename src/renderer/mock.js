// Stand-in for the Electron bridge so the overlay can be previewed in a plain browser.
// Does nothing when the real preload bridge (window.board) is present.
(function () {
  "use strict";
  if (window.board) return;
  document.addEventListener("DOMContentLoaded", () => document.body.classList.add("mock"));

  window.MockBoard = {
    create() {
      const listeners = { state: [], cursor: [], settings: [] };
      const now = Date.now();
      const mk = (id, project, type, colorIdx, state, ago, extra) => Object.assign({
        id, source: "claude", project, root: "/mock/" + project, cwd: "/mock/" + project, type, colorIdx,
        state, stateSince: now - ago * 1000, tool: null, message: "", pending: null, subagents: [],
      }, extra || {});
      const sessions = [
        mk("a", "web-shop", "fe", 0, "busy", 5, { tool: { name: "Edit", text: "src/App.tsx" } }),
        mk("b", "payments-api", "be", 1, "busy", 5, { tool: { name: "Bash", text: "go test ./..." }, subagents: [{ id: "x1", type: "Explore" }] }),
        mk("c", "churn-model", "da", 2, "think", 2),
        mk("d", "infra", "ops", 3, "alert", 1, { tool: { name: "Bash", text: "terraform apply" }, pending: { id: "p1", external: false, toolName: "Bash", summary: "terraform apply -auto-approve", danger: true, expiresAt: now + 45000 } }),
        mk("e", "ios-app", "mo", 4, "wait", 3, { message: "要不要顺便把登录页也改了？" }),
        mk("f", "thesis", "doc", 5, "compact", 1),
        mk("g", "scripts", "misc", 6, "done", 0.5, { message: "脚本跑完了，生成了 3 个文件。" }),
      ];
      const emit = () => listeners.state.forEach((cb) => cb(JSON.parse(JSON.stringify(sessions))));
      document.addEventListener("mousemove", (e) => listeners.cursor.forEach((cb) => cb({ x: e.clientX, y: e.clientY })));
      // A new session tears its way in shortly after load.
      setTimeout(() => { sessions.push(mk("h", "new-tool", "misc", 7, "spawn", 0)); emit(); }, 1500);
      return {
        onState(cb) { listeners.state.push(cb); },
        onCursor(cb) { listeners.cursor.push(cb); },
        onSettings(cb) { listeners.settings.push(cb); },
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
        ready() { setTimeout(emit, 50); },
      };
    },
  };
})();
