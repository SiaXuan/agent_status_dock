// Install / remove the hooks that feed Agent Board. Used by scripts/hooks.mjs and the app's menu.
//
// Claude Code: "http" hooks merged into ~/.claude/settings.json (or <dir>/.claude/settings.local.json).
// Codex: "command" hooks (Codex has no http hooks) that pipe the event to the same server with curl,
// merged into ~/.codex/hooks.json (or <dir>/.codex/hooks.json).
//
// Existing hooks are kept. A timestamped backup is written next to the file before every change.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hookUrl } from "./config.js";

export const AGENTS = {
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
    // `|| true` / `|| exit /b 0`: when Agent Board is not running the hook just does nothing.
    // Codex runs `command` with the user's shell (sh -lc) and, on Windows, `commandWindows` with
    // cmd.exe /C, where curl.exe ships with Windows 10 and later.
    handler: (url, timeout) => ({
      type: "command",
      command: `curl -s -m ${Math.max(1, timeout - 1)} -X POST -H 'Content-Type: application/json' --data-binary @- '${url}' || true`,
      commandWindows: `curl.exe -s -m ${Math.max(1, timeout - 1)} -X POST -H "Content-Type: application/json" --data-binary @- "${url}" || exit /b 0`,
      timeout,
    }),
    isOurs: (h) => h && h.type === "command" && typeof h.command === "string" && h.command.includes("http://127.0.0.1:") && h.command.includes("/hook/codex/"),
  },
};

function agentOf(name) {
  const agent = AGENTS[name];
  if (!agent) throw new Error(`Unknown agent "${name}". Use claude or codex.`);
  return agent;
}

// The settings file the hooks go into: global, or one project's when dir is given.
export function hooksFile(agentName, dir = null) {
  return agentOf(agentName).file(dir ? path.resolve(dir) : null);
}

// The hooks block Agent Board adds for this agent, pointing at this config's port and token.
export function ourHooks(agentName, cfg) {
  const agent = agentOf(agentName);
  const url = hookUrl(cfg, agentName);
  const hooks = {};
  for (const ev of agent.events) {
    // PermissionRequest is held open while you decide on the pet; everything else must answer fast.
    // Codex caps SessionEnd and Interrupt hooks at 3 seconds.
    const timeout = ev === "PermissionRequest" ? cfg.approvalWaitSec + 15 : ev === "SessionEnd" || ev === "Interrupt" ? 3 : 5;
    hooks[ev] = [{ hooks: [agent.handler(url, timeout)] }];
  }
  return hooks;
}

function read(file) {
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, "utf8");
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Could not parse ${file}: ${err.message}. Fix it by hand first; nothing was changed.`);
  }
}

function write(file, settings) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let backup = null;
  if (fs.existsSync(file)) {
    backup = `${file}.agent-board-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.copyFileSync(file, backup);
  }
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  return backup;
}

function strip(agent, settings) {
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

// True when the settings file has at least one of Agent Board's hooks. Never throws.
export function hooksInstalled(agentName, dir = null) {
  try {
    const agent = agentOf(agentName);
    const settings = read(hooksFile(agentName, dir));
    return Object.values(settings.hooks || {}).some((blocks) =>
      (Array.isArray(blocks) ? blocks : []).some((b) => (b.hooks || []).some((h) => agent.isOurs(h))),
    );
  } catch {
    return false;
  }
}

// Replaces any earlier Agent Board hooks with the current ones. Returns { file, backup, notes }.
export function installHooks(agentName, cfg, dir = null) {
  const agent = agentOf(agentName);
  const file = hooksFile(agentName, dir);
  const settings = read(file);
  strip(agent, settings);
  settings.hooks = settings.hooks || {};
  for (const [ev, blocks] of Object.entries(ourHooks(agentName, cfg))) settings.hooks[ev] = [...(settings.hooks[ev] || []), ...blocks];
  const backup = write(file, settings);
  const notes = [];
  if (agentName === "claude" && settings.allowedHttpHookUrls) {
    notes.push(`allowedHttpHookUrls is set; add http://127.0.0.1:${cfg.port}/* to it or the hooks will be skipped.`);
  }
  if (agentName === "codex") {
    notes.push("Codex runs new hooks only after you trust them: open Codex, type /hooks, review and trust the Agent Board entries.");
  }
  return { file, backup, notes };
}

// Removes only the entries Agent Board added. Returns { file, backup }.
export function uninstallHooks(agentName, dir = null) {
  const agent = agentOf(agentName);
  const file = hooksFile(agentName, dir);
  if (!fs.existsSync(file)) return { file, backup: null };
  const settings = read(file);
  strip(agent, settings);
  return { file, backup: write(file, settings) };
}
