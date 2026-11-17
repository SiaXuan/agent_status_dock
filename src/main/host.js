// Which app a session runs in (Claude desktop, a terminal, VS Code, Codex, ...), so a pet can bring that
// app, or the session itself, to the front when the next step happens there. Found once per session,
// while its first hook request is still open: the client end of that connection is the agent (or the
// curl it ran), and walking up its parent processes leads to the app the user sees.
//
// macOS: lsof + ps; the app is the outermost ancestor inside an .app bundle.
// Windows: one PowerShell call (Get-NetTCPConnection + Win32_Process); the app is the outermost ancestor
// below Explorer and the system services.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const run = (cmd, args, timeout = 1500) =>
  new Promise((resolve) => execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, out) => resolve(err ? "" : String(out))));

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
// Editors whose Claude Code extension handles <scheme>://anthropic.claude-code/open?session=<id>.
const EDITOR_SCHEMES = ["vscode", "vscode-insiders", "vscodium", "cursor", "windsurf"];

// Host: { name, path, pid?, kind, scheme, terminal }.
//   kind: "claude" (Claude desktop) | "codex" (Codex desktop) | "" (anything else)
//   scheme: the editor URL scheme when the app is VS Code or a fork, else ""
//   terminal: the agent runs in a terminal (a terminal app, or VS Code's built-in terminal) rather than
//             as the app's own session, so the app can't open it by id.
export async function hostOfPort(remotePort, source = "claude") {
  if (!Number.isInteger(remotePort)) return null;
  if (process.platform === "darwin") return hostOfPortMac(remotePort);
  if (process.platform === "win32") return hostOfPortWin(remotePort, source);
  return null;
}

// ---------- macOS ----------

async function hostOfPortMac(remotePort) {
  const out = await run("lsof", ["-nP", `-iTCP:${remotePort}`, "-sTCP:ESTABLISHED", "-Fp"]);
  const client = [...out.matchAll(/^p(\d+)$/gm)].map((m) => Number(m[1])).find((pid) => pid !== process.pid);
  if (!client) return null;
  const procs = new Map();
  for (const line of (await run("ps", ["-axo", "pid=,ppid=,tty=,comm="])).split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
    if (m) procs.set(Number(m[1]), { ppid: Number(m[2]), tty: m[3], comm: m[4] });
  }
  let app = null;
  for (let pid = client, i = 0; pid > 1 && i < 40; i++) {
    const p = procs.get(pid);
    if (!p) break;
    const m = /^(.*?\.app)\//.exec(p.comm);
    if (m) app = m[1];
    pid = p.ppid;
  }
  if (!app) return null;
  const { bundleId, schemes } = await bundleOf(app);
  return {
    name: path.basename(app, ".app"),
    path: app,
    bundleId,
    kind: bundleId === "com.anthropic.claudefordesktop" ? "claude" : bundleId === "com.openai.codex" ? "codex" : "",
    scheme: schemes.find((s) => EDITOR_SCHEMES.includes(s)) || "",
    // A process with a controlling terminal was started from a shell, not by the app itself.
    terminal: Boolean(procs.get(client)) && procs.get(client).tty !== "??",
  };
}

const bundles = new Map(); // app path -> { bundleId, schemes }

async function bundleOf(app) {
  if (bundles.has(app)) return bundles.get(app);
  const plist = path.join(app, "Contents", "Info.plist");
  const bundleId = (await run("plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", plist])).trim();
  let schemes = [];
  try {
    const types = JSON.parse((await run("plutil", ["-extract", "CFBundleURLTypes", "json", "-o", "-", plist])) || "[]");
    schemes = types.flatMap((t) => (Array.isArray(t.CFBundleURLSchemes) ? t.CFBundleURLSchemes : [])).filter((s) => typeof s === "string");
  } catch {
    // no URL schemes
  }
  const info = { bundleId, schemes };
  bundles.set(app, info);
  return info;
}

// ---------- Windows ----------

// Processes that sit above every app the user starts; the host is the last process below them.
const WIN_ROOTS = new Set([
  "explorer.exe", "svchost.exe", "services.exe", "wininit.exe", "winlogon.exe", "userinit.exe", "sihost.exe",
  "runtimebroker.exe", "smss.exe", "csrss.exe", "system",
]);
// Shells and terminals: one of these between the agent and the app means a terminal session.
const WIN_SHELLS = new Set([
  "cmd.exe", "powershell.exe", "pwsh.exe", "bash.exe", "sh.exe", "zsh.exe", "fish.exe", "nu.exe", "wsl.exe", "wslhost.exe",
  "conhost.exe", "openconsole.exe", "windowsterminal.exe", "wezterm-gui.exe", "alacritty.exe", "mintty.exe", "tabby.exe", "hyper.exe",
]);
const WIN_APPS = {
  "claude.exe": { name: "Claude", kind: "claude" },
  "codex.exe": { name: "Codex", kind: "codex" },
  "chatgpt.exe": { name: "ChatGPT", kind: "codex" },
  "code.exe": { name: "VS Code", scheme: "vscode" },
  "code - insiders.exe": { name: "VS Code Insiders", scheme: "vscode-insiders" },
  "vscodium.exe": { name: "VSCodium", scheme: "vscodium" },
  "codium.exe": { name: "VSCodium", scheme: "vscodium" },
  "cursor.exe": { name: "Cursor", scheme: "cursor" },
  "windsurf.exe": { name: "Windsurf", scheme: "windsurf" },
  "windowsterminal.exe": { name: "终端" },
  "powershell.exe": { name: "PowerShell" },
  "pwsh.exe": { name: "PowerShell" },
  "cmd.exe": { name: "命令提示符" },
};

// The client's process and every ancestor, closest first: [{ pid, name, path }].
export function processChain(procs, client) {
  const chain = [];
  const seen = new Set();
  for (let pid = client; pid > 0 && !seen.has(pid) && chain.length < 40; ) {
    const p = procs.get(pid);
    if (!p) break;
    seen.add(pid);
    chain.push({ pid, name: String(p.name || ""), path: String(p.path || "") });
    pid = p.ppid;
  }
  return chain;
}

// Picks the host app from a Windows process chain. source: "claude" | "codex".
export function windowsHost(chain, source) {
  if (!chain.length) return null;
  let hostIdx = -1;
  for (let i = 0; i < chain.length; i++) {
    if (WIN_ROOTS.has(chain[i].name.toLowerCase())) break;
    hostIdx = i;
  }
  if (hostIdx < 0) return null;
  // Where the agent itself sits: the client for Claude Code (its http hook), the codex process for
  // Codex (the client is the curl its hook ran through cmd.exe).
  let agentIdx = 0;
  if (source === "codex") {
    const i = chain.findIndex((p, k) => k > 0 && p.name.toLowerCase().startsWith("codex"));
    agentIdx = i > 0 ? i : Math.min(1, chain.length - 1);
  }
  const host = chain[hostIdx];
  const lower = host.name.toLowerCase();
  const known = WIN_APPS[lower] || {};
  const terminal = chain.slice(agentIdx + 1, hostIdx + 1).some((p) => WIN_SHELLS.has(p.name.toLowerCase()));
  return {
    name: known.name || host.name.replace(/\.exe$/i, ""),
    path: host.path,
    pid: host.pid,
    kind: known.kind || "",
    scheme: known.scheme || "",
    terminal,
  };
}

function psScript(remotePort) {
  // UTF-8 output so paths under non-ASCII user names survive.
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    `$c = Get-NetTCPConnection -LocalPort ${remotePort} -State Established | Where-Object { $_.OwningProcess -ne ${process.pid} } | Select-Object -First 1 -ExpandProperty OwningProcess`,
    "$p = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, ExecutablePath",
    "@{ client = $c; procs = @($p) } | ConvertTo-Json -Compress -Depth 3",
  ].join("\n");
}

async function hostOfPortWin(remotePort, source) {
  const encoded = Buffer.from(psScript(remotePort), "utf16le").toString("base64");
  const out = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], 8000);
  let data;
  try {
    data = JSON.parse(out.replace(/^﻿/, ""));
  } catch {
    return null;
  }
  const client = Number(data && data.client);
  if (!client) return null;
  const procs = new Map();
  for (const p of Array.isArray(data.procs) ? data.procs : []) {
    procs.set(Number(p.ProcessId), { ppid: Number(p.ParentProcessId), name: p.Name, path: p.ExecutablePath });
  }
  return windowsHost(processChain(procs, client), source);
}

// ---------- opening a session ----------

// The Claude desktop app keeps one record per Code-tab session at
// claude-code-sessions/<account>/<org>/local_<id>.json, holding the CLI session id that hooks report.
// Its own "continue session" link (claude://code/continue?session=local_<id>) takes the desktop id.
function claudeSessionsDir() {
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "Claude", "claude-code-sessions");
  }
  return path.join(os.homedir(), "Library", "Application Support", "Claude", "claude-code-sessions");
}
const DESKTOP_ID = /^local_[A-Za-z0-9-]{1,64}$/;
const desktopIds = new Map(); // CLI session id -> desktop session id

export async function claudeDesktopSession(cliId, root = claudeSessionsDir()) {
  if (desktopIds.has(cliId)) return desktopIds.get(cliId);
  const list = async (dir) => fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const account of await list(root)) {
    if (!account.isDirectory()) continue;
    for (const org of await list(path.join(root, account.name))) {
      if (!org.isDirectory()) continue;
      const dir = path.join(root, account.name, org.name);
      for (const f of await list(dir)) {
        if (!f.isFile() || !/^local_.*\.json$/.test(f.name)) continue;
        const text = await fs.readFile(path.join(dir, f.name), "utf8").catch(() => "");
        if (!text.includes(cliId)) continue;
        let rec;
        try {
          rec = JSON.parse(text);
        } catch {
          continue;
        }
        const ids = [rec.cliSessionId, rec.lastAssistantCliSessionId, ...(Array.isArray(rec.priorCliSessionIds) ? rec.priorCliSessionIds : [])];
        if (!ids.includes(cliId) || !DESKTOP_ID.test(String(rec.sessionId)) || rec.isArchived) continue;
        desktopIds.set(cliId, rec.sessionId);
        return rec.sessionId;
      }
    }
  }
  return null;
}

// A link that opens this one session inside its host app, or null when the app can't be pointed at it.
// session: { id, source, transcript } as the hooks reported them.
export async function sessionLink(host, session, { claudeSessions } = {}) {
  if (!host || host.terminal || !session || typeof session.id !== "string" || !session.id) return null;
  if (host.kind === "claude" && session.source === "claude") {
    const id = await claudeDesktopSession(session.id, claudeSessions);
    return id ? `claude://code/continue?session=${encodeURIComponent(id)}` : null;
  }
  if (host.kind === "codex" && session.source === "codex") {
    // Codex names a thread by the id at the end of its rollout file (rollout-<time>-<id>.jsonl).
    const m = new RegExp(`(${UUID})\\.jsonl$`, "i").exec(session.transcript || "");
    const id = m ? m[1] : new RegExp(`^${UUID}$`, "i").test(session.id) ? session.id : null;
    return id ? `codex://threads/${id}` : null;
  }
  if (EDITOR_SCHEMES.includes(host.scheme) && session.source === "claude" && new RegExp(`^${UUID}$`, "i").test(session.id)) {
    return `${host.scheme}://anthropic.claude-code/open?session=${session.id}`;
  }
  return null;
}

// Bring the session itself forward where the host app allows it, otherwise just the app.
// openExternal: Electron's shell.openExternal, used for links on Windows.
export async function focusSession(host, session, { openExternal } = {}) {
  if (!host) return;
  const link = await sessionLink(host, session).catch(() => null);
  if (process.platform === "darwin") {
    if (typeof host.path === "string" && host.path.endsWith(".app")) execFile("open", link ? ["-a", host.path, link] : ["-a", host.path], () => {});
    return;
  }
  if (process.platform === "win32") {
    if (link && openExternal) {
      openExternal(link).catch(() => activateWindows(host.pid));
      return;
    }
    activateWindows(host.pid);
  }
}

function activateWindows(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  const script = `(New-Object -ComObject WScript.Shell).AppActivate(${pid}) | Out-Null`;
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 5000 }, () => {});
}
