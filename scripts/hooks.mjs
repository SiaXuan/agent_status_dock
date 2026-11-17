#!/usr/bin/env node
// Install / remove the hooks that feed Agent Board (the app's menu does the same for the global files).
//
//   node scripts/hooks.mjs print     [--agent claude|codex]                  show the config without touching any file
//   node scripts/hooks.mjs install   [--agent claude|codex] [--project <dir>]
//   node scripts/hooks.mjs uninstall [--agent claude|codex] [--project <dir>] remove only the entries this script added
import { loadConfig } from "../src/shared/config.js";
import { AGENTS, installHooks, ourHooks, uninstallHooks } from "../src/shared/hooks.js";

const [cmd = "print", ...rest] = process.argv.slice(2);
const opt = (name) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] || "." : null;
};
const agentName = opt("--agent") || "claude";
if (!AGENTS[agentName]) {
  console.error(`Unknown agent "${agentName}". Use claude or codex.`);
  process.exit(1);
}
const project = opt("--project");
const cfg = loadConfig();

try {
  if (cmd === "print") {
    console.log(JSON.stringify({ hooks: ourHooks(agentName, cfg) }, null, 2));
  } else if (cmd === "install") {
    const { file, backup, notes } = installHooks(agentName, cfg, project);
    if (backup) console.log(`Backup: ${backup}`);
    console.log(`Installed ${AGENTS[agentName].events.length} Agent Board hooks into ${file}`);
    for (const note of notes) console.log(`Note: ${note}`);
  } else if (cmd === "uninstall") {
    const { file, backup } = uninstallHooks(agentName, project);
    if (backup) console.log(`Backup: ${backup}`);
    console.log(`Removed Agent Board hooks from ${file}`);
  } else {
    console.error("Usage: node scripts/hooks.mjs print | install | uninstall [--agent claude|codex] [--project <dir>]");
    process.exit(1);
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
