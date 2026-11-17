// Which app a session runs in (from a process chain) and the link that opens it there.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { processChain, sessionLink, windowsHost } from "../src/main/host.js";

// Builds a process table from [pid, ppid, name, path] rows; returns it with the first row's pid.
function table(rows) {
  const procs = new Map(rows.map(([pid, ppid, name, p]) => [pid, { ppid, name, path: p || `C:\\x\\${name}` }]));
  return [procs, rows[0][0]];
}
const host = (rows, source = "claude") => windowsHost(processChain(...table(rows)), source);

test("processChain walks up and stops at loops and missing parents", () => {
  const [procs] = table([[10, 9, "a.exe"], [9, 8, "b.exe"], [8, 10, "c.exe"]]);
  assert.deepEqual(processChain(procs, 10).map((p) => p.pid), [10, 9, 8]);
  assert.deepEqual(processChain(procs, 99), []);
});

test("Windows: Claude desktop session", () => {
  const h = host([
    [300, 200, "claude.exe", "C:\\Users\\a\\AppData\\Roaming\\Claude\\claude-code\\2.1\\claude.exe"],
    [200, 100, "Claude.exe", "C:\\Users\\a\\AppData\\Local\\AnthropicClaude\\app-1.0\\Claude.exe"],
    [100, 4, "explorer.exe"],
  ]);
  assert.equal(h.name, "Claude");
  assert.equal(h.kind, "claude");
  assert.equal(h.pid, 200);
  assert.equal(h.terminal, false);
});

test("Windows: Claude Code in Windows Terminal", () => {
  const h = host([[400, 300, "claude.exe"], [300, 200, "pwsh.exe"], [200, 100, "WindowsTerminal.exe"], [100, 4, "explorer.exe"]]);
  assert.equal(h.name, "终端");
  assert.equal(h.terminal, true);
});

test("Windows: VS Code extension vs. VS Code's terminal", () => {
  const ext = host([[500, 400, "claude.exe"], [400, 300, "Code.exe"], [300, 100, "Code.exe"], [100, 4, "explorer.exe"]]);
  assert.deepEqual([ext.name, ext.scheme, ext.terminal, ext.pid], ["VS Code", "vscode", false, 300]);
  const term = host([[500, 450, "node.exe"], [450, 400, "powershell.exe"], [400, 300, "Code.exe"], [300, 100, "Code.exe"], [100, 4, "explorer.exe"]]);
  assert.deepEqual([term.name, term.terminal], ["VS Code", true]);
});

test("Windows: Codex hooks run curl through cmd.exe; that shell is not a terminal", () => {
  const app = host([[600, 500, "curl.exe"], [500, 400, "cmd.exe"], [400, 300, "codex.exe"], [300, 100, "Codex.exe"], [100, 4, "explorer.exe"]], "codex");
  assert.deepEqual([app.kind, app.terminal, app.pid], ["codex", false, 300]);
  const cli = host([[600, 500, "curl.exe"], [500, 400, "cmd.exe"], [400, 300, "codex.exe"], [300, 200, "pwsh.exe"], [200, 100, "WindowsTerminal.exe"], [100, 4, "explorer.exe"]], "codex");
  assert.deepEqual([cli.name, cli.terminal], ["终端", true]);
});

test("Windows: unknown apps use the exe name; nothing above the system processes", () => {
  assert.equal(host([[700, 600, "claude.exe"], [600, 4, "Hyperion.exe"]]).name, "Hyperion");
  assert.equal(host([[700, 4, "explorer.exe"]]), null);
});

test("links: Claude desktop, Codex, editors; none for terminals", async (t) => {
  const cli = "df3172e0-fa97-48cb-8a46-5be231bed6fe";
  const thread = "019ef456-5a7f-7d91-80eb-b1b718135c11";
  // A fake claude-code-sessions folder: <account>/<org>/local_<id>.json
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ab-claude-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "acct", "org"), { recursive: true });
  fs.writeFileSync(path.join(root, "acct", "org", "local_abc-123.json"), JSON.stringify({ sessionId: "local_abc-123", cliSessionId: cli, isArchived: false }));
  const opts = { claudeSessions: root };

  const claude = { kind: "claude", scheme: "", terminal: false };
  assert.equal(await sessionLink(claude, { id: cli, source: "claude" }, opts), "claude://code/continue?session=local_abc-123");
  assert.equal(await sessionLink(claude, { id: "00000000-0000-0000-0000-000000000000", source: "claude" }, opts), null);
  assert.equal(await sessionLink({ ...claude, terminal: true }, { id: cli, source: "claude" }, opts), null);

  const codex = { kind: "codex", scheme: "", terminal: false };
  const winRollout = `C:\\Users\\a\\.codex\\sessions\\2026\\06\\23\\rollout-2026-06-23T19-56-00-${thread}.jsonl`;
  assert.equal(await sessionLink(codex, { id: "thr_1", source: "codex", transcript: winRollout }), `codex://threads/${thread}`);
  assert.equal(await sessionLink(codex, { id: thread, source: "codex", transcript: "" }), `codex://threads/${thread}`);
  assert.equal(await sessionLink(codex, { id: "thr_1", source: "codex", transcript: "" }), null);

  const code = { kind: "", scheme: "vscode", terminal: false };
  assert.equal(await sessionLink(code, { id: cli, source: "claude" }), `vscode://anthropic.claude-code/open?session=${cli}`);
  assert.equal(await sessionLink({ ...code, scheme: "cursor" }, { id: cli, source: "claude" }), `cursor://anthropic.claude-code/open?session=${cli}`);
  assert.equal(await sessionLink({ ...code, terminal: true }, { id: cli, source: "claude" }), null);
  assert.equal(await sessionLink(code, { id: thread, source: "codex" }), null);

  assert.equal(await sessionLink({ kind: "", scheme: "", terminal: true, name: "终端" }, { id: cli, source: "claude" }), null);
  assert.equal(await sessionLink(null, { id: cli, source: "claude" }), null);
});
