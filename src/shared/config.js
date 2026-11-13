// Shared config for the Electron app and the helper scripts.
// Lives in ~/.agent-board/config.json; the token keeps random local processes from posting to the hook URL.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

export const CONFIG_DIR = path.join(os.homedir(), ".agent-board");
export const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

const DEFAULTS = {
  port: 47321,
  // How long a PermissionRequest waits for a decision on the pet before the native dialog takes over.
  approvalWaitSec: 45,
  // Optional manual overrides: { "/abs/project/root": "fe" | "be" | "da" | "ops" | "mo" | "doc" | "misc" }
  projectTypes: {},
};

export function loadConfig() {
  let cfg = {};
  try {
    cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  } catch {
    cfg = {};
  }
  let changed = false;
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (cfg[key] === undefined) {
      cfg[key] = value;
      changed = true;
    }
  }
  if (typeof cfg.token !== "string" || !/^[0-9a-f]{32}$/.test(cfg.token)) {
    cfg.token = crypto.randomBytes(16).toString("hex");
    changed = true;
  }
  if (changed) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  }
  return cfg;
}

export function hookUrl(cfg, source = "claude") {
  return `http://127.0.0.1:${cfg.port}/hook/${source}/${cfg.token}`;
}
