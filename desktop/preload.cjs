const { contextBridge, ipcRenderer, webUtils } = require("electron");

const hardware = ipcRenderer.sendSync("firejimmy:hardware:sync");
contextBridge.exposeInMainWorld("fireJimmyHardware", hardware);
contextBridge.exposeInMainWorld("fireJimmyDesktop", Object.freeze({
  hardwareInfo: () => hardware,
  getPathForFile: file => webUtils.getPathForFile(file),
  startModel: options => ipcRenderer.invoke("firejimmy:model:start", options),
  stopModel: () => ipcRenderer.invoke("firejimmy:model:stop")
}));
