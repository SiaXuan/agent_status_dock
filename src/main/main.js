// Electron entry. One transparent, click-through overlay per display (pets can be dragged and thrown
// between them), a floating console that collapses into a translucent pill, a menu bar icon, and the
// local hook server that feeds everything.
import { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell, dialog } from "electron";
import { hooksInstalled, installHooks, uninstallHooks } from "../shared/hooks.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, CONFIG_DIR } from "../shared/config.js";
import { startHookServer } from "./server.js";
import { SessionStore } from "./sessions.js";
import { detectProject } from "./projectType.js";
import { UsageTracker } from "./usage.js";
import { focusSession, hostOfPort } from "./host.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEBUG = Boolean(process.env.AGENT_BOARD_DEBUG) || process.argv.includes("--agent-board-debug");
const UI_STATE_PATH = path.join(CONFIG_DIR, "ui-state.json");
const MINI_H = 32;
const STATE_LABEL = {
  spawn: "刚上线", idle: "待命", think: "思考中", busy: "干活中", wait: "等你回复", alert: "等你批准",
  compact: "压缩上下文", done: "完成了", sleep: "睡着了", faint: "出错了", leave: "下线", bg: "后台运行中",
};

const overlays = new Map(); // displayId -> { win, display, cursor }
let primaryId = null;
let consoleWin = null;
let tray = null;
let trayMenu = null;
let store = null;
let usage = null;
let server = null;
let quitting = false;
let ui = {};
let homes = {}; // project root -> { displayId, gx, gy }: where the user last dropped that project's pet
const liveHomes = new Map(); // sessionId -> { displayId, gx, gy } or null: where that session's pet lives now
const assign = new Map(); // sessionId -> displayId the pet is on right now
const alertAway = new Map(); // sessionId -> displayId it left to come to the cursor
const hosts = new Map(); // sessionId -> { path, name } of the app the session runs in, or null if unknown
let dragging = null; // { id, grabDx, grabDy } while a pet is being carried
let cursorDisplay = null;
let cursorDisplaySince = 0;
let consoleDragOrigin = null;
let saveTimer = null;
let trayTimer = null;
const settings = { dnd: false, hidden: false, consoleMode: "full", align: false };
let openAtLogin = false;
let trayError = ""; // shown on the tray when the hook server can't start
const hookState = { claude: false, codex: false }; // whether each agent's global settings carry our hooks

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(init);
}
// Menu bar app: closing windows must not quit.
app.on("window-all-closed", () => {});
app.on("before-quit", () => {
  quitting = true;
  flushUi();
  store?.releaseAll();
  server?.close();
  usage?.stop();
});

// ---------- persisted UI state ----------
function loadUiState() {
  try {
    return JSON.parse(fs.readFileSync(UI_STATE_PATH, "utf8"));
  } catch {
    return {};
  }
}
function flushUi() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
    fs.writeFileSync(UI_STATE_PATH, JSON.stringify(ui, null, 2));
  } catch (err) {
    console.error("[agent-board] could not save window state:", err.message);
  }
}
function saveUi(patch) {
  ui = { ...ui, ...patch };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushUi, 400);
}

// ---------- startup ----------
function init() {
  if (process.platform === "darwin") app.dock?.hide();
  const cfg = loadConfig();
  ui = loadUiState();
  delete ui.consoleVisible;
  // The packaged app starts at login unless you turn that off in the menu; it only sets this once.
  if (app.isPackaged) {
    if (!ui.loginItemSet) {
      app.setLoginItemSettings({ openAtLogin: true });
      saveUi({ loginItemSet: true });
    }
    openAtLogin = app.getLoginItemSettings().openAtLogin;
  }
  homes = ui.homes && typeof ui.homes === "object" ? ui.homes : {};
  settings.align = ui.align === true;
  // The console never starts fully hidden, so it can't get lost; at most it comes back as the pill.
  settings.consoleMode = ui.consoleMode === "full" ? "full" : ui.consoleMode === "mini" || ui.consoleMode === "hidden" ? "mini" : "full";

  store = new SessionStore({
    detect: (cwd) => detectProject(cwd, cfg.projectTypes || {}),
    waitMs: cfg.approvalWaitSec * 1000,
    log: DEBUG ? (...args) => console.log(...args) : () => {},
  });

  syncOverlays();
  createConsole();
  createTray();

  server = startHookServer({
    port: cfg.port,
    token: cfg.token,
    onEvent: (ev) => store.handle(ev),
    onPermission: (ev, ctl) => store.permission(ev, ctl),
    // Windows looks processes up through PowerShell, which takes a second or two to start.
    identifyWaitMs: process.platform === "win32" ? 3000 : 500,
    identify: (ev, remotePort) => {
      if (hosts.has(ev.session_id) && ev.hook_event_name !== "SessionStart") return null;
      hosts.set(ev.session_id, null);
      const session = { id: ev.session_id, source: ev._source, transcript: typeof ev.transcript_path === "string" ? ev.transcript_path : "" };
      return hostOfPort(remotePort, ev._source).then((h) => {
        hosts.set(ev.session_id, h && { ...h, session });
        if (DEBUG) console.log(`[agent-board] ${ev.session_id.slice(0, 8)} runs in ${h ? `${h.name} (${h.path || "?"})${h.terminal ? " in a terminal" : ""}` : "(unknown app)"}`);
      });
    },
  });
  server.on("listening", () => console.log(`[agent-board] hook server on 127.0.0.1:${cfg.port}`));
  server.on("error", (err) => {
    console.error(`[agent-board] hook server error: ${err.message}`);
    trayError = "端口被占用";
    refreshTray();
  });

  store.on("change", () => {
    broadcastState();
    scheduleTrayRefresh();
    checkAlerts();
  });

  usage = new UsageTracker();
  // Background work that ended, read from the transcripts (Claude Code queues a notification there).
  usage.on("task-done", (note) => store.backgroundDone(note.sessionId, note));
  usage.on("change", (summary) => {
    send(consoleWin, "usage", summary);
    broadcastState();
  });
  usage.start(15_000);

  wireIpc();
  setInterval(pollCursor, 33);
  setInterval(checkAlerts, 200);
  setInterval(() => store.sweep(), 30_000);
  for (const evName of ["display-metrics-changed", "display-added", "display-removed"]) screen.on(evName, () => setTimeout(syncOverlays, 300));

  // Debug aid: AGENT_BOARD_SNAPSHOT=/path/to/file.png keeps writing what the primary overlay and the console
  // render, which works even when the terminal has no screen-recording permission.
  if (process.env.AGENT_BOARD_SNAPSHOT) {
    setInterval(async () => {
      try {
        const o = overlays.get(primaryId);
        if (o) fs.writeFileSync(process.env.AGENT_BOARD_SNAPSHOT, (await o.win.webContents.capturePage()).toPNG());
        if (consoleWin && consoleWin.isVisible()) {
          fs.writeFileSync(process.env.AGENT_BOARD_SNAPSHOT.replace(/\.png$/, "") + "-console.png", (await consoleWin.webContents.capturePage()).toPNG());
        }
      } catch (err) {
        console.error("[agent-board] snapshot failed:", err.message);
      }
    }, 2000);
  }
}

function wireIpc() {
  const overlayOf = (e) => {
    for (const o of overlays.values()) if (!o.win.isDestroyed() && e.sender === o.win.webContents) return o;
    return null;
  };
  const isConsole = (e) => Boolean(consoleWin && !consoleWin.isDestroyed() && e.sender === consoleWin.webContents);
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

  ipcMain.on("renderer-ready", (e) => {
    const o = overlayOf(e);
    if (o) {
      sendWorld(o);
      send(o.win, "settings", settings);
      send(o.win, "state", snapshot());
      send(o.win, "drag", dragging);
      sendAvoid();
    } else if (isConsole(e)) {
      send(consoleWin, "settings", settings);
      send(consoleWin, "state", snapshot());
      if (usage.latest) send(consoleWin, "usage", usage.latest);
    }
  });
  ipcMain.on("set-interactive", (e, interactive) => {
    const o = overlayOf(e);
    if (o) o.win.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.on("decide", (e, msg) => {
    if (!overlayOf(e) || !msg) return;
    if (msg.decision === "allow" || msg.decision === "deny") store.decide(msg.sessionId, msg.pendingId, msg.decision);
  });
  ipcMain.on("open-project", (e, cwd) => {
    if (overlayOf(e) || isConsole(e)) openProject(cwd);
  });
  // Bring forward the app the session runs in, where its question or dialog is waiting.
  ipcMain.on("focus-host", (e, sessionId) => {
    if (!(overlayOf(e) || isConsole(e)) || typeof sessionId !== "string") return;
    const h = hosts.get(sessionId);
    if (h) focusSession(h, h.session, { openExternal: (url) => shell.openExternal(url) });
  });
  // Send a pet away by hand (from its card or its console row).
  ipcMain.on("close-session", (e, sessionId) => {
    if ((overlayOf(e) || isConsole(e)) && typeof sessionId === "string") store.close(sessionId);
  });
  ipcMain.on("focus-pet", (e, sessionId) => {
    if (!isConsole(e) || typeof sessionId !== "string") return;
    const s = store.sessions.get(sessionId);
    const o = s && overlays.get(displayFor(s));
    if (o) send(o.win, "focus-pet", sessionId);
  });

  // Console window modes and the pill's hand-rolled drag (a drag region would swallow its click).
  ipcMain.on("console-mode", (e, mode) => {
    if (isConsole(e) && (mode === "full" || mode === "mini")) setConsoleMode(mode);
  });
  ipcMain.on("console-drag", (e, msg) => {
    if (!isConsole(e) || !msg) return;
    if (msg.phase === "start") consoleDragOrigin = consoleWin.getPosition();
    else if (msg.phase === "move" && consoleDragOrigin) consoleWin.setPosition(Math.round(consoleDragOrigin[0] + num(msg.dx)), Math.round(consoleDragOrigin[1] + num(msg.dy)));
    else if (msg.phase === "end") consoleDragOrigin = null;
  });
  // The console's menu button (and a right click on the pill) opens the tray menu at that spot.
  ipcMain.on("open-menu", (e, at) => {
    if (!isConsole(e) || !tray) return;
    const x = Math.round(num(at && at.x)), y = Math.round(num(at && at.y));
    freshMenu().popup({ window: consoleWin, x, y });
  });
  ipcMain.on("console-mini-width", (e, width) => {
    if (!isConsole(e) || settings.consoleMode !== "mini") return;
    const b = consoleWin.getBounds();
    const w = clamp(Math.round(num(width)), 80, 600);
    if (w !== b.width) consoleWin.setBounds({ x: b.x + b.width - w, y: b.y, width: w, height: MINI_H });
  });

  // Dragging and throwing pets, possibly across displays.
  ipcMain.on("drag-start", (e, msg) => {
    if (!overlayOf(e) || !msg || typeof msg.id !== "string") return;
    dragging = { id: msg.id, grabDx: num(msg.grabDx), grabDy: num(msg.grabDy) };
    for (const o of overlays.values()) send(o.win, "drag", dragging);
  });
  ipcMain.on("drag-end", (e, msg) => {
    if (!overlayOf(e) || !msg || !dragging || dragging.id !== msg.id) return;
    dropPet(msg.id, num(msg.vx), num(msg.vy));
  });
  ipcMain.on("pet-handoff", (e, msg) => {
    if (!overlayOf(e) || !msg || !overlays.has(msg.to) || !store.sessions.has(msg.id)) return;
    movePet(msg.id, msg.to, "throw", { x: num(msg.gx), y: num(msg.gy) }, { vx: num(msg.vx), vy: num(msg.vy) });
  });
  ipcMain.on("pet-landed", (e, msg) => {
    if (!overlayOf(e) || !msg) return;
    const s = store.sessions.get(msg.id);
    if (!s) return;
    const point = { x: Math.round(num(msg.gx)), y: Math.round(num(msg.gy)) };
    const d = screen.getDisplayNearestPoint(point);
    homes[s.root || s.id] = { displayId: d.id, gx: point.x, gy: point.y };
    liveHomes.set(s.id, homes[s.root || s.id]);
    if (!alertAway.has(s.id)) assign.set(s.id, d.id);
    saveUi({ homes });
    broadcastState();
  });
}

// ---------- overlays, one per display ----------
function syncOverlays() {
  const displays = screen.getAllDisplays();
  const ids = new Set(displays.map((d) => d.id));
  primaryId = screen.getPrimaryDisplay().id;
  for (const [id, o] of overlays) {
    if (!ids.has(id)) {
      o.win.destroy();
      overlays.delete(id);
    }
  }
  for (const d of displays) {
    const o = overlays.get(d.id);
    if (o) {
      o.display = d;
      o.win.setBounds(d.workArea);
    } else {
      overlays.set(d.id, { win: createOverlay(d), display: d, cursor: { x: NaN, y: NaN } });
    }
  }
  for (const [sid, did] of assign) if (!ids.has(did)) assign.delete(sid);
  for (const [sid, did] of alertAway) if (!ids.has(did)) alertAway.delete(sid);
  for (const o of overlays.values()) sendWorld(o);
  if (consoleWin) consoleWin.setBounds(clampToDisplay(consoleWin.getBounds()));
  broadcastState();
  sendAvoid();
  if (DEBUG) console.log(`[agent-board] overlays on ${overlays.size} display(s)`);
}

function createOverlay(display) {
  const win = new BrowserWindow({
    ...display.workArea,
    // "panel" asks macOS for a non-activating panel so clicking a pet doesn't steal focus from your editor.
    type: process.platform === "darwin" ? "panel" : undefined,
    // Windows has no such panel; a window that can't take focus keeps the editor focused instead.
    ...(process.platform === "win32" ? { focusable: false } : {}),
    transparent: true,
    backgroundColor: "#00000000",
    frame: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: secureWebPreferences(),
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  lockDown(win);
  win.loadFile(path.join(here, "../renderer/index.html"));
  win.once("ready-to-show", () => {
    if (!settings.hidden) win.showInactive();
  });
  if (DEBUG) win.webContents.on("console-message", (e) => console.log(`[overlay ${display.id}]`, e.message));
  return win;
}

function sendWorld(o) {
  const wa = o.display.workArea;
  send(o.win, "world", {
    displayId: o.display.id,
    primary: o.display.id === primaryId,
    origin: { x: wa.x, y: wa.y },
    displays: screen.getAllDisplays().map((d) => ({ id: d.id, x: d.workArea.x, y: d.workArea.y, w: d.workArea.width, h: d.workArea.height })),
  });
}

function secureWebPreferences() {
  return { preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false };
}

function lockDown(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
}

function send(win, channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

// ---------- which display each pet lives on ----------
function displayFor(s) {
  const a = assign.get(s.id);
  if (a != null && overlays.has(a)) return a;
  const h = homeOf(s);
  const d = h && overlays.has(h.displayId) ? h.displayId : primaryId;
  assign.set(s.id, d);
  return d;
}

// Each pet has its own spot. A new session starts at the spot saved for its project, unless another live
// session of that project already stands there: two sessions in one repo must not share (and stack on)
// one spot, and dropping one of them must not pull the other along.
function homeOf(s) {
  if (!liveHomes.has(s.id)) {
    const key = s.root || s.id;
    const h = homes[key];
    const same = (o) => o && h && o.displayId === h.displayId && o.gx === h.gx && o.gy === h.gy;
    const taken = h && [...store.sessions.values()].some((o) => o.id !== s.id && (o.root || o.id) === key && same(liveHomes.get(o.id)));
    liveHomes.set(s.id, h && !taken ? h : null);
  }
  return liveHomes.get(s.id);
}

function snapshot() {
  for (const id of liveHomes.keys()) if (!store.sessions.has(id)) liveHomes.delete(id);
  return store.snapshot().map((s) => {
    const display = displayFor(s);
    const h = homeOf(s);
    // How full the session's context window is (0..1), so the pet's belly can grow with it.
    const u = usage && usage.latest && usage.latest.sessions[s.id];
    const ctx = u ? Math.min(1, u.context / (u.window || 1_000_000)) : null;
    const host = hosts.get(s.id);
    return { ...s, ctx, display, host: host ? host.name : "", home: h && h.displayId === display ? { gx: h.gx, gy: h.gy } : null };
  });
}

function broadcastState() {
  if (!store) return;
  const snap = snapshot();
  for (const o of overlays.values()) send(o.win, "state", snap);
  send(consoleWin, "state", snap);
}

// Put a pet on another display. `at` is a global point (feet); without it the pet runs in from the
// edge that faces the display it came from.
function movePet(id, toId, mode, at, vel) {
  const to = overlays.get(toId);
  if (!to) return;
  const fromId = assign.get(id);
  assign.set(id, toId);
  const wa = to.display.workArea;
  let x, y;
  if (at) {
    x = at.x - wa.x;
    y = at.y - wa.y;
  } else {
    const from = overlays.get(fromId);
    const fa = from ? from.display.workArea : wa;
    const cx = fa.x + fa.width / 2, cy = fa.y + fa.height / 2;
    x = clamp(cx, wa.x + 60, wa.x + wa.width - 60) - wa.x;
    y = clamp(cy, wa.y + 140, wa.y + wa.height - 10) - wa.y;
  }
  send(to.win, "pet-arrive", { id, x, y, vx: vel ? clamp(vel.vx, -3000, 3000) : 0, vy: vel ? clamp(vel.vy, -3000, 3000) : 0, mode });
  broadcastState();
}

function dropPet(id, vx, vy) {
  const grab = dragging && dragging.id === id ? dragging : { grabDx: 0, grabDy: 0 };
  dragging = null;
  for (const o of overlays.values()) send(o.win, "drag", null);
  if (!store.sessions.has(id)) return;
  const cur = screen.getCursorScreenPoint();
  const feet = { x: cur.x + grab.grabDx, y: cur.y + grab.grabDy };
  const d = screen.getDisplayNearestPoint(feet);
  const wa = d.workArea;
  const at = { x: clamp(feet.x, wa.x + 40, wa.x + wa.width - 40), y: clamp(feet.y, wa.y + 110, wa.y + wa.height - 6) };
  alertAway.delete(id);
  movePet(id, d.id, "throw", at, { vx, vy });
}

// A pet waiting for approval follows the cursor to whichever display you're on, and goes home after.
function checkAlerts() {
  if (!store) return;
  const cur = screen.getCursorScreenPoint();
  const cd = screen.getDisplayNearestPoint(cur).id;
  if (cd !== cursorDisplay) {
    cursorDisplay = cd;
    cursorDisplaySince = Date.now();
  }
  for (const s of store.sessions.values()) {
    if (dragging && dragging.id === s.id) continue;
    const d = displayFor(s);
    // Approvals and questions both block the agent until you act, so both come to the cursor.
    if ((s.state === "alert" || (s.state === "wait" && s.pending && s.pending.kind)) && !settings.dnd) {
      if (d !== cd && Date.now() - cursorDisplaySince > 400 && overlays.has(cd)) {
        if (!alertAway.has(s.id)) alertAway.set(s.id, d);
        movePet(s.id, cd, "run-in");
      }
    } else if (alertAway.has(s.id)) {
      const home = alertAway.get(s.id);
      alertAway.delete(s.id);
      if (home !== d && overlays.has(home)) movePet(s.id, home, "run-in");
    }
  }
}

function pollCursor() {
  const p = screen.getCursorScreenPoint();
  for (const o of overlays.values()) {
    const wa = o.display.workArea;
    const x = p.x - wa.x, y = p.y - wa.y;
    if (x === o.cursor.x && y === o.cursor.y) continue;
    o.cursor = { x, y };
    send(o.win, "cursor", o.cursor);
  }
}

function resetHomes() {
  homes = {};
  liveHomes.clear();
  assign.clear();
  alertAway.clear();
  saveUi({ homes });
  for (const o of overlays.values()) send(o.win, "reset-homes", null);
  broadcastState();
}

// ---------- console window: full panel, translucent pill, or hidden ----------
function defaultConsoleBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = 340;
  const height = Math.min(480, wa.height - 40);
  return { x: wa.x + wa.width - width - 16, y: wa.y + 16, width, height };
}

function onSomeDisplay(b) {
  return screen.getAllDisplays().some(({ workArea: w }) => b.x < w.x + w.width - 40 && b.x + b.width > w.x + 40 && b.y >= w.y - 10 && b.y < w.y + w.height - 30);
}

function clampToDisplay(b) {
  const wa = screen.getDisplayNearestPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + 10) }).workArea;
  return {
    x: Math.round(clamp(b.x, wa.x, wa.x + wa.width - b.width)),
    y: Math.round(clamp(b.y, wa.y, wa.y + wa.height - b.height)),
    width: b.width,
    height: b.height,
  };
}

function fullBounds() {
  const b = ui.consoleBounds;
  return b && typeof b.x === "number" && b.height > MINI_H + 40 && onSomeDisplay(b) ? b : defaultConsoleBounds();
}

function miniBounds() {
  const b = ui.miniBounds;
  if (b && typeof b.x === "number" && onSomeDisplay(b)) return { ...b, height: MINI_H };
  const f = fullBounds();
  return { x: f.x + f.width - 220, y: f.y, width: 220, height: MINI_H };
}

function createConsole() {
  const mini = settings.consoleMode === "mini";
  consoleWin = new BrowserWindow({
    ...(mini ? miniBounds() : fullBounds()),
    minWidth: mini ? 80 : 280,
    minHeight: mini ? MINI_H : 220,
    title: "Agent 控制台",
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: true,
    resizable: !mini,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: secureWebPreferences(),
  });
  consoleWin.setAlwaysOnTop(true, "floating");
  consoleWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  lockDown(consoleWin);
  consoleWin.loadFile(path.join(here, "../renderer/console.html"));
  consoleWin.once("ready-to-show", () => {
    if (settings.consoleMode !== "hidden") consoleWin.showInactive();
    sendAvoid();
  });
  // Closing (e.g. Cmd+W) only folds it into the pill.
  consoleWin.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      setConsoleMode("mini");
    }
  });
  const remember = () => {
    sendAvoid();
    if (settings.consoleMode === "full") saveUi({ consoleBounds: consoleWin.getBounds() });
    else if (settings.consoleMode === "mini") saveUi({ miniBounds: consoleWin.getBounds() });
  };
  consoleWin.on("move", remember);
  consoleWin.on("resize", remember);
  if (DEBUG) consoleWin.webContents.on("console-message", (e) => console.log("[console]", e.message));
}

function setConsoleMode(mode) {
  if (!consoleWin || consoleWin.isDestroyed()) return;
  const prev = settings.consoleMode;
  if (prev === "full") saveUi({ consoleBounds: consoleWin.getBounds() });
  settings.consoleMode = mode;
  saveUi({ consoleMode: mode });
  if (mode === "hidden") {
    consoleWin.hide();
  } else if (mode === "mini") {
    // Fold toward the panel's top-right corner, where the pill then stays.
    const f = consoleWin.getBounds();
    const w = (ui.miniBounds && ui.miniBounds.width) || 220;
    const b = prev === "full" ? clampToDisplay({ x: f.x + f.width - w, y: f.y, width: w, height: MINI_H }) : miniBounds();
    consoleWin.setResizable(false);
    consoleWin.setMinimumSize(80, MINI_H);
    consoleWin.setBounds(b);
    saveUi({ miniBounds: b });
    consoleWin.showInactive();
  } else {
    const fb = fullBounds();
    let b = fb;
    if (prev === "mini") {
      // Unfold from the pill, keeping its top-right corner in place.
      const m = consoleWin.getBounds();
      b = clampToDisplay({ x: m.x + m.width - fb.width, y: m.y, width: fb.width, height: fb.height });
    }
    consoleWin.setBounds(b);
    consoleWin.setMinimumSize(280, 220);
    consoleWin.setResizable(true);
    saveUi({ consoleBounds: b });
    consoleWin.showInactive();
  }
  send(consoleWin, "settings", settings);
  sendAvoid();
  refreshTray();
}

// Tell every overlay where the console sits (in its own coordinates) so pets don't wander underneath.
function sendAvoid() {
  const visible = consoleWin && !consoleWin.isDestroyed() && settings.consoleMode !== "hidden";
  const c = visible ? consoleWin.getBounds() : null;
  for (const o of overlays.values()) {
    const wa = o.display.workArea;
    send(o.win, "avoid", c ? { x: c.x - wa.x, y: c.y - wa.y, w: c.width, h: c.height } : null);
  }
}

function openProject(cwd) {
  if (typeof cwd !== "string" || !path.isAbsolute(cwd)) return;
  // vscode://file/<path>: "/Users/..." on macOS, "/C:/Users/..." on Windows.
  const p = cwd.replace(/\\/g, "/");
  shell.openExternal("vscode://file" + encodeURI(p.startsWith("/") ? p : "/" + p)).catch(() => shell.openPath(cwd));
}

// ---------- menu bar ----------
// A tiny blob-with-ears icon, drawn in code so the repo needs no image assets. On macOS it is a
// template (the system tints it to match the menu bar); the Windows taskbar may be light or dark, so
// there it is a blue blob with white eyes.
function trayIcon() {
  const size = 36;
  const template = process.platform === "darwin";
  const buf = Buffer.alloc(size * size * 4); // BGRA
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const bx = (x - 17.5) / 13;
      const by = (y - 21) / 11.5;
      let on = bx * bx + by * by <= 1;
      const ear = (cx) => y >= 6 && y <= 13 && Math.abs(x - cx) <= (y - 6) * 0.55;
      if (ear(9) || ear(26)) on = true;
      const eye = (cx) => (x - cx) ** 2 + (y - 20) ** 2 <= 5;
      const isEye = eye(12.5) || eye(22.5);
      const i = (y * size + x) * 4;
      if (template) {
        if (on && !isEye) buf[i + 3] = 255; // eyes are holes
      } else if (isEye) {
        buf.fill(255, i, i + 4); // white
      } else if (on) {
        buf.set([0xe0, 0x9f, 0x4a, 0xff], i); // #4A9FE0
      }
    }
  }
  const img = nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
  if (template) img.setTemplateImage(true);
  return img;
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("Agent Board");
  // Left click toggles the console; the menu lives on right click.
  tray.on("click", () => setConsoleMode(settings.consoleMode === "full" ? "mini" : "full"));
  tray.on("right-click", () => tray.popUpContextMenu(freshMenu()));
  refreshTray();
}

// The tray menu with up-to-date checkmarks; the user may have changed login items or hooks elsewhere.
// Also opened from the console, since the tray icon can end up hidden (behind the notch on a full menu bar).
function freshMenu() {
  if (app.isPackaged) openAtLogin = app.getLoginItemSettings().openAtLogin;
  for (const agent of Object.keys(hookState)) hookState[agent] = hooksInstalled(agent);
  refreshTray();
  return trayMenu;
}

// Adds or removes Agent Board's hooks in the agent's global settings (same as `pnpm hooks:install`).
function setHooks(agent, on) {
  try {
    if (on) installHooks(agent, loadConfig());
    else uninstallHooks(agent);
  } catch (err) {
    dialog.showErrorBox(on ? "接入失败" : "断开失败", err.message);
  }
  hookState[agent] = hooksInstalled(agent);
  refreshTray();
}

function scheduleTrayRefresh() {
  if (trayTimer) return;
  trayTimer = setTimeout(() => {
    trayTimer = null;
    refreshTray();
  }, 250);
}

function refreshTray() {
  if (!tray) return;
  const list = store ? store.snapshot() : [];
  const attention = list.filter((s) => s.state === "alert" || s.state === "wait").length;
  // macOS shows the title next to the icon; Windows has no tray title, so the tooltip carries it too.
  const note = trayError || (attention ? `${attention} 个等你处理` : "");
  tray.setTitle(trayError ? ` ${trayError}` : attention ? ` ${attention}` : "");
  tray.setToolTip(note ? `Agent Board · ${note}` : "Agent Board");
  const sessionItems = list.length
    ? list.map((s) => ({
        label: `${s.state === "alert" ? "❗" : s.state === "wait" ? "❓" : "•"} ${s.project} — ${STATE_LABEL[s.state] || s.state}`,
        click: () => openProject(s.cwd),
      }))
    : [{ label: "还没有 agent 会话", enabled: false }];
  const cfg = loadConfig();
  const mode = settings.consoleMode;
  trayMenu = Menu.buildFromTemplate([
    { label: `Agent Board · ${list.length} 个会话`, enabled: false },
    ...sessionItems,
    { type: "separator" },
    { label: "展开控制台", type: "radio", checked: mode === "full", click: () => setConsoleMode("full") },
    { label: "收成小条", type: "radio", checked: mode === "mini", click: () => setConsoleMode("mini") },
    { label: "隐藏控制台", type: "radio", checked: mode === "hidden", click: () => setConsoleMode("hidden") },
    { type: "separator" },
    {
      label: "勿扰模式",
      type: "checkbox",
      checked: settings.dnd,
      click: (item) => {
        settings.dnd = item.checked;
        store.dnd = item.checked;
        for (const o of overlays.values()) send(o.win, "settings", settings);
        send(consoleWin, "settings", settings);
      },
    },
    {
      label: "隐藏桌宠",
      type: "checkbox",
      checked: settings.hidden,
      click: (item) => {
        settings.hidden = item.checked;
        for (const o of overlays.values()) {
          if (settings.hidden) o.win.hide();
          else o.win.showInactive();
        }
      },
    },
    {
      label: "靠右排队",
      type: "checkbox",
      checked: settings.align,
      click: (item) => {
        settings.align = item.checked;
        saveUi({ align: settings.align });
        for (const o of overlays.values()) send(o.win, "settings", settings);
      },
    },
    { label: "桌宠回到默认位置", click: resetHomes },
    { type: "separator" },
    { label: "接入 Claude Code", type: "checkbox", checked: hookState.claude, click: (item) => setHooks("claude", item.checked) },
    { label: "接入 Codex", type: "checkbox", checked: hookState.codex, click: (item) => setHooks("codex", item.checked) },
    // Only the packaged app can be a login item; under `pnpm start` it would register Electron itself.
    ...(app.isPackaged
      ? [{
          label: "开机自动启动",
          type: "checkbox",
          checked: openAtLogin,
          click: (item) => {
            app.setLoginItemSettings({ openAtLogin: item.checked });
            openAtLogin = app.getLoginItemSettings().openAtLogin;
          },
        }]
      : []),
    { label: `Hook 地址 127.0.0.1:${cfg.port}`, enabled: false },
    { label: "打开配置文件夹", click: () => shell.openPath(CONFIG_DIR) },
    { label: "退出", click: () => app.quit() },
  ]);
}
