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
});
