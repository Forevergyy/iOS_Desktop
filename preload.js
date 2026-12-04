const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('organizer', {
  getData: () => ipcRenderer.invoke('organizer:data'),
  openItem: itemPath => ipcRenderer.invoke('organizer:open', itemPath),
  hide: () => ipcRenderer.invoke('organizer:hide'),
  onUpdate: callback => {
    ipcRenderer.on('organizer:update', (_event, payload) => callback(payload));
  },
  onShow: callback => {
    ipcRenderer.on('organizer:show', () => callback());
  },
  updateConfig: patch => ipcRenderer.invoke('organizer:update-config', patch),
  showInFolder: itemPath => ipcRenderer.invoke('organizer:show-in-folder', itemPath),
  copyPath: itemPath => ipcRenderer.invoke('organizer:copy-path', itemPath),
  refresh: () => ipcRenderer.invoke('organizer:refresh'),
  quit: () => ipcRenderer.invoke('organizer:quit'),
});
