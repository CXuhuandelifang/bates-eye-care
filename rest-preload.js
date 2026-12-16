const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('restAPI', {
  onState: fn => ipcRenderer.on('rest-state', (_, state) => fn(state))
});
