const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  onFocusConfig: callback => ipcRenderer.on('focus-config', (_, cfg) => callback(cfg))
});
