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
  },
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('update-status', listener);
    return () => ipcRenderer.removeListener('update-status', listener);
  },
  cancelUpdate: () => {
    ipcRenderer.send('update:cancel');
  },
  notifyInteraction: (type) => {
    ipcRenderer.send('pet:interaction', type);
  },
  onSpeechText: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('speech-text', listener);
    return () => ipcRenderer.removeListener('speech-text', listener);
  },
  continueSpeechTopic: () => ipcRenderer.invoke('speech:continue-topic'),
  getAiSettings: () => ipcRenderer.invoke('ai:get-settings'),
  saveAiSettings: (payload) => ipcRenderer.invoke('ai:save-settings', payload),
  testAiConnection: (payload) => ipcRenderer.invoke('ai:test', payload),
  testWebSearch: (payload) => ipcRenderer.invoke('ai:test-search', payload),
  onAiSettingsUpdated: (callback) => ipcRenderer.on('ai-settings-updated', (_event, payload) => callback(payload)),
  getChatHistory: () => ipcRenderer.invoke('chat:get-history'),
  sendChatMessage: (message) => ipcRenderer.invoke('chat:send', message),
  readChatFile: (filename) => ipcRenderer.invoke('chat:read-file', filename),
  clearChatHistory: () => ipcRenderer.invoke('chat:clear'),
  openChatOutput: (filePath) => ipcRenderer.invoke('chat:open-output', filePath),
  openChatLink: (url) => ipcRenderer.invoke('chat:open-link', url),
  onChatHistoryUpdated: (callback) => {
    const listener = (_event, history) => callback(history);
    ipcRenderer.on('chat-history-updated', listener);
    return () => ipcRenderer.removeListener('chat-history-updated', listener);
  },
  listSchedules: () => ipcRenderer.invoke('schedule:list'),
  createSchedule: (payload) => ipcRenderer.invoke('schedule:create', payload),
  cancelSchedule: (id) => ipcRenderer.invoke('schedule:cancel', id),
  getPreferences: () => ipcRenderer.invoke('preferences:list'),
  organizePreferences: () => ipcRenderer.invoke('preferences:organize'),
  removePreference: (id) => ipcRenderer.invoke('preferences:remove', id),
  clearPreferences: () => ipcRenderer.invoke('preferences:clear'),
  openPanelTool: (tool) => ipcRenderer.invoke('panel:tool', tool),
  playAction: (action) => ipcRenderer.invoke('panel:play', action),
  restore: () => ipcRenderer.invoke('pet:restore'),
});
