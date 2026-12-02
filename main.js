'use strict';

const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  desktopCapturer,
  Tray,
  Menu,
  nativeImage,
  dialog,
  clipboard,
  shell,
  Notification
} = require('electron');
const path = require('path');
const fs = require('fs');
const Recorder = require('./recorder');

let homeWin = null;
const overlayWins = new Set();      // ein Overlay pro Monitor
let recBarWin = null;
let tray = null;
let isQuitting = false;
const editorWins = new Set();
const guideWins = new Set();
const guideSteps = new Map(); // webContents.id -> steps
let recordingHiddenWins = [];
const recorder = new Recorder();
const isHiddenStart = process.argv.includes('--hidden');
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');

const shortcuts = {
  region: 'CommandOrControl+Shift+S',
  full: 'CommandOrControl+Shift+F',
  record: 'CommandOrControl+Shift+R'
};

function loadSettings() {
  try {
    const value = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch (_) {
    return {};
  }
}

function saveSettings(settings) {
  try {
    const file = settingsPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
    return true;
  } catch (error) {
    console.warn('SnapGuide: settings could not be saved:', error.message);
    return false;
  }
}

function linuxAutostartPath() {
  return path.join(app.getPath('home'), '.config', 'autostart', 'snapguide.desktop');
}

function getAutostart() {
  if (!app.isPackaged) return false;
  try {
    if (process.platform === 'linux') return fs.existsSync(linuxAutostartPath());
    const loginSettings = app.getLoginItemSettings({ args: ['--hidden'] });
    return Boolean(loginSettings && loginSettings.openAtLogin);
  } catch (error) {
    console.warn('SnapGuide: could not read autostart setting:', error.message);
    return Boolean(loadSettings().autostart);
  }
}

function setAutostart(enabled) {
  const requested = Boolean(enabled);
  if (!app.isPackaged) return false;
  try {
    if (process.platform === 'linux') {
      const file = linuxAutostartPath();
      if (requested) {
        const command = process.env.APPIMAGE || process.execPath;
        const escaped = String(command).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file,
            '[Desktop Entry]\n' +
            'Type=Application\n' +
            'Name=SnapGuide\n' +
            `Exec="${escaped}" --hidden\n` +
            'X-GNOME-Autostart-enabled=true\n',
            { encoding: 'utf8', mode: 0o644 });
      } else {
        try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    } else {
      const options = { openAtLogin: requested, args: ['--hidden'] };
      if (process.platform === 'win32') options.path = process.execPath;
      app.setLoginItemSettings(options);
    }
    const settings = loadSettings();
    settings.autostart = requested;
    settings.autostartInitDone = true;
    saveSettings(settings);
    updateTray();
    return getAutostart();
  } catch (error) {
    console.warn('SnapGuide: could not update autostart setting:', error.message);
    return getAutostart();
  }
}

function initializeAutostart() {
  if (!app.isPackaged) return;
  const settings = loadSettings();
  if (!settings.autostartInitDone) {
    setAutostart(true);
    const updated = loadSettings();
    updated.autostartInitDone = true;
    if (typeof updated.autostart !== 'boolean') updated.autostart = getAutostart();
    saveSettings(updated);
  } else if (typeof settings.autostart === 'boolean' && settings.autostart !== getAutostart()) {
    setAutostart(settings.autostart);
  }
}

function iconPath() {
  return path.join(__dirname, 'assets', 'icon.png');
}

function loadIcon(size) {
  try {
    const img = nativeImage.createFromPath(iconPath());
    if (img && !img.isEmpty()) return size ? img.resize({ width: size, height: size }) : img;
  } catch (error) {
    console.warn('SnapGuide: app icon could not be loaded:', error.message);
  }
  return nativeImage.createEmpty();
}

function createWindow(file, opts = {}) {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    backgroundColor: '#0f1210',
    autoHideMenuBar: true,
    icon: loadIcon(),
    ...opts,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      ...(opts.webPreferences || {})
    }
  });
  win.loadFile(path.join(__dirname, 'renderer', file));
  return win;
}

function showHome() {
  if (homeWin && !homeWin.isDestroyed()) {
    homeWin.show();
    homeWin.focus();
    return homeWin;
  }
  homeWin = createWindow('home.html', { width: 760, height: 620, resizable: false });
  homeWin.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      homeWin.hide();
    }
  });
  homeWin.on('closed', () => { homeWin = null; });
  return homeWin;
}

function getTargetDisplay() {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

// Nimmt genau den übergebenen Monitor auf. Kein stiller Fallback auf einen
// anderen Monitor: wenn die Quelle nicht passt, gibt es einen Fehler.
async function captureDisplay(display) {
  const scale = display.scaleFactor || 1;
  const size = {
    width: Math.max(1, Math.round(display.bounds.width * scale)),
    height: Math.max(1, Math.round(display.bounds.height * scale))
  };
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: size,
    fetchWindowIcons: false
  });
  const source = sources.find((item) => String(item.display_id) === String(display.id));
  if (!source) {
    throw new Error(`Monitor ${display.id} konnte nicht aufgenommen werden.`);
  }
  if (!source.thumbnail || source.thumbnail.isEmpty()) {
    throw new Error('Der Screenshot des Monitors ist leer.');
  }
  return source.thumbnail.toDataURL();
}

async function hideAllWindows() {
  const hidden = [];
  for (const win of BrowserWindow.getAllWindows()) {
    try {
      if (win && !win.isDestroyed() && win.isVisible()) {
        hidden.push(win);
        win.hide();
      }
    } catch (error) {
      console.warn('SnapGuide: could not hide a window:', error.message);
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  return hidden;
}

function restoreWindows(list) {
  for (const win of list || []) {
    try {
      if (win && !win.isDestroyed()) win.show();
    } catch (error) {
      console.warn('SnapGuide: could not restore a window:', error.message);
    }
  }
}

function notify(title, body) {
  try {
    if (Notification && Notification.isSupported()) new Notification({ title, body }).show();
  } catch (error) {
    console.warn('SnapGuide: notification failed:', error.message);
  }
}

function closeAllOverlays() {
  for (const win of [...overlayWins]) {
    try {
      if (!win.isDestroyed()) win.close();
    } catch (_) {}
  }
  overlayWins.clear();
}

// Öffnet auf JEDEM Monitor ein Overlay mit dem jeweiligen Screenshot.
async function startRegionCapture() {
  if (overlayWins.size > 0) return;
  let hidden = [];
  try {
    hidden = await hideAllWindows();
    const displays = screen.getAllDisplays();
    const captures = await Promise.all(displays.map((d) => captureDisplay(d)));

    displays.forEach((display, i) => {
      const bounds = display.bounds;
      const win = createWindow('overlay.html', {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        alwaysOnTop: true,
        fullscreen: false,
        fullscreenable: false,
        skipTaskbar: true,
        focusable: true
      });
      win._hiddenWins = hidden;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setBounds(bounds);
      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) {
          win.show();
          win.focus();
          win.webContents.send('overlay:init', { dataUrl: captures[i], scale: display.scaleFactor || 1 });
        }
      });
      win.on('closed', () => { overlayWins.delete(win); });
      overlayWins.add(win);
    });
  } catch (error) {
    console.warn('SnapGuide: region capture failed:', error.message);
    closeAllOverlays();
    restoreWindows(hidden);
    notify('SnapGuide', `Screenshot failed: ${error.message}`);
  }
}

async function captureFullscreen() {
  try {
    const display = getTargetDisplay();
    const hidden = await hideAllWindows();
    let dataUrl;
    try {
      dataUrl = await captureDisplay(display);
    } finally {
      restoreWindows(hidden.filter((item) => item !== homeWin));
    }
    openEditor(dataUrl);
  } catch (error) {
    console.warn('SnapGuide: fullscreen capture failed:', error.message);
    notify('SnapGuide', `Screenshot failed: ${error.message}`);
  }
}

function openEditor(dataUrl, opts = {}) {
  const win = createWindow('editor.html', { width: 1300, height: 860 });
  editorWins.add(win);
  win.on('closed', () => editorWins.delete(win));
  win.webContents.once('did-finish-load', () => {
    win.webContents.send('editor:load', { dataUrl, ...opts });
  });
  return win;
}

function openGuide(steps) {
  const win = createWindow('guide.html', { width: 1400, height: 900 });
  const wcId = win.webContents.id;
  guideSteps.set(wcId, steps);
  guideWins.add(win);
  win.on('closed', () => {
    guideWins.delete(win);
    guideSteps.delete(wcId);
  });
  win.webContents.once('did-finish-load', () => {
    try { win.webContents.send('guide:load', steps); } catch (_) {}
  });
  win.show();
  win.focus();
  return win;
}

// ---------- Aufzeichnung mit Stopp-Popup ----------
function createRecBar() {
  const display = getTargetDisplay();
  const w = 330;
  const h = 64;
  const x = display.workArea.x + Math.round((display.workArea.width - w) / 2);
  const y = display.workArea.y + 12;
  recBarWin = new BrowserWindow({
    x, y, width: w, height: h,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    hasShadow: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'recbar-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  recBarWin.setAlwaysOnTop(true, 'screen-saver');
  recBarWin.setContentProtection(true);
  recBarWin.loadFile(path.join(__dirname, 'renderer', 'recbar.html'));
  recBarWin.once('ready-to-show', () => {
    if (recBarWin && !recBarWin.isDestroyed()) recBarWin.showInactive();
  });
  recBarWin.on('closed', () => { recBarWin = null; });
  recBarWin.on('moved', () => {
    if (recBarWin && !recBarWin.isDestroyed()) recorder.setIgnoreRects([recBarWin.getBounds()]);
  });
  recorder.setIgnoreRects([{ x, y, width: w, height: h }]);
}

function closeRecBar() {
  const win = recBarWin;
  recBarWin = null;
  recorder.setIgnoreRects([]);
  if (win && !win.isDestroyed()) win.close();
}

async function startRecording() {
  if (recorder.active) return;
  try {
    recordingHiddenWins = await hideAllWindows();
    recorder.onStep = (count) => {
      if (recBarWin && !recBarWin.isDestroyed()) recBarWin.webContents.send('recbar:count', count);
    };
    recorder.onError = (error) => console.warn('SnapGuide: step failed:', error.message);
    await recorder.start({ capture: captureDisplay });
    createRecBar();
    updateTray();
  } catch (error) {
    restoreWindows(recordingHiddenWins);
    recordingHiddenWins = [];
    closeRecBar();
    console.warn('SnapGuide: recording could not start:', error.message);
    updateTray();
    notify('SnapGuide', `Aufzeichnung fehlgeschlagen: ${error.message}`);
  }
}

async function stopRecording(discard = false) {
  if (!recorder.active) return;
  closeRecBar();
  let steps = [];
  try {
    steps = await recorder.stop();
  } catch (error) {
    console.warn('SnapGuide: recording could not stop:', error.message);
  }
  recordingHiddenWins = [];
  updateTray();
  if (!discard && Array.isArray(steps) && steps.length) {
    openGuide(steps);
    notify('SnapGuide', `${steps.length} Schritte aufgezeichnet.`);
  } else {
    notify('SnapGuide', discard ? 'Aufzeichnung verworfen.' : 'Keine Schritte aufgezeichnet.');
    showHome();
  }
}

function toggleRecording() {
  return recorder.active ? stopRecording(false) : startRecording();
}

// Monitor während der Aufnahme abgesteckt: Aufnahme sauber beenden, Schritte sichern.
function handleDisplayRemoved() {
  if (recorder.active) {
    stopRecording(false);
  } else {
    updateTray();
  }
}

function imageBuffer(dataUrl) {
  const match = /^data:image\/(png|jpeg|jpg);base64,([\s\S]+)$/i.exec(String(dataUrl || ''));
  if (!match) throw new Error('Expected a base64 PNG or JPEG data URL.');
  return { buffer: Buffer.from(match[2], 'base64'), format: match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase() };
}

function registerIpcHandlers() {
  // Erstes Overlay, das einen Ausschnitt liefert, gewinnt; alle anderen schließen.
  ipcMain.on('overlay:done', (event, payload = {}) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    const hidden = (senderWin && senderWin._hiddenWins) || [];
    closeAllOverlays();
    if (payload && payload.dataUrl) {
      openEditor(payload.dataUrl, payload.options || {});
      restoreWindows(hidden.filter((item) => item !== homeWin && !editorWins.has(item) && !guideWins.has(item)));
    } else {
      restoreWindows(hidden.filter((item) => item !== homeWin && !editorWins.has(item) && !guideWins.has(item)));
    }
  });

  ipcMain.handle('editor:open', (_event, arg, maybeOpts) => {
    if (arg && typeof arg === 'object') { openEditor(arg.dataUrl, arg.options || {}); return true; }
    openEditor(arg, maybeOpts || {});
    return true;
  });

  ipcMain.handle('guide:getSteps', (event) => guideSteps.get(event.sender.id) || []);

  ipcMain.on('recbar:stop', () => stopRecording(false));
  ipcMain.on('recbar:cancel', () => stopRecording(true));

  ipcMain.handle('file:saveImage', async (_event, { dataUrl, defaultName } = {}) => {
    try {
      const { buffer, format } = imageBuffer(dataUrl);
      const result = await dialog.showSaveDialog({
        defaultPath: defaultName || `snapguide.${format}`,
        filters: [{ name: format.toUpperCase(), extensions: [format] }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      fs.writeFileSync(result.filePath, buffer);
      return { canceled: false, filePath: result.filePath };
    } catch (error) { return { error: error.message }; }
  });

  ipcMain.handle('clipboard:copyImage', async (_event, dataUrl) => {
    try {
      const image = nativeImage.createFromDataURL(dataUrl);
      if (image.isEmpty()) throw new Error('Image data could not be decoded.');
      clipboard.writeImage(image);
      return { success: true };
    } catch (error) { return { error: error.message }; }
  });

  ipcMain.handle('file:saveText', async (_event, { content, defaultName, filters } = {}) => {
    try {
      const result = await dialog.showSaveDialog({
        defaultPath: defaultName || 'snapguide.txt',
        filters: Array.isArray(filters) ? filters : [{ name: 'Text', extensions: ['txt'] }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      fs.writeFileSync(result.filePath, String(content ?? ''), 'utf8');
      return { canceled: false, filePath: result.filePath };
    } catch (error) { return { error: error.message }; }
  });

  ipcMain.handle('file:exportMarkdown', async (_event, { markdown, images = [], title } = {}) => {
    try {
      const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
      if (result.canceled || !result.filePaths || !result.filePaths[0]) return { canceled: true };
      const folder = result.filePaths[0];
      const imageFolder = path.join(folder, 'bilder');
      fs.mkdirSync(imageFolder, { recursive: true });
      for (const item of images) {
        if (!item || !item.name || !item.dataUrl) continue;
        const safeName = path.basename(String(item.name));
        const { buffer } = imageBuffer(item.dataUrl);
        fs.writeFileSync(path.join(imageFolder, safeName), buffer);
      }
      const output = path.join(folder, 'anleitung.md');
      fs.writeFileSync(output, String(markdown || ''), 'utf8');
      shell.showItemInFolder(output);
      return { canceled: false, filePath: output };
    } catch (error) { return { error: error.message }; }
  });

  ipcMain.handle('app:getShortcuts', () => shortcuts);
  ipcMain.handle('app:getAutostart', () => getAutostart());
  ipcMain.handle('app:setAutostart', (_event, enabled) => setAutostart(enabled));
  ipcMain.on('app:action', (_event, action) => {
    if (action === 'region') startRegionCapture();
    else if (action === 'full') captureFullscreen();
    else if (action === 'record') toggleRecording();
  });
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland') {
    console.warn('SnapGuide: globale Tastenkürzel können unter Wayland eingeschränkt sein.');
  }
  for (const [action, accelerator] of Object.entries(shortcuts)) {
    try {
      const registered = globalShortcut.register(accelerator, () => {
        if (action === 'region') startRegionCapture();
        else if (action === 'full') captureFullscreen();
        else if (action === 'record') toggleRecording();
      });
      if (!registered) console.warn(`SnapGuide: shortcut could not be registered: ${accelerator}`);
    } catch (error) {
      console.warn(`SnapGuide: shortcut registration failed (${accelerator}):`, error.message);
    }
  }
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Bereich aufnehmen', click: () => startRegionCapture() },
    { label: 'Vollbild aufnehmen', click: () => captureFullscreen() },
    { type: 'separator' },
    { label: recorder.active ? 'Aufzeichnung stoppen' : 'Aufzeichnung starten', click: () => toggleRecording() },
    { type: 'separator' },
    {
      label: process.platform === 'win32' ? 'Mit Windows starten' : 'Mit System starten',
      type: 'checkbox',
      checked: getAutostart(),
      click: (item) => setAutostart(item.checked)
    },
    { type: 'separator' },
    { label: 'SnapGuide öffnen', click: () => showHome() },
    { label: 'Beenden', click: () => { isQuitting = true; app.quit(); } }
  ]);
}

function updateTray() {
  if (!tray) return;
  try { tray.setContextMenu(buildTrayMenu()); }
  catch (error) { console.warn('SnapGuide: tray menu update failed:', error.message); }
}

function createTray() {
  try {
    tray = new Tray(loadIcon(16));
    tray.setToolTip('SnapGuide');
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', () => showHome());
    return tray;
  } catch (error) {
    tray = null;
    console.warn('SnapGuide: tray could not be created:', error.message);
    return null;
  }
}

function setupApplication() {
  if (process.platform === 'win32') app.setAppUserModelId('com.snapguide.app');
  app.on('second-instance', () => showHome());
  app.on('before-quit', () => { isQuitting = true; });
  app.on('window-all-closed', () => {});
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    try { if (recorder.active) recorder.stop(); } catch (error) {
      console.warn('SnapGuide: recorder cleanup failed:', error.message);
    }
  });
  registerIpcHandlers();
  app.whenReady().then(() => {
    initializeAutostart();
    createTray();
    registerShortcuts();
    screen.on('display-added', () => updateTray());
    screen.on('display-metrics-changed', () => updateTray());
    screen.on('display-removed', () => handleDisplayRemoved());
    if (!isHiddenStart) showHome();
    app.on('activate', () => { if (!isHiddenStart) showHome(); });
  }).catch((error) => console.warn('SnapGuide: app startup failed:', error.message));
}

process.on('uncaughtException', (error) => {
  console.error('SnapGuide uncaught exception:', error);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  setupApplication();
}

module.exports = { getAutostart, setAutostart, loadSettings, saveSettings };