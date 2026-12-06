// Turns the raw hook event stream into one small state record per agent session.
// Pet states: spawn idle think busy wait alert compact done sleep faint leave
import { EventEmitter } from "node:events";
import crypto from "node:crypto";
import { backgroundFrom, cronsFrom, parseTaskNotification, withoutTask } from "./background.js";
import { activityOf, choiceOf, codexCommand, insidePath, isAbsolutePath, nextPlan, patchFiles, planStep, summarizeTool } from "./activity.js";

const MAX_TEXT = 240;
const DANGER_BASH =
  /(\brm\s+-[a-z]*[rf]|\bgit\s+push\b|--force\b|\bsudo\b|\bchmod\b|\bchown\b|curl[^|]*\|\s*(ba|z)?sh|\bdd\s+if=|\bmkfs|>\s*\/dev\/|\bdrop\s+(table|database)\b|\bkill\s+-9|terraform\s+(apply|destroy)|kubectl\s+delete)/i;

function trim(text, max = MAX_TEXT) {
  if (typeof text !== "string") return "";
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function isDangerous(name, input, cwd) {
  const inp = input && typeof input === "object" ? input : {};
  if (name === "Bash") return DANGER_BASH.test(codexCommand(inp));
  // Secrets, or a file outside the project (absolute elsewhere, or climbing out with "..").
  const risky = (file) =>
    /(^|[\\/])\.env|\.pem$|id_rsa|\.ssh[\\/]/.test(file) ||
    Boolean(cwd && file && (isAbsolutePath(file) ? insidePath(cwd, file) === null : file.split(/[\\/]/).includes("..")));
  if (name === "Edit" || name === "Write" || name === "MultiEdit") return risky(String(inp.file_path || ""));
  // Codex file edits: one patch can touch several files.
  if (name === "apply_patch") return patchFiles(inp).some((x) => risky(x.path));
  return false;
}

// Body colors of the pets, in the same order as COLORS in src/renderer/pets.js.
const PALETTE = ["#4A9FE0", "#8E6CD6", "#F27BA8", "#E5533D", "#F59A3C", "#F2C230", "#7CC24A", "#2FB3A0", "#A9774E", "#8C97AD"];
function toLab(hex) {
  const lin = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const LABS = PALETTE.map(toLab);
const COLOR_DIST = LABS.map((a) => LABS.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])));

// Events that mean a session is being used again; only these bring back a pet the user sent away.
const WAKES = new Set(["SessionStart", "UserPromptSubmit", "PreToolUse"]);

export class SessionStore extends EventEmitter {
  constructor({ detect, waitMs = 45000, log = () => {} }) {
    super();
    this.detect = detect;
    this.waitMs = waitMs;
    this.log = log;
    this.dnd = false;
    this.sessions = new Map();
    this.waiters = new Map();
    this.closed = new Map(); // sessionId -> when the user sent its pet away
    this.pendingEmit = false;
  }

  // Pets must be told apart at a glance. A session keeps its project's color while no other live pet
  // has it; otherwise it takes the free color most unlike the ones already on screen (so two sessions
  // in the same project still look different).
  pickColor(key) {
    const live = [...this.sessions.values()].filter((s) => s.state !== "leave").map((s) => s.colorIdx);
    const want = hash(key) % PALETTE.length;
    if (!live.includes(want)) return want;
    let best = want, bestScore = -Infinity;
    for (let i = 0; i < PALETTE.length; i++) {
      const uses = live.filter((u) => u === i).length;
      const nearest = Math.min(...live.map((u) => COLOR_DIST[i][u]));
      const score = nearest - uses * 1000;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  ensure(event) {
    let s = this.sessions.get(event.session_id);
    if (!s) {
      const info = this.detect(event.cwd);
      s = {
        id: event.session_id,
        source: event._source || "claude",
        cwd: typeof event.cwd === "string" ? event.cwd : "",
        root: info.root,
        project: info.name,
        type: info.type,
        colorIdx: this.pickColor(info.root || event.session_id),
        // Sessions we first hear about mid-flight appear quietly; SessionStart switches to "spawn".
        state: "idle",
        stateSince: Date.now(),
        createdAt: Date.now(),
        lastEventAt: Date.now(),
        tool: null,
        plan: null,
        message: "",
        task: "",
        reply: "",
        turnStart: 0,
        pending: null,
        subagents: new Map(),
        // Work left running after the turn ends, and scheduled wake-ups (see background.js).
        background: [],
        crons: [],
        // Background tool calls started this turn: { id: tool_use_id, label, since }, for start times.
        launched: [],
      };
      this.sessions.set(s.id, s);
    }
    s.lastEventAt = Date.now();
    return s;
  }

  setState(s, state) {
    if (s.state !== state) {
      s.state = state;
      s.stateSince = Date.now();
    }
  }

  handle(ev) {
    // A pet the user sent away stays away, even through the session's late events, until it is used again.
    if (this.closed.has(ev.session_id)) {
      if (!WAKES.has(ev.hook_event_name)) return;
      this.closed.delete(ev.session_id);
    }
    const s = this.ensure(ev);
    const name = ev.hook_event_name;
    this.log(`[hook] ${name} ${s.project} (${s.id.slice(0, 8)})`);
    switch (name) {
      case "SessionStart":
        if (ev.source === "startup" || Date.now() - s.createdAt < 1000) this.setState(s, "spawn");
        else this.setState(s, "idle");
        break;
      case "UserPromptSubmit": {
        s.pending = null;
        // Claude Code starts a turn itself when background work reports back; the prompt is then the
        // notification, not something you typed, so the task stays what you asked for.
        const note = parseTaskNotification(ev.prompt);
        if (note) {
          this.taskEnded(s, note);
          s.message = note.summary || "后台任务有结果了";
        } else {
          s.message = trim(ev.prompt);
          s.task = trim(ev.prompt, 400);
        }
        s.reply = "";
        s.tool = null;
        s.plan = null;
        s.turnStart = Date.now();
        this.setState(s, "think");
        break;
      }
      case "PreToolUse":
        // A new tool call means any dialog the user answered in the terminal is over.
        if (s.pending?.external) s.pending = null;
        s.tool = activityOf(s.source, ev.tool_name, ev.tool_input, s.cwd);
        this.noteBackground(s, ev);
        {
          const plan = nextPlan(s.plan, ev.tool_name, ev.tool_input);
          if (plan !== undefined) s.plan = plan;
        }
        this.log(`  → ${s.tool.label}${planStep(s.plan) ? " | " + planStep(s.plan) : ""}`);
        // A question or plan for the user is waiting on you, not working. The pet shows what is being asked.
        if (!s.pending) {
          const choice = choiceOf(s.source, ev.tool_name, ev.tool_input);
          if (choice) this.ask(s, choice, ev.tool_name);
          this.setState(s, s.tool.kind === "ask" ? "wait" : "busy");
        }
        break;
      case "PostToolUse":
      case "PostToolUseFailure":
        if (s.pending?.external) s.pending = null;
        if (!s.pending) this.setState(s, "busy");
        break;
      case "Notification": {
        const type = ev.notification_type;
        // While a question or plan card is up, that card is what the user has to deal with.
        if (s.pending && s.pending.kind) break;
        if (ev.message) s.message = trim(ev.message);
        if (type === "permission_prompt") {
          if (!s.pending) {
            s.pending = {
              id: crypto.randomUUID(),
              external: true,
              toolName: s.tool?.name || "",
              summary: s.tool?.text || trim(ev.message),
              danger: false,
            };
          }
          this.setState(s, "alert");
        } else if (["idle_prompt", "agent_needs_input", "elicitation_dialog", "elicitation_url_dialog"].includes(type)) {
          if (!s.pending) this.setState(s, "wait");
        }
        break;
      }
      case "Stop":
        s.pending = null;
        if (ev.last_assistant_message) {
          s.message = trim(ev.last_assistant_message);
          s.reply = trim(ev.last_assistant_message, 400);
        }
        s.turnStart = 0;
        s.plan = null;
        this.updateBackground(s, ev);
        s.launched = [];
        if (Array.isArray(ev.background_tasks)) this.log(`  ⧗ background: ${s.background.map((t) => `${t.type} ${t.label}`.slice(0, 60)).join(" | ") || "none"}`);
        // Work still running in the background (or a wake-up scheduled) means the session is paused,
        // not finished: it comes back on its own when that work reports.
        this.setState(s, s.background.length ? "bg" : "done");
        break;
      case "Interrupt":
        // Codex: the user stopped the turn. Nothing is running and nothing is being asked.
        s.pending = null;
        s.turnStart = 0;
        s.plan = null;
        this.setState(s, "idle");
        break;
      case "StopFailure":
        s.pending = null;
        s.message = trim(ev.last_assistant_message || ev.error);
        this.setState(s, "faint");
        break;
      case "PreCompact":
        this.setState(s, "compact");
        break;
      case "PostCompact":
        this.setState(s, "think");
        break;
      case "SubagentStart":
        if (ev.agent_id) s.subagents.set(ev.agent_id, { id: ev.agent_id, type: String(ev.agent_type || ""), since: Date.now() });
        break;
      case "SubagentStop":
        if (ev.agent_id) s.subagents.delete(ev.agent_id);
        // Carries the session's background list too, so a background agent finishing is seen at once.
        this.updateBackground(s, ev);
        if (s.state === "bg" && !s.background.length) this.setState(s, "done");
        break;
      case "SessionEnd":
        this.end(s);
        break;
      default:
        break;
    }
    this.changed();
  }

  // The pet waves goodbye and is removed a moment later.
  end(s) {
    s.pending = null;
    s.subagents.clear();
    s.background = [];
    s.crons = [];
    this.setState(s, "leave");
    setTimeout(() => {
      if (s.state === "leave" && this.sessions.get(s.id) === s) {
        this.sessions.delete(s.id);
        this.changed();
      }
    }, 3000);
  }

  // The user sends a pet away: a conversation they won't come back to. The Claude desktop app never
  // ends its sessions, so without this the pet would sleep on screen for hours.
  close(sessionId) {
    const s = this.sessions.get(sessionId);
    if (!s) return false;
    for (const [id, w] of [...this.waiters]) if (w.s === s) this.resolve(id, null, "dismissed");
    this.closed.set(sessionId, Date.now());
    this.end(s);
    this.changed();
    return true;
  }

  // A question or plan the user answers in the agent's own window. Not held: the pet points there.
  ask(s, choice, toolName) {
    s.pending = { id: crypto.randomUUID(), external: true, toolName, summary: "", danger: false, ...choice };
    if (choice.questions.length) s.message = choice.questions[0].q;
  }

  // Hold a PermissionRequest open until the user decides on the pet or we hand it back.
  permission(ev, ctl) {
    this.closed.delete(ev.session_id);
    const s = this.ensure(ev);
    const choice = choiceOf(s.source, ev.tool_name, ev.tool_input);
    if (choice) {
      // Answer nothing so the agent shows its own question card right away.
      ctl.respond(null);
      this.log(`[hook] PermissionRequest ${s.project} ${ev.tool_name}: passed through, the user answers in the app`);
      this.ask(s, choice, String(ev.tool_name || ""));
      this.setState(s, "wait");
      this.changed();
      return;
    }
    const pending = {
      id: crypto.randomUUID(),
      external: false,
      toolName: String(ev.tool_name || ""),
      summary: summarizeTool(ev.tool_name, ev.tool_input, s.cwd, s.source),
      danger: isDangerous(ev.tool_name, ev.tool_input, s.cwd),
      mcpServer: typeof ev.mcp_server === "string" ? ev.mcp_server : "",
      expiresAt: Date.now() + this.waitMs,
    };
    this.log(`[hook] PermissionRequest ${s.project} ${pending.toolName}: ${pending.summary}`);
    if (this.dnd) {
      // Do-not-disturb: answer nothing so the native dialog appears right away; the pet just shows "!".
      ctl.respond(null);
      s.pending = { ...pending, external: true };
      this.setState(s, "alert");
      this.changed();
      return;
    }
    s.pending = pending;
    this.setState(s, "alert");
    const timer = setTimeout(() => this.resolve(pending.id, null, "timeout"), this.waitMs);
    this.waiters.set(pending.id, { s, ctl, timer });
    ctl.onClose(() => this.resolve(pending.id, null, "closed"));
    this.changed();
  }

  decide(sessionId, pendingId, decision) {
    const w = this.waiters.get(pendingId);
    if (!w || w.s.id !== sessionId) return false;
    this.resolve(pendingId, decision, "user");
    return true;
  }

  resolve(pendingId, decision, why) {
    const w = this.waiters.get(pendingId);
    if (!w) return;
    this.waiters.delete(pendingId);
    clearTimeout(w.timer);
    if (why !== "closed") w.ctl.respond(decision);
    this.log(`[hook] permission ${pendingId.slice(0, 8)} -> ${decision ?? "pass"} (${why})`);
    const s = w.s;
    if (s.pending && s.pending.id === pendingId) {
      if (why === "timeout") {
        // The native dialog takes over; keep nagging until the next event clears it.
        s.pending = { ...s.pending, external: true };
      } else {
        s.pending = null;
        this.setState(s, decision === "deny" ? "think" : "busy");
      }
    }
    this.changed();
  }

  // Background tool calls and TaskStop during a turn. Claude Code's own list (on Stop) is what counts;
  // this only keeps start times and drops a task as soon as it is stopped.
  noteBackground(s, ev) {
    const inp = ev.tool_input && typeof ev.tool_input === "object" ? ev.tool_input : {};
    if (inp.run_in_background === true) {
      const label = String(inp.command || inp.description || inp.subagent_type || "").replace(/\s+/g, " ").trim().slice(0, 120);
      s.launched.push({ id: String(ev.tool_use_id || ""), label, since: Date.now() });
    }
    if (ev.tool_name === "TaskStop" || ev.tool_name === "KillShell") {
      const id = String(inp.task_id || inp.shell_id || inp.id || "");
      if (id) this.taskEnded(s, { taskId: id });
    }
  }

  updateBackground(s, ev) {
    const known = [...s.background, ...s.launched, ...[...s.subagents.values()].map((a) => ({ id: a.id, since: a.since }))];
    const list = backgroundFrom(ev.background_tasks, known);
    if (list) s.background = list;
    const crons = cronsFrom(ev.session_crons);
    if (crons) s.crons = crons;
  }

  // A background task ended (its notification arrived, or it was stopped).
  taskEnded(s, note) {
    const before = s.background.length;
    s.background = withoutTask(s.background, note);
    if (note.taskId && s.subagents.has(note.taskId)) s.subagents.delete(note.taskId);
    if (s.state === "bg" && !s.background.length) this.setState(s, "done");
    return s.background.length !== before;
  }

  // From the transcript watcher: Claude Code queued a <task-notification> for this session.
  backgroundDone(sessionId, note) {
    const s = this.sessions.get(sessionId);
    if (s && this.taskEnded(s, note)) this.changed();
  }

  releaseAll() {
    for (const id of [...this.waiters.keys()]) this.resolve(id, null, "shutdown");
  }

  // Sessions that went quiet (crashed, closed without SessionEnd) drift to sleep, then disappear.
  sweep() {
    const now = Date.now();
    let dirty = false;
    for (const [id, at] of this.closed) if (now - at > 24 * 3600_000) this.closed.delete(id);
    for (const s of this.sessions.values()) {
      const quiet = now - s.lastEventAt;
      if (quiet > 3 * 3600_000 && !this.hasWaiter(s)) {
        this.sessions.delete(s.id);
        dirty = true;
      } else if (["busy", "think", "compact"].includes(s.state) && quiet > 15 * 60_000) {
        this.setState(s, "sleep");
        dirty = true;
      } else if (["done", "wait", "idle", "faint"].includes(s.state) && quiet > 10 * 60_000) {
        this.setState(s, "sleep");
        dirty = true;
      }
    }
    if (dirty) this.changed();
  }

  hasWaiter(s) {
    for (const w of this.waiters.values()) if (w.s === s) return true;
    return false;
  }

  changed() {
    if (this.pendingEmit) return;
    this.pendingEmit = true;
    setImmediate(() => {
      this.pendingEmit = false;
      this.emit("change");
    });
  }

  snapshot() {
    return [...this.sessions.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => ({
        id: s.id,
        source: s.source,
        cwd: s.cwd,
        root: s.root,
        project: s.project,
        type: s.type,
        colorIdx: s.colorIdx,
        state: s.state,
        stateSince: s.stateSince,
        tool: s.tool,
        step: planStep(s.plan),
        message: s.message,
        task: s.task,
        reply: s.reply,
        turnStart: s.turnStart,
        createdAt: s.createdAt,
        pending: s.pending ? { ...s.pending } : null,
        subagents: [...s.subagents.values()],
        background: s.background.map((t) => ({ ...t })),
        crons: s.crons.map((c) => ({ ...c })),
      }));
  }
}
