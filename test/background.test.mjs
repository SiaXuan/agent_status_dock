// Work left running after a turn: the "bg" state, its task list, and how tasks drop out.
import test from "node:test";
import assert from "node:assert/strict";
import { backgroundFrom, cronsFrom, parseQueuedNotification, parseTaskNotification } from "../src/main/background.js";
import { SessionStore } from "../src/main/sessions.js";

const store = () => new SessionStore({ detect: () => ({ root: "/p", name: "p", type: "fe" }) });
const ev = (name, extra = {}) => ({ session_id: "s1", cwd: "/p", hook_event_name: name, _source: "claude", ...extra });
const shell = { id: "b1", type: "shell", status: "running", description: "Wait for CI", command: "gh run watch 1 --exit-status" };
const agent = { id: "a1", type: "subagent", status: "running", description: "Read the docs", agent_type: "general-purpose" };
const notice = (taskId, toolUseId = "toolu_1") =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n<summary>Background command "Wait for CI" completed (exit code 0)</summary>\n</task-notification>`;

test("backgroundFrom keeps running tasks and their start times", () => {
  assert.equal(backgroundFrom(undefined), null);
  const list = backgroundFrom([shell, agent, { id: "x", type: "shell", status: "completed", command: "ls" }, null], [{ id: "a1", since: 5 }, { label: shell.command, since: 7 }]);
  assert.deepEqual(list.map((t) => [t.id, t.type, t.since]), [["b1", "shell", 7], ["a1", "subagent", 5]]);
  assert.equal(list[0].label, shell.command);
  assert.equal(list[1].label, "Read the docs");
  assert.deepEqual(cronsFrom([{ id: "c1", schedule: "*/20 * * * *", recurring: true, prompt: "check" }]), [{ id: "c1", schedule: "*/20 * * * *", recurring: true, prompt: "check" }]);
  assert.equal(cronsFrom(undefined), null);
});

test("task notifications are parsed from prompts and transcript lines", () => {
  assert.deepEqual(parseTaskNotification(notice("b1")), { taskId: "b1", toolUseId: "toolu_1", status: "completed", summary: 'Background command "Wait for CI" completed (exit code 0)' });
  assert.equal(parseTaskNotification("fix the bug"), null);
  const line = JSON.stringify({ type: "queue-operation", operation: "enqueue", sessionId: "s1", content: notice("b1") });
  assert.equal(parseQueuedNotification(line).taskId, "b1");
  assert.equal(parseQueuedNotification(line).sessionId, "s1");
  assert.equal(parseQueuedNotification(JSON.stringify({ type: "queue-operation", operation: "dequeue", sessionId: "s1" })), null);
  assert.equal(parseQueuedNotification('{"type":"user","message":"hi"}'), null);
});

test("Stop with background work pauses instead of finishing", () => {
  const st = store();
  st.handle(ev("UserPromptSubmit", { prompt: "run the Windows tests" }));
  st.handle(ev("PreToolUse", { tool_name: "Bash", tool_use_id: "toolu_1", tool_input: { command: shell.command, run_in_background: true } }));
  st.handle(ev("Stop", { background_tasks: [shell], session_crons: [] }));
  let s = st.snapshot()[0];
  assert.equal(s.state, "bg");
  assert.deepEqual(s.background.map((t) => t.id), ["b1"]);

  // The task reports back: Claude Code starts a turn with the notification as its prompt.
  st.handle(ev("UserPromptSubmit", { prompt: notice("b1") }));
  s = st.snapshot()[0];
  assert.equal(s.state, "think");
  assert.equal(s.task, "run the Windows tests"); // not replaced by the notification
  assert.match(s.message, /completed/);
  assert.equal(s.background.length, 0);

  st.handle(ev("Stop", { background_tasks: [], session_crons: [] }));
  assert.equal(st.snapshot()[0].state, "done");
});

test("Stop without the field (older Claude Code, Codex) finishes as before", () => {
  const st = store();
  st.handle(ev("Stop", {}));
  assert.equal(st.snapshot()[0].state, "done");
});

test("a background agent finishing ends the pause", () => {
  const st = store();
  st.handle(ev("SubagentStart", { agent_id: "a1", agent_type: "general-purpose" }));
  st.handle(ev("Stop", { background_tasks: [agent] }));
  assert.equal(st.snapshot()[0].state, "bg");
  st.handle(ev("SubagentStop", { agent_id: "a1", background_tasks: [] }));
  const s = st.snapshot()[0];
  assert.equal(s.state, "done");
  assert.equal(s.subagents.length, 0);
});

test("stopping a task or its transcript notification removes it", () => {
  const st = store();
  st.handle(ev("Stop", { background_tasks: [shell, agent] }));
  st.handle(ev("PreToolUse", { tool_name: "TaskStop", tool_input: { task_id: "b1" } }));
  assert.deepEqual(st.snapshot()[0].background.map((t) => t.id), ["a1"]);
  st.backgroundDone("s1", { taskId: "a1" });
  st.backgroundDone("nope", { taskId: "a1" }); // unknown session: ignored
  assert.equal(st.snapshot()[0].background.length, 0);
});

test("scheduled wake-ups are kept and shown, but don't by themselves keep it awake", () => {
  const st = store();
  st.handle(ev("Stop", { background_tasks: [], session_crons: [{ id: "c1", schedule: "*/20 * * * *", recurring: true, prompt: "check deploy" }] }));
  const s = st.snapshot()[0];
  assert.equal(s.state, "done");
  assert.equal(s.crons[0].schedule, "*/20 * * * *");
});
