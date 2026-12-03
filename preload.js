'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const subscribe = (channel, cb) => {
  if (typeof cb !== 'function') return () => {};
  const listener = (_event, data) => { try { cb(data); } catch (error) { console.error('SnapGuide renderer callback:', error); } };
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
contextBridge.exposeInMainWorld('api', {
  onOverlayInit: (cb) => subscribe('overlay:init', cb), overlayDone: (payload) => ipcRenderer.send('overlay:done', payload), overlayLock: () => ipcRenderer.send('overlay:lock'), getWindowRects: () => ipcRenderer.invoke('overlay:getWindowRects'),
  onEditorLoad: (cb) => subscribe('editor:load', cb), openEditor: (dataUrl, options) => ipcRenderer.invoke('editor:open', { dataUrl, options }),
  getGuideSteps: () => ipcRenderer.invoke('guide:getSteps'), onGuideLoad: (cb) => subscribe('guide:load', cb),
  saveImage: (dataUrl, defaultName) => ipcRenderer.invoke('file:saveImage', { dataUrl, defaultName }), copyImage: (dataUrl) => ipcRenderer.invoke('clipboard:copyImage', dataUrl), saveText: (content, defaultName, filters) => ipcRenderer.invoke('file:saveText', { content, defaultName, filters }), exportMarkdown: (markdown, images, title) => ipcRenderer.invoke('file:exportMarkdown', { markdown, images, title }), exportPdf: (html, defaultName) => ipcRenderer.invoke('file:exportPdf', { html, defaultName }),
  getShortcuts: () => ipcRenderer.invoke('app:getShortcuts'), getSettings: () => ipcRenderer.invoke('app:getSettings'), saveSettings: (settings) => ipcRenderer.invoke('app:saveSettings', settings), getAutostart: () => ipcRenderer.invoke('app:getAutostart'), setAutostart: (enabled) => ipcRenderer.invoke('app:setAutostart', enabled), getVersion: () => ipcRenderer.invoke('app:getVersion'), openReleases: () => ipcRenderer.invoke('app:openReleases'), chooseFolder: () => ipcRenderer.invoke('settings:chooseFolder'), action: (a) => ipcRenderer.send('app:action', a), openSettings: () => ipcRenderer.send('settings:open'),
  checkForUpdates: () => ipcRenderer.invoke('update:checkNow'), downloadUpdate: () => ipcRenderer.invoke('update:download'), installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (cb) => subscribe('update:status', cb), onManualUpdateResult: (cb) => subscribe('update:manual-result', cb)
});
