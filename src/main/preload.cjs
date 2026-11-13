// The only bridge between the overlay page and the main process.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("board", {
  onState: (cb) => ipcRenderer.on("state", (_e, list) => cb(list)),
  onCursor: (cb) => ipcRenderer.on("cursor", (_e, point) => cb(point)),
  onSettings: (cb) => ipcRenderer.on("settings", (_e, s) => cb(s)),
  setInteractive: (value) => ipcRenderer.send("set-interactive", Boolean(value)),
  decide: (sessionId, pendingId, decision) => ipcRenderer.send("decide", { sessionId, pendingId, decision }),
  openProject: (cwd) => ipcRenderer.send("open-project", cwd),
  ready: () => ipcRenderer.send("renderer-ready"),
});
