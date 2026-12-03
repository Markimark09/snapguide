'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Overlay
  onOverlayInit: (cb) => ipcRenderer.on('overlay:init', (_e, d) => cb(d)),
  overlayDone: (payload) => ipcRenderer.send('overlay:done', payload),
  overlayLock: () => ipcRenderer.send('overlay:lock'),
  getWindowRects: () => ipcRenderer.invoke('overlay:getWindowRects'),

  // Editor
  onEditorLoad: (cb) => ipcRenderer.on('editor:load', (_e, d) => cb(d)),
  openEditor: (dataUrl, options) => ipcRenderer.invoke('editor:open', { dataUrl, options }),

  // Guide: Schritte aktiv abholen (kein Timing-Problem) und optional Push
  getGuideSteps: () => ipcRenderer.invoke('guide:getSteps'),
  onGuideLoad: (cb) => ipcRenderer.on('guide:load', (_e, d) => cb(d)),

  // Dateien
  saveImage: (dataUrl, defaultName) => ipcRenderer.invoke('file:saveImage', { dataUrl, defaultName }),
  copyImage: (dataUrl) => ipcRenderer.invoke('clipboard:copyImage', dataUrl),
  saveText: (content, defaultName, filters) => ipcRenderer.invoke('file:saveText', { content, defaultName, filters }),
  exportMarkdown: (markdown, images, title) => ipcRenderer.invoke('file:exportMarkdown', { markdown, images, title }),
  exportPdf: (html, defaultName) => ipcRenderer.invoke('file:exportPdf', { html, defaultName }),

  // App
  getShortcuts: () => ipcRenderer.invoke('app:getShortcuts'),
  getAutostart: () => ipcRenderer.invoke('app:getAutostart'),
  setAutostart: (enabled) => ipcRenderer.invoke('app:setAutostart', enabled),
  action: (a) => ipcRenderer.send('app:action', a)
});