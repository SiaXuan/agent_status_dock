// Which macOS app a session runs in (Claude desktop, Terminal, VS Code, Codex, ...), so a pet can bring
// that app to the front when the next step happens there. Found once per session, while its first hook
// request is still open: the client end of that connection is the agent (or the curl it ran), and its
// outermost ancestor inside an .app bundle is the app the user sees.
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const run = (cmd, args) =>
  new Promise((resolve) => execFile(cmd, args, { timeout: 1500 }, (err, out) => resolve(err ? "" : String(out))));

// { path, name, bundleId, schemes, tty }. tty: the agent runs in a terminal inside that app (VS Code's
// terminal, a Terminal tab) rather than as the app's own session, so the app can't open it by id.
export async function hostOfPort(remotePort) {
  if (process.platform !== "darwin" || !Number.isInteger(remotePort)) return null;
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
  const tty = Boolean(procs.get(client)) && procs.get(client).tty !== "??";
  return { path: app, name: path.basename(app, ".app"), ...(await bundleOf(app)), tty };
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

// The Claude desktop app keeps one record per Code-tab session at
// claude-code-sessions/<account>/<org>/local_<id>.json, holding the CLI session id that hooks report.
// Its own "continue session" link (claude://code/continue?session=local_<id>) takes the desktop id.
const CLAUDE_SESSIONS = path.join(os.homedir(), "Library", "Application Support", "Claude", "claude-code-sessions");
const DESKTOP_ID = /^local_[A-Za-z0-9-]{1,64}$/;
const desktopIds = new Map(); // CLI session id -> desktop session id

export async function claudeDesktopSession(cliId) {
  if (desktopIds.has(cliId)) return desktopIds.get(cliId);
  const list = async (dir) => fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const account of await list(CLAUDE_SESSIONS)) {
    if (!account.isDirectory()) continue;
    for (const org of await list(path.join(CLAUDE_SESSIONS, account.name))) {
      if (!org.isDirectory()) continue;
      const dir = path.join(CLAUDE_SESSIONS, account.name, org.name);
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

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
// Editors whose Claude Code extension handles <scheme>://anthropic.claude-code/open?session=<id>.
const EDITOR_SCHEMES = ["vscode", "vscode-insiders", "vscodium", "cursor", "windsurf"];

// A link that opens this one session inside its host app, or null when the app can't be pointed at it.
// session: { id, source, transcript } as the hooks reported them.
export async function sessionLink(host, session) {
  if (!host || host.tty || !session || typeof session.id !== "string" || !session.id) return null;
  if (host.bundleId === "com.anthropic.claudefordesktop" && session.source === "claude") {
    const id = await claudeDesktopSession(session.id);
    return id ? `claude://code/continue?session=${encodeURIComponent(id)}` : null;
  }
  if (host.bundleId === "com.openai.codex" && session.source === "codex") {
    // Codex names a thread by the id at the end of its rollout file (rollout-<time>-<id>.jsonl).
    const m = new RegExp(`(${UUID})\\.jsonl$`, "i").exec(session.transcript || "");
    const id = m ? m[1] : new RegExp(`^${UUID}$`, "i").test(session.id) ? session.id : null;
    return id ? `codex://threads/${id}` : null;
  }
  const scheme = (host.schemes || []).find((s) => EDITOR_SCHEMES.includes(s));
  if (scheme && session.source === "claude" && new RegExp(`^${UUID}$`, "i").test(session.id)) {
    return `${scheme}://anthropic.claude-code/open?session=${session.id}`;
  }
  return null;
}

// Bring the session itself forward where the host app allows it, otherwise just the app.
export async function focusSession(host, session) {
  if (!host || typeof host.path !== "string" || !host.path.endsWith(".app")) return;
  const link = await sessionLink(host, session).catch(() => null);
  execFile("open", link ? ["-a", host.path, link] : ["-a", host.path], () => {});
}
