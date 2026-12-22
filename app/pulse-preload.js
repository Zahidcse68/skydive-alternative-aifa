const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("readPulse", (fn) =>
  ipcRenderer.on("aifa:pulse", (_, event) => fn(event)),
);
contextBridge.exposeInMainWorld("readChime", (fn) =>
  ipcRenderer.on("aifa:chime", (_, kind) => fn(kind)),
);
