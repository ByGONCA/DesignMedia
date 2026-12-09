const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kuroDesktop', {
  isDesktop: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
});
