'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, data) => {
    try { callback(data); }
    catch (error) { console.error(`SnapGuide callback (${channel}):`, error); }
  };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('api', {
  // Aufnahmemenü / Overlay
  action: (action) => ipcRenderer.send('app:action', action),
  onOverlayInit: (callback) => subscribe('overlay:init', callback),
  overlayDone: (payload) => ipcRenderer.send('overlay:done', payload),
  overlayLock: () => ipcRenderer.send('overlay:lock'),
  getWindowRects: () => ipcRenderer.invoke('overlay:getWindowRects'),

  // Editor und Anleitungen
  onEditorLoad: (callback) => subscribe('editor:load', callback),
  openEditor: (dataUrl, options) => ipcRenderer.invoke('editor:open', { dataUrl, options }),
  getGuideSteps: () => ipcRenderer.invoke('guide:getSteps'),
  onGuideLoad: (callback) => subscribe('guide:load', callback),
  onRecorderCount: (callback) => subscribe('recbar:count', callback),

  // Dateien und Export
  saveImage: (dataUrl, defaultName) => ipcRenderer.invoke('file:saveImage', { dataUrl, defaultName }),
  copyImage: (dataUrl) => ipcRenderer.invoke('clipboard:copyImage', dataUrl),
  saveText: (content, defaultName, filters) => ipcRenderer.invoke('file:saveText', { content, defaultName, filters }),
  exportMarkdown: (markdown, images, title) => ipcRenderer.invoke('file:exportMarkdown', { markdown, images, title }),
  exportPdf: (html, defaultName) => ipcRenderer.invoke('file:exportPdf', { html, defaultName }),

  // Screenshot-Verlauf
  listScreenshotHistory: () => ipcRenderer.invoke('history:list'),
  openHistoryImage: (filePath) => ipcRenderer.invoke('history:open', filePath),
  openScreenshotFolder: () => ipcRenderer.invoke('history:openFolder'),
  clearScreenshotHistory: () => ipcRenderer.invoke('history:clear'),
  onHistoryChanged: (callback) => subscribe('history:changed', callback),
  consumeReleaseNotes: () => ipcRenderer.invoke('app:consumeReleaseNotes'),

  // Einstellungen / App-Information
  getShortcuts: () => ipcRenderer.invoke('app:getShortcuts'),
  getSettings: () => ipcRenderer.invoke('app:getSettings'),
  saveSettings: (settings) => ipcRenderer.invoke('app:saveSettings', settings),
  getAutostart: () => ipcRenderer.invoke('app:getAutostart'),
  setAutostart: (enabled) => ipcRenderer.invoke('app:setAutostart', enabled),
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  openReleases: () => ipcRenderer.invoke('app:openReleases'),
  chooseFolder: () => ipcRenderer.invoke('settings:chooseFolder'),
  openSettings: () => ipcRenderer.send('settings:open'),

  // Update
  checkForUpdates: () => ipcRenderer.invoke('update:checkNow'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (callback) => subscribe('update:status', callback),
  onManualUpdateResult: (callback) => subscribe('update:manual-result', callback)
});
