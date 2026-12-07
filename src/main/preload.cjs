// The only bridge between the pages (overlays and console) and the main process.
const { contextBridge, ipcRenderer } = require("electron");

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, data) => cb(data));

contextBridge.exposeInMainWorld("board", {
  // shared
  onState: on("state"),
  onSettings: on("settings"),
  openProject: (cwd) => ipcRenderer.send("open-project", cwd),
  focusHost: (sessionId) => ipcRenderer.send("focus-host", sessionId),
  closeSession: (sessionId) => ipcRenderer.send("close-session", sessionId),
  ready: () => ipcRenderer.send("renderer-ready"),
  // overlay
  onWorld: on("world"),
  onCursor: on("cursor"),
  onAvoid: on("avoid"),
  onFocusPet: on("focus-pet"),
  onDrag: on("drag"),
  onPetArrive: on("pet-arrive"),
  onResetHomes: on("reset-homes"),
  setInteractive: (value) => ipcRenderer.send("set-interactive", Boolean(value)),
  decide: (sessionId, pendingId, decision) => ipcRenderer.send("decide", { sessionId, pendingId, decision }),
  dragStart: (id, grabDx, grabDy) => ipcRenderer.send("drag-start", { id, grabDx, grabDy }),
  dragEnd: (id, vx, vy) => ipcRenderer.send("drag-end", { id, vx, vy }),
  petHandoff: (id, gx, gy, vx, vy, to) => ipcRenderer.send("pet-handoff", { id, gx, gy, vx, vy, to }),
  petLanded: (id, gx, gy) => ipcRenderer.send("pet-landed", { id, gx, gy }),
  // console
  onUsage: on("usage"),
  focusPet: (sessionId) => ipcRenderer.send("focus-pet", sessionId),
  setConsoleMode: (mode) => ipcRenderer.send("console-mode", mode),
  consoleDrag: (phase, dx, dy) => ipcRenderer.send("console-drag", { phase, dx, dy }),
  consoleMiniWidth: (width) => ipcRenderer.send("console-mini-width", width),
  openMenu: (x, y) => ipcRenderer.send("open-menu", { x, y }),
});
