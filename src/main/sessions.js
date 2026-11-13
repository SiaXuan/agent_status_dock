// Turns the raw hook event stream into one small state record per agent session.
// Pet states: spawn idle think busy wait alert compact done sleep faint leave
import { EventEmitter } from "node:events";
import crypto from "node:crypto";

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

export function summarizeTool(name, input, cwd) {
  const inp = input && typeof input === "object" ? input : {};
  const rel = (p) => (typeof p === "string" ? (cwd && p.startsWith(cwd + "/") ? p.slice(cwd.length + 1) : p) : "");
  switch (name) {
    case "Bash":
      return trim(inp.command, 400);
    case "Edit":
    case "Write":
    case "Read":
    case "MultiEdit":
      return rel(inp.file_path);
    case "NotebookEdit":
      return rel(inp.notebook_path);
    case "WebFetch":
      return trim(inp.url);
    case "WebSearch":
      return trim(inp.query);
    case "Glob":
    case "Grep":
      return trim(inp.pattern);
    case "Agent":
    case "Task":
      return trim(inp.description || inp.subagent_type);
    default:
      try {
        return trim(JSON.stringify(inp));
      } catch {
        return "";
      }
  }
}

export function isDangerous(name, input, cwd) {
  const inp = input && typeof input === "object" ? input : {};
  if (name === "Bash") return DANGER_BASH.test(String(inp.command || ""));
  if (name === "Edit" || name === "Write" || name === "MultiEdit") {
    const file = String(inp.file_path || "");
    if (/(^|\/)\.env|\.pem$|id_rsa|\.ssh\//.test(file)) return true;
    return Boolean(cwd && file && !file.startsWith(cwd + "/"));
  }
  return false;
}

export class SessionStore extends EventEmitter {
  constructor({ detect, waitMs = 45000, log = () => {} }) {
    super();
    this.detect = detect;
    this.waitMs = waitMs;
    this.log = log;
    this.dnd = false;
    this.sessions = new Map();
    this.waiters = new Map();
    this.pendingEmit = false;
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
        colorIdx: hash(info.root || event.session_id) % 8,
        // Sessions we first hear about mid-flight appear quietly; SessionStart switches to "spawn".
        state: "idle",
        stateSince: Date.now(),
        createdAt: Date.now(),
        lastEventAt: Date.now(),
        tool: null,
        message: "",
        task: "",
        reply: "",
        turnStart: 0,
        pending: null,
        subagents: new Map(),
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
    const s = this.ensure(ev);
    const name = ev.hook_event_name;
    this.log(`[hook] ${name} ${s.project} (${s.id.slice(0, 8)})`);
    switch (name) {
      case "SessionStart":
        if (ev.source === "startup" || Date.now() - s.createdAt < 1000) this.setState(s, "spawn");
        else this.setState(s, "idle");
        break;
      case "UserPromptSubmit":
        s.pending = null;
        s.message = trim(ev.prompt);
        s.task = trim(ev.prompt, 400);
        s.reply = "";
        s.turnStart = Date.now();
        this.setState(s, "think");
        break;
      case "PreToolUse":
        // A new tool call means any dialog the user answered in the terminal is over.
        if (s.pending?.external) s.pending = null;
        s.tool = { name: String(ev.tool_name || ""), text: summarizeTool(ev.tool_name, ev.tool_input, s.cwd) };
        if (!s.pending) this.setState(s, "busy");
        break;
      case "PostToolUse":
      case "PostToolUseFailure":
        if (s.pending?.external) s.pending = null;
        if (!s.pending) this.setState(s, "busy");
        break;
      case "Notification": {
        const type = ev.notification_type;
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
        this.setState(s, "done");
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
        if (ev.agent_id) s.subagents.set(ev.agent_id, { id: ev.agent_id, type: String(ev.agent_type || "") });
        break;
      case "SubagentStop":
        if (ev.agent_id) s.subagents.delete(ev.agent_id);
        break;
      case "SessionEnd":
        s.pending = null;
        s.subagents.clear();
        this.setState(s, "leave");
        setTimeout(() => {
          if (s.state === "leave" && this.sessions.get(s.id) === s) {
            this.sessions.delete(s.id);
            this.changed();
          }
        }, 3000);
        break;
      default:
        break;
    }
    this.changed();
  }

  // Hold a PermissionRequest open until the user decides on the pet or we hand it back.
  permission(ev, ctl) {
    const s = this.ensure(ev);
    const pending = {
      id: crypto.randomUUID(),
      external: false,
      toolName: String(ev.tool_name || ""),
      summary: summarizeTool(ev.tool_name, ev.tool_input, s.cwd),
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

  releaseAll() {
    for (const id of [...this.waiters.keys()]) this.resolve(id, null, "shutdown");
  }

  // Sessions that went quiet (crashed, closed without SessionEnd) drift to sleep, then disappear.
  sweep() {
    const now = Date.now();
    let dirty = false;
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
        message: s.message,
        task: s.task,
        reply: s.reply,
        turnStart: s.turnStart,
        createdAt: s.createdAt,
        pending: s.pending ? { ...s.pending } : null,
        subagents: [...s.subagents.values()],
      }));
  }
}
