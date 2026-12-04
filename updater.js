'use strict';
const { autoUpdater } = require('electron-updater');
const { app, dialog, BrowserWindow } = require('electron');
const CURRENT_VERSION = app.getVersion();
const RELEASES_URL = 'https://github.com/Markimark09/SnapGuide/releases';
function createUpdater({ getSettings, saveSettings, updateTray }) {
  let checkingManual = false;
  let promptVersions = new Set();
  let downloadStarted = false;
  const send = (event, payload = {}) => {
    for (const win of BrowserWindow.getAllWindows()) {
      try { if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(`update:${event}`, payload); } catch (_) {}
    }
  };
  const report = (status, extra = {}) => send('status', { status, version: CURRENT_VERSION, ...extra });
  const safe = (promise, label) => Promise.resolve(promise).catch((error) => {
    console.warn(`SnapGuide update ${label}:`, error && error.message || error);
    report('error', { message: error && error.message || 'Update fehlgeschlagen.' });
    return null;
  });
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => report('checking'));
  autoUpdater.on('update-available', async (info) => {
    report('available', { version: info.version, releaseNotes: info.releaseNotes || null });
    const wasManual = checkingManual;
    if (wasManual) send('manual-result', { ok: true, message: `Version ${info.version} ist verfügbar.` });
    checkingManual = false;
    if (!app.isPackaged) return;
    const settings = getSettings();
    // Automatische Pruefungen respektieren "Überspringen" und fragen nur einmal je Version;
    // wer selbst auf "Nach Updates suchen" klickt, bekommt die Rückfrage immer.
    if (!wasManual && (settings.skippedVersion === info.version || promptVersions.has(info.version))) return;
    promptVersions.add(info.version);
    try {
      const result = await dialog.showMessageBox({
        type: 'info', title: 'SnapGuide-Update',
        message: `Version ${info.version} ist verfügbar. Jetzt aktualisieren?`,
        buttons: ['Jetzt', 'Später', 'Diese Version überspringen'], defaultId: 0, cancelId: 1,
        noLink: true
      });
      if (result.response === 0) await safe(downloadUpdate(), 'download');
      else if (result.response === 2) { const next = { ...getSettings(), skippedVersion: info.version }; saveSettings(next); report('skipped', { version: info.version }); }
    } catch (error) { console.warn('SnapGuide update prompt:', error.message); }
  });
  autoUpdater.on('update-not-available', (info) => {
    report('not-available', { version: info && info.version || CURRENT_VERSION });
    if (checkingManual) send('manual-result', { ok: true, message: 'SnapGuide ist auf dem neuesten Stand.' });
    checkingManual = false;
  });
  autoUpdater.on('download-progress', (progress) => {
    const payload = { percent: Number(progress.percent) || 0, transferred: progress.transferred, total: progress.total, bytesPerSecond: progress.bytesPerSecond };
    report('progress', payload);
    try { if (updateTray) updateTray(`Update wird geladen: ${Math.floor(payload.percent)}%`); } catch (_) {}
  });
  autoUpdater.on('update-downloaded', async (info) => {
    downloadStarted = false;
    report('downloaded', { version: info.version });
    try { if (updateTray) updateTray(); } catch (_) {}
    try {
      const result = await dialog.showMessageBox({ type: 'info', title: 'Update heruntergeladen', message: 'Jetzt neu starten und installieren?', buttons: ['Jetzt neu starten', 'Später'], defaultId: 0, cancelId: 1, noLink: true });
      if (result.response === 0) installNow();
    } catch (error) { console.warn('SnapGuide install prompt:', error.message); }
  });
  autoUpdater.on('error', (error) => {
    if (checkingManual) {
      const message = error && error.message || 'Update fehlgeschlagen.';
      report('error', { message });
      send('manual-result', { ok: false, message: 'Update-Prüfung fehlgeschlagen. Prüfe deine Internetverbindung und das GitHub-Release.' });
    } else { console.warn('SnapGuide update error (automatisch ignoriert):', error && error.message || error); }
    checkingManual = false;
    downloadStarted = false;
  });
  async function checkNow(manual = true) {
    if (!app.isPackaged) {
      const message = 'Die Update-Prüfung ist nur in der installierten Version verfügbar.';
      report('dev', { message });
      if (manual) send('manual-result', { ok: false, message });
      return { ok: false, message };
    }
    checkingManual = Boolean(manual);
    report('checking');
    try { await autoUpdater.checkForUpdates(); return { ok: true }; }
    catch (error) {
      console.warn('SnapGuide update check:', error.message);
      const message = 'Update-Prüfung fehlgeschlagen. Prüfe deine Internetverbindung und das GitHub-Release.';
      report('error', { message });
      if (manual) send('manual-result', { ok: false, message });
      checkingManual = false;
      return { ok: false, message };
    }
  }
  async function downloadUpdate() {
    if (!app.isPackaged) return { ok: false, message: 'Updates können nur in der installierten Version geladen werden.' };
    if (downloadStarted) return { ok: true };
    downloadStarted = true;
    try { await autoUpdater.downloadUpdate(); return { ok: true }; }
    catch (error) { downloadStarted = false; report('error', { message: error.message }); return { ok: false, message: 'Das Update konnte nicht geladen werden.' }; }
  }
  function installNow() {
    if (!app.isPackaged) return { ok: false, message: 'Installation ist nur in der installierten Version möglich.' };
    try { autoUpdater.quitAndInstall(); return { ok: true }; }
    catch (error) { report('error', { message: error.message }); return { ok: false, message: error.message }; }
  }
  function registerIpc() {
    const { ipcMain } = require('electron');
    ipcMain.handle('update:checkNow', () => checkNow(true));
    ipcMain.handle('update:download', () => downloadUpdate());
    ipcMain.handle('update:install', () => installNow());
  }
  function start() {
    if (!app.isPackaged) { report('dev', { message: 'Updates sind im Entwicklungsmodus deaktiviert.' }); return; }
    setTimeout(() => {
      try { if (getSettings().autoCheckUpdates === false) return; } catch (_) {}
      void safe(checkNow(false), 'startup check');
    }, 10000);
    setInterval(() => {
      try { if (getSettings().autoCheckUpdates !== false) void safe(checkNow(false), 'scheduled check'); }
      catch (error) { console.warn('SnapGuide update schedule:', error.message); }
    }, 6 * 60 * 60 * 1000);
  }
  return { checkNow, downloadUpdate, installNow, registerIpc, start, releasesUrl: RELEASES_URL };
}
module.exports = { createUpdater };
