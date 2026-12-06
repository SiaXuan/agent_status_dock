// Sending a pet away by hand, and what brings it back.
import test from "node:test";
import assert from "node:assert/strict";
import { SessionStore } from "../src/main/sessions.js";

const store = () => new SessionStore({ detect: () => ({ root: "/p", name: "p", type: "fe" }) });
const ev = (name, extra = {}) => ({ session_id: "s1", cwd: "/p", hook_event_name: name, _source: "claude", ...extra });
const state = (st) => (st.sessions.get("s1") || {}).state;

test("a closed pet leaves and late events don't bring it back", () => {
  const st = store();
  st.handle(ev("UserPromptSubmit", { prompt: "hi" }));
  st.handle(ev("Stop"));
  assert.equal(st.close("s1"), true);
  assert.equal(state(st), "leave");
  st.sessions.delete("s1"); // as after the goodbye animation
  st.handle(ev("Stop"));
  st.handle(ev("Notification", { message: "waiting" }));
  st.handle(ev("SessionEnd"));
  assert.equal(st.sessions.has("s1"), false);
  assert.equal(st.close("nope"), false);
});

test("using the session again brings the pet back", () => {
  const st = store();
  st.handle(ev("Stop"));
  st.close("s1");
  st.sessions.delete("s1");
  st.handle(ev("UserPromptSubmit", { prompt: "one more thing" }));
  assert.equal(state(st), "think");
  // From then on it is an ordinary session again.
  st.handle(ev("Stop"));
  assert.equal(state(st), "done");
});

test("closing a pet hands a held approval back to the agent's own dialog", () => {
  const st = store();
  let answer = "unset";
  st.permission(ev("PermissionRequest", { tool_name: "Bash", tool_input: { command: "ls" } }), { respond: (d) => { answer = d; }, onClose: () => {} });
  assert.equal(state(st), "alert");
  st.close("s1");
  assert.equal(answer, null);
  assert.equal(st.waiters.size, 0);
  assert.equal(state(st), "leave");
});
