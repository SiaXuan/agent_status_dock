#!/usr/bin/env node
// Install / remove the Claude Code "http" hooks that feed Agent Board.
//
//   node scripts/hooks.mjs print                       show the JSON without touching any file
//   node scripts/hooks.mjs install [--project <dir>]   merge into ~/.claude/settings.json (or <dir>/.claude/settings.local.json)
//   node scripts/hooks.mjs uninstall [--project <dir>] remove only the entries this script added
//
// Existing hooks are kept. A timestamped backup is written next to the settings file before every change.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig, hookUrl } from "../src/shared/config.js";

const EVENTS = [
  "SessionStart", "SessionEnd", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure",
  "PermissionRequest", "Notification", "Stop", "StopFailure", "SubagentStart", "SubagentStop", "PreCompact", "PostCompact",
];

const [cmd = "print", ...rest] = process.argv.slice(2);
const projIdx = rest.indexOf("--project");
const target =
  projIdx >= 0
    ? path.join(path.resolve(rest[projIdx + 1] || "."), ".claude", "settings.local.json")
    : path.join(os.homedir(), ".claude", "settings.json");

const cfg = loadConfig();
const url = hookUrl(cfg, "claude");

const isOurs = (h) =>
  h && h.type === "http" && typeof h.url === "string" && h.url.startsWith("http://127.0.0.1:") && h.url.includes("/hook/claude/");

function ourHooks() {
  const hooks = {};
  for (const ev of EVENTS) {
    // PermissionRequest is held open while you decide on the pet; everything else must answer fast.
    const timeout = ev === "PermissionRequest" ? cfg.approvalWaitSec + 15 : 5;
    hooks[ev] = [{ hooks: [{ type: "http", url, timeout }] }];
  }
  return hooks;
}

function strip(settings) {
  if (!settings.hooks || typeof settings.hooks !== "object") return;
  for (const ev of Object.keys(settings.hooks)) {
    const blocks = Array.isArray(settings.hooks[ev]) ? settings.hooks[ev] : [];
    settings.hooks[ev] = blocks
      .map((b) => ({ ...b, hooks: (b.hooks || []).filter((h) => !isOurs(h)) }))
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
  console.log(`Installed ${EVENTS.length} Agent Board hooks into ${target}`);
  if (settings.allowedHttpHookUrls) {
    console.log(`Note: allowedHttpHookUrls is set; add http://127.0.0.1:${cfg.port}/* to it or the hooks will be skipped.`);
  }
} else if (cmd === "uninstall") {
  const settings = readSettings();
  strip(settings);
  writeSettings(settings);
  console.log(`Removed Agent Board hooks from ${target}`);
} else {
  console.error("Usage: node scripts/hooks.mjs print | install [--project <dir>] | uninstall [--project <dir>]");
  process.exit(1);
}
