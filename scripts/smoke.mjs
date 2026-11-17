#!/usr/bin/env node
// Smoke test for a packaged build: starts the app, plays hook events at it, runs Codex's hook command the
// way Codex runs it, and keeps screenshots and the app's log under smoke/. Used by the Windows CI job.
//
//   node scripts/smoke.mjs [path to the app's executable]
//
// Without an argument it uses the unpacked build in dist/ for this platform. Stop any other Agent Board
// first: both would want the same port.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../src/shared/config.js";
import { ourHooks } from "../src/shared/hooks.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(root, "smoke");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const win = process.platform === "win32";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`);
}

function defaultExe() {
  const name = "Agent Status Dock";
  if (win) return path.join(root, "dist", "win-unpacked", `${name}.exe`);
  if (process.platform === "darwin") {
    const dir = fs.readdirSync(path.join(root, "dist")).find((d) => d.startsWith("mac"));
    return path.join(root, "dist", dir, `${name}.app`, "Contents", "MacOS", name);
  }
  return path.join(root, "dist", "linux-unpacked", "agent-board");
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(300);
  }
  return false;
}

// Runs a hook command the way Codex does: `cmd.exe /C "<command>"` on Windows, `sh -lc` elsewhere,
// with the event JSON on stdin.
function runHookCommand(event) {
  const h = ourHooks("codex", cfg).UserPromptSubmit[0].hooks[0];
  const input = JSON.stringify(event);
  return win
    ? spawnSync(process.env.COMSPEC || "cmd.exe", ["/C", `"${h.commandWindows}"`], { input, windowsVerbatimArguments: true, encoding: "utf8", timeout: 15000 })
    : spawnSync("/bin/sh", ["-lc", h.command], { input, encoding: "utf8", timeout: 15000 });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const cfg = loadConfig(); // the app reads the same ~/.agent-board/config.json
const exe = process.argv[2] || defaultExe();
check("app executable exists", fs.existsSync(exe), exe);
if (!fs.existsSync(exe)) process.exit(1);
check("port is free before start", !(await portOpen(cfg.port)), `127.0.0.1:${cfg.port}`);

const log = fs.openSync(path.join(OUT, "app.log"), "w");
const snapshot = path.join(OUT, "overlay.png");
const app = spawn(exe, ["--agent-board-debug"], {
  env: { ...process.env, AGENT_BOARD_DEBUG: "1", AGENT_BOARD_SNAPSHOT: snapshot, ELECTRON_ENABLE_LOGGING: "1" },
  stdio: ["ignore", log, log],
});
let exited = null;
app.on("exit", (code, signal) => (exited = { code, signal }));

const up = await waitFor(() => portOpen(cfg.port), 60000);
check("hook server is listening", up);
if (!up) {
  app.kill();
  finish();
}

// Keep numbered copies of the snapshots the app rewrites every 2 seconds.
let shot = 0;
const seen = new Map();
const copier = setInterval(() => {
  for (const [file, prefix] of [[snapshot, "overlay"], [snapshot.replace(/\.png$/, "-console.png"), "console"]]) {
    try {
      const m = fs.statSync(file).mtimeMs;
      if (seen.get(file) === m) continue;
      seen.set(file, m);
      fs.copyFileSync(file, path.join(OUT, `${prefix}-${String(++shot).padStart(3, "0")}.png`));
    } catch {
      // not written yet
    }
  }
}, 2500);

// 1. Claude Code: the simulator plays seven sessions through every state (about a minute and a half).
// Spawned asynchronously so the snapshot copier keeps running meanwhile.
const simLog = fs.openSync(path.join(OUT, "sim.log"), "w");
const simExit = await new Promise((resolve) => {
  const sim = spawn(process.execPath, [path.join(root, "scripts", "sim.mjs")], { stdio: ["ignore", simLog, simLog] });
  const timer = setTimeout(() => sim.kill(), 240000);
  sim.on("exit", (code) => (clearTimeout(timer), resolve(code)));
});
fs.closeSync(simLog);
check("simulator ran to the end", simExit === 0, `exit ${simExit}`);

// 2. Codex: the installed hook command itself, against the running app.
const cwd = root;
const codexEvents = [
  { session_id: "smoke-codex", hook_event_name: "SessionStart", cwd, source: "startup", transcript_path: null, model: "gpt" },
  { session_id: "smoke-codex", hook_event_name: "UserPromptSubmit", cwd, prompt: "smoke test", transcript_path: null },
  { session_id: "smoke-codex", hook_event_name: "PreToolUse", cwd, tool_name: "Bash", tool_input: { command: "rg smoke" }, transcript_path: null },
];
for (const ev of codexEvents) {
  const r = runHookCommand(ev);
  check(`codex hook command (${ev.hook_event_name}) exits 0`, r.status === 0, `exit ${r.status}${r.stderr ? " " + r.stderr.trim().slice(0, 200) : ""}`);
}
await sleep(8000); // a few more snapshots with the Codex pet busy

check("app still running after the events", exited === null, exited ? JSON.stringify(exited) : "");

// 3. Stop the app; the hook command must still succeed so Codex doesn't report failures.
clearInterval(copier);
if (win) spawnSync("taskkill", ["/pid", String(app.pid), "/t", "/f"]);
else app.kill();
await waitFor(async () => !(await portOpen(cfg.port)), 15000);
const down = runHookCommand(codexEvents[1]);
check("codex hook command exits 0 with the app stopped", down.status === 0, `exit ${down.status}`);

finish();

function finish() {
  fs.closeSync(log);
  const text = fs.readFileSync(path.join(OUT, "app.log"), "utf8");
  const lines = text.split(/\r?\n/);
  const hookLines = lines.filter((l) => l.startsWith("[hook]")).length;
  const hostLines = lines.filter((l) => / runs in /.test(l));
  // Windows GUI apps may not pass their stdout through; then the snapshots are the evidence.
  check("app log has hook events", hookLines > 0, `${hookLines} lines${hookLines ? "" : " (log may be empty on Windows)"}`);
  check("app log has codex events", lines.some((l) => l.includes("smoke-co")), "");
  for (const l of hostLines.slice(0, 10)) console.log("     " + l.trim());
  const shots = fs.readdirSync(OUT).filter((f) => /^overlay-\d+\.png$/.test(f));
  check("overlay snapshots written", shots.length > 0, `${shots.length} files`);
  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify({ platform: process.platform, exe, results, hostLines }, null, 2));
  console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
  // Log lines are best effort, so they don't fail the run on their own.
  const hard = failed.filter((r) => !r.name.startsWith("app log"));
  process.exit(hard.length ? 1 : 0);
}
