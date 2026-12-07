const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('petApp', {
  getInitialState: () => ipcRenderer.invoke('pet:get-initial-state'),
  beginDrag: () => ipcRenderer.invoke('pet:begin-drag'),
  moveDrag: () => ipcRenderer.invoke('pet:move-drag'),
  endDrag: () => ipcRenderer.invoke('pet:end-drag'),
  showContextMenu: () => ipcRenderer.invoke('pet:show-context-menu'),
  setScale: (value) => ipcRenderer.invoke('pet:set-scale', value),
  closeScalePanel: () => ipcRenderer.invoke('pet:close-scale-panel'),
  onScaleChanged: (callback) => {
    const listener = (_event, scale) => callback(scale);
    ipcRenderer.on('scale-changed', listener);
    return () => ipcRenderer.removeListener('scale-changed', listener);
  },
  onPlayState: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('play-state', listener);
    return () => ipcRenderer.removeListener('play-state', listener);
  },
  onSettingsUpdated: (callback) => {
    const listener = (_event, settings) => callback(settings);
    ipcRenderer.on('settings-updated', listener);
    return () => ipcRenderer.removeListener('settings-updated', listener);
  }
});
