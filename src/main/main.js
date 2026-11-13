// Electron entry: a transparent, click-through overlay over the primary display's work area,
// a menu bar icon, and the local hook server that feeds session state to the pets.
import { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, CONFIG_DIR } from "../shared/config.js";
import { startHookServer } from "./server.js";
import { SessionStore } from "./sessions.js";
import { detectProject } from "./projectType.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEBUG = Boolean(process.env.AGENT_BOARD_DEBUG);
const STATE_LABEL = {
  spawn: "刚上线", idle: "待命", think: "思考中", busy: "干活中", wait: "等你回复", alert: "等你批准",
  compact: "压缩上下文", done: "完成了", sleep: "睡着了", faint: "出错了", leave: "下线",
};

let overlay = null;
let tray = null;
let store = null;
let server = null;
let lastCursor = { x: NaN, y: NaN };
let trayTimer = null;
const settings = { dnd: false, hidden: false };

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(init);
}
// Menu bar app: closing windows must not quit.
app.on("window-all-closed", () => {});
app.on("before-quit", () => {
  store?.releaseAll();
  server?.close();
});

function init() {
  if (process.platform === "darwin") app.dock?.hide();
  const cfg = loadConfig();
  store = new SessionStore({
    detect: (cwd) => detectProject(cwd, cfg.projectTypes || {}),
    waitMs: cfg.approvalWaitSec * 1000,
    log: DEBUG ? (...args) => console.log(...args) : () => {},
  });

  createOverlay();
  createTray();

  server = startHookServer({
    port: cfg.port,
    token: cfg.token,
    onEvent: (ev) => store.handle(ev),
    onPermission: (ev, ctl) => store.permission(ev, ctl),
  });
  server.on("listening", () => console.log(`[agent-board] hook server on 127.0.0.1:${cfg.port}`));
  server.on("error", (err) => {
    console.error(`[agent-board] hook server error: ${err.message}`);
    tray?.setTitle(" 端口被占用");
  });

  store.on("change", () => {
    send("state", store.snapshot());
    scheduleTrayRefresh();
  });

  const fromOverlay = (e) => overlay && e.sender === overlay.webContents;
  ipcMain.on("renderer-ready", (e) => {
    if (!fromOverlay(e)) return;
    send("settings", settings);
    send("state", store.snapshot());
  });
  ipcMain.on("set-interactive", (e, interactive) => {
    if (fromOverlay(e)) overlay.setIgnoreMouseEvents(!interactive, { forward: true });
  });
  ipcMain.on("decide", (e, msg) => {
    if (!fromOverlay(e) || !msg) return;
    if (msg.decision === "allow" || msg.decision === "deny") store.decide(msg.sessionId, msg.pendingId, msg.decision);
  });
  ipcMain.on("open-project", (e, cwd) => {
    if (fromOverlay(e)) openProject(cwd);
  });

  setInterval(pollCursor, 33);
  setInterval(() => store.sweep(), 30_000);
  // Debug aid: AGENT_BOARD_SNAPSHOT=/path/to/file.png keeps writing what the overlay renders,
  // which works even when the terminal has no screen-recording permission.
  if (process.env.AGENT_BOARD_SNAPSHOT) {
    setInterval(async () => {
      try {
        const img = await overlay.webContents.capturePage();
        fs.writeFileSync(process.env.AGENT_BOARD_SNAPSHOT, img.toPNG());
      } catch (err) {
        console.error("[agent-board] snapshot failed:", err.message);
      }
    }, 2000);
  }
  for (const evName of ["display-metrics-changed", "display-added", "display-removed"]) screen.on(evName, fitOverlay);
}

function createOverlay() {
  const area = screen.getPrimaryDisplay().workArea;
  overlay = new BrowserWindow({
    ...area,
    // "panel" makes it a non-activating panel on macOS: clicking a pet won't steal focus from your editor.
    type: process.platform === "darwin" ? "panel" : undefined,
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
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  overlay.webContents.on("will-navigate", (e) => e.preventDefault());
  overlay.loadFile(path.join(here, "../renderer/index.html"));
  overlay.once("ready-to-show", () => {
    if (!settings.hidden) overlay.showInactive();
  });
  if (DEBUG) overlay.webContents.on("console-message", (e) => console.log("[renderer]", e.message));
}

function fitOverlay() {
  if (!overlay || overlay.isDestroyed()) return;
  overlay.setBounds(screen.getPrimaryDisplay().workArea);
}

function send(channel, data) {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send(channel, data);
}

function pollCursor() {
  if (!overlay || overlay.isDestroyed()) return;
  const p = screen.getCursorScreenPoint();
  const b = overlay.getBounds();
  const x = p.x - b.x;
  const y = p.y - b.y;
  if (x === lastCursor.x && y === lastCursor.y) return;
  lastCursor = { x, y };
  send("cursor", lastCursor);
}

function openProject(cwd) {
  if (typeof cwd !== "string" || !path.isAbsolute(cwd)) return;
  shell.openExternal("vscode://file" + encodeURI(cwd)).catch(() => shell.openPath(cwd));
}

// A tiny blob-with-ears template icon, drawn in code so the repo needs no image assets.
function trayIcon() {
  const size = 36;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const bx = (x - 17.5) / 13;
      const by = (y - 21) / 11.5;
      let on = bx * bx + by * by <= 1;
      const ear = (cx) => y >= 6 && y <= 13 && Math.abs(x - cx) <= (y - 6) * 0.55;
      if (ear(9) || ear(26)) on = true;
      const eye = (cx) => (x - cx) ** 2 + (y - 20) ** 2 <= 5;
      if (eye(12.5) || eye(22.5)) on = false;
      const i = (y * size + x) * 4;
      buf[i + 3] = on ? 255 : 0;
    }
  }
  const img = nativeImage.createFromBitmap(buf, { width: size, height: size, scaleFactor: 2 });
  img.setTemplateImage(true);
  return img;
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip("Agent Board");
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
  tray.setTitle(attention ? ` ${attention}` : "");
  const sessionItems = list.length
    ? list.map((s) => ({
        label: `${s.state === "alert" ? "❗" : s.state === "wait" ? "❓" : "•"} ${s.project} — ${STATE_LABEL[s.state] || s.state}`,
        click: () => openProject(s.cwd),
      }))
    : [{ label: "还没有 agent 会话", enabled: false }];
  const cfg = loadConfig();
  const menu = Menu.buildFromTemplate([
    { label: `Agent Board · ${list.length} 个会话`, enabled: false },
    ...sessionItems,
    { type: "separator" },
    {
      label: "勿扰模式",
      type: "checkbox",
      checked: settings.dnd,
      click: (item) => {
        settings.dnd = item.checked;
        store.dnd = item.checked;
        send("settings", settings);
      },
    },
    {
      label: "隐藏桌宠",
      type: "checkbox",
      checked: settings.hidden,
      click: (item) => {
        settings.hidden = item.checked;
        if (settings.hidden) overlay?.hide();
        else overlay?.showInactive();
      },
    },
    { type: "separator" },
    { label: `Hook 地址 127.0.0.1:${cfg.port}`, enabled: false },
    { label: "打开配置文件夹", click: () => shell.openPath(CONFIG_DIR) },
    { label: "退出", click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}
