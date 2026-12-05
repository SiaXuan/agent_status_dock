// Background work a session leaves running after its turn: background shells, subagents, monitors and
// the like, which Claude Code lists on Stop and SubagentStop (background_tasks), plus its scheduled
// wake-ups (session_crons). A task drops out when Claude Code announces its end with a
// <task-notification>, either as the prompt of the turn it starts or as a line queued in the transcript.

const ENDED = /complet|done|fail|kill|stop|cancel|error|finish|exit/i;

function clip(text, max) {
  const one = String(text || "").replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

// Tasks still running, as [{ id, type, label, agentType, since }]; null when the event has no list
// (older Claude Code, Codex). `known` carries start times over: earlier entries of the same task, and
// background tool calls or subagents seen starting during the turn.
export function backgroundFrom(list, known = []) {
  if (!Array.isArray(list)) return null;
  const byId = new Map(known.filter((k) => k.id).map((k) => [k.id, k.since]));
  const byLabel = new Map(known.filter((k) => k.label).map((k) => [k.label, k.since]));
  const now = Date.now();
  return list
    .filter((t) => t && typeof t === "object" && !ENDED.test(String(t.status || "")))
    .slice(0, 20)
    .map((t) => {
      const id = String(t.id || "");
      const label = clip(t.command || t.description || t.agent_type || t.name || t.tool || "", 120);
      return { id, type: String(t.type || ""), label, agentType: t.agent_type ? String(t.agent_type) : "", since: byId.get(id) || byLabel.get(label) || now };
    });
}

// Scheduled wake-ups (CronCreate, ScheduleWakeup, /loop): [{ id, schedule, recurring, prompt }], or null.
export function cronsFrom(list) {
  if (!Array.isArray(list)) return null;
  return list
    .filter((c) => c && typeof c === "object")
    .slice(0, 10)
    .map((c) => ({ id: String(c.id || ""), schedule: String(c.schedule || ""), recurring: Boolean(c.recurring), prompt: clip(c.prompt, 80) }));
}

// { taskId, toolUseId, status, summary } from <task-notification> text, or null.
export function parseTaskNotification(text) {
  if (typeof text !== "string" || !text.includes("<task-notification>")) return null;
  const tag = (name) => {
    const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text);
    return m ? m[1].trim() : "";
  };
  return { taskId: tag("task-id"), toolUseId: tag("tool-use-id"), status: tag("status"), summary: tag("summary") };
}

// A transcript line Claude Code writes when it queues a notification for the session:
// { type: "queue-operation", operation: "enqueue", sessionId, content: "<task-notification>…" }.
export function parseQueuedNotification(line) {
  if (typeof line !== "string" || line.indexOf('"queue-operation"') < 0 || line.indexOf("task-notification") < 0) return null;
  let d;
  try {
    d = JSON.parse(line);
  } catch {
    return null;
  }
  if (!d || d.type !== "queue-operation" || d.operation !== "enqueue" || typeof d.sessionId !== "string") return null;
  const n = parseTaskNotification(typeof d.content === "string" ? d.content : "");
  return n && (n.taskId || n.toolUseId) ? { sessionId: d.sessionId, ...n } : null;
}

// Drops the entries a notification is about; returns the remaining list.
export function withoutTask(list, { taskId, toolUseId } = {}) {
  return list.filter((t) => !(t.id && (t.id === taskId || t.id === toolUseId)));
}
