const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("pilot", {
  transcript: (fn) => ipcRenderer.on("aifa:transcript", (_, text) => fn(text)),
  send: (op, data) => ipcRenderer.invoke("aifa:action", op, data),
  watch: (fn) => ipcRenderer.on("aifa:event", (_, data) => fn(data)),
});
