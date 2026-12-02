'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recbar', {
    stop: () => ipcRenderer.send('recbar:stop'),
    cancel: () => ipcRenderer.send('recbar:cancel'),
    onCount: (cb) => ipcRenderer.on('recbar:count', (_e, n) => cb(n))
});