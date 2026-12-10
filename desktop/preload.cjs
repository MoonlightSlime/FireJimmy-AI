const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("fireJimmyDesktop", Object.freeze({
  hardwareInfo: () => ipcRenderer.invoke("firejimmy:hardware"),
  getPathForFile: file => webUtils.getPathForFile(file),
  startModel: options => ipcRenderer.invoke("firejimmy:model:start", options),
  stopModel: () => ipcRenderer.invoke("firejimmy:model:stop")
}));
