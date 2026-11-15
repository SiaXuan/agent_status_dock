#!/usr/bin/env node
// Install / remove the hooks that feed Agent Board.
//
//   node scripts/hooks.mjs print     [--agent claude|codex]                  show the config without touching any file
//   node scripts/hooks.mjs install   [--agent claude|codex] [--project <dir>]
//   node scripts/hooks.mjs uninstall [--agent claude|codex] [--project <dir>] remove only the entries this script added
//
// Claude Code (default): "http" hooks merged into ~/.claude/settings.json (or <dir>/.claude/settings.local.json).
// Codex: "command" hooks (Codex has no http hooks) that pipe the event to the same server with curl,
// merged into ~/.codex/hooks.json (or <dir>/.codex/hooks.json).
//
// Existing hooks are kept. A timestamped backup is written next to the file before every change.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, hookUrl } from "../src/shared/config.js";

const AGENTS = {
  claude: {
    events: [
      "SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure",
      "PermissionRequest", "Notification", "Stop", "StopFailure", "SubagentStart", "SubagentStop", "PreCompact", "PostCompact",
    ],
    file: (dir) => (dir ? path.join(dir, ".claude", "settings.local.json") : path.join(os.homedir(), ".claude", "settings.json")),
    handler: (url, timeout) => ({ type: "http", url, timeout }),
    isOurs: (h) => h && h.type === "http" && typeof h.url === "string" && h.url.startsWith("http://127.0.0.1:") && h.url.includes("/hook/claude/"),
  },
  codex: {
    events: [
      "SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest",
      "Stop", "Interrupt", "SubagentStart", "SubagentStop", "PreCompact", "PostCompact",
    ],
    file: (dir) => path.join(dir || os.homedir(), ".codex", "hooks.json"),
    // `|| true`: when Agent Board is not running the hook just does nothing.
    handler: (url, timeout) => ({
      type: "command",
      command: `curl -s -m ${Math.max(1, timeout - 1)} -X POST -H 'Content-Type: application/json' --data-binary @- '${url}' || true`,
      timeout,
    }),
    isOurs: (h) => h && h.type === "command" && typeof h.command === "string" && h.command.includes("http://127.0.0.1:") && h.command.includes("/hook/codex/"),
  },
};

const [cmd = "print", ...rest] = process.argv.slice(2);
const opt = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] || "." : null;
};
const agentName = opt("--agent") || "claude";
const agent = AGENTS[agentName];
if (!agent) {
  console.error(`Unknown agent "${agentName}". Use claude or codex.`);
  process.exit(1);
}
const project = opt("--project");
const target = agent.file(project ? path.resolve(project) : null);

const cfg = loadConfig();
const url = hookUrl(cfg, agentName);

function ourHooks() {
  const hooks = {};
  for (const ev of agent.events) {
    // PermissionRequest is held open while you decide on the pet; everything else must answer fast.
    // Codex caps SessionEnd and Interrupt hooks at 3 seconds.
    const timeout = ev === "PermissionRequest" ? cfg.approvalWaitSec + 15 : ev === "SessionEnd" || ev === "Interrupt" ? 3 : 5;
    hooks[ev] = [{ hooks: [agent.handler(url, timeout)] }];
  }
  return hooks;
}

function strip(settings) {
  if (!settings.hooks || typeof settings.hooks !== "object") return;
  for (const ev of Object.keys(settings.hooks)) {
    const blocks = Array.isArray(settings.hooks[ev]) ? settings.hooks[ev] : [];
    settings.hooks[ev] = blocks
      .map((b) => ({ ...b, hooks: (b.hooks || []).filter((h) => !agent.isOurs(h)) }))
      .filter((b) => b.hooks.length);
    if (!settings.hooks[ev].length) delete settings.hooks[ev];
  }
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
}

function readSettings() {
  if (!fs.existsSync(target)) return {};
  const text = fs.readFileSync(target, "utf8");
  try {
    return JSON.parse(text);
  } catch (err) {
    console.error(`Could not parse ${target}: ${err.message}. Fix it by hand first; nothing was changed.`);
    process.exit(1);
  }
}

function writeSettings(settings) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) {
    const backup = `${target}.agent-board-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.copyFileSync(target, backup);
    console.log(`Backup: ${backup}`);
  }
  fs.writeFileSync(target, JSON.stringify(settings, null, 2) + "\n");
}

if (cmd === "print") {
  console.log(JSON.stringify({ hooks: ourHooks() }, null, 2));
} else if (cmd === "install") {
  const settings = readSettings();
  strip(settings);
  settings.hooks = settings.hooks || {};
  for (const [ev, blocks] of Object.entries(ourHooks())) settings.hooks[ev] = [...(settings.hooks[ev] || []), ...blocks];
  writeSettings(settings);
  console.log(`Installed ${agent.events.length} Agent Board hooks into ${target}`);
  if (agentName === "claude" && settings.allowedHttpHookUrls) {
    console.log(`Note: allowedHttpHookUrls is set; add http://127.0.0.1:${cfg.port}/* to it or the hooks will be skipped.`);
  }
  if (agentName === "codex") {
    console.log("Codex runs new hooks only after you trust them: open Codex, type /hooks, review and trust the Agent Board entries.");
  }
} else if (cmd === "uninstall") {
  const settings = readSettings();
  strip(settings);
  writeSettings(settings);
  console.log(`Removed Agent Board hooks from ${target}`);
} else {
  console.error("Usage: node scripts/hooks.mjs print | install | uninstall [--agent claude|codex] [--project <dir>]");
  process.exit(1);
}
