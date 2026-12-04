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
const os = require('os');
const { execFileSync } = require('child_process');
const { createUpdater } = require('./updater');
const { DEFAULT_SHORTCUTS, validateShortcuts } = require('./shortcut-utils');
const Recorder = require('./recorder');

let homeWin = null;
let overlayWin = null;
let overlaySessionActive = false;
const overlayWins = new Set();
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
const historyPath = () => path.join(app.getPath('userData'), 'screenshot-history.json');

const shortcuts = { ...DEFAULT_SHORTCUTS };
let updater = null;
const APP_VERSION = app.getVersion();

function loadSettings() {
  try {
    const value = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    const settings = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return { autoCheckUpdates: true, timerDuration: 3, imageFormat: 'png', saveFolder: '', ...settings, shortcuts: { ...DEFAULT_SHORTCUTS, ...(settings.shortcuts || {}) } };
  } catch (_) { return { shortcuts: { ...DEFAULT_SHORTCUTS } }; }
}

function readScreenshotHistory() {
  try {
    const value = JSON.parse(fs.readFileSync(historyPath(), 'utf8'));
    return Array.isArray(value) ? value.filter((item) => item && typeof item.filePath === 'string') : [];
  } catch (_) { return []; }
}

function addScreenshotHistory(filePath) {
  try {
    const resolved = path.resolve(String(filePath));
    if (!['.png', '.jpg', '.jpeg'].includes(path.extname(resolved).toLowerCase()) || !fs.statSync(resolved).isFile()) return;
    const entries = readScreenshotHistory().filter((item) => path.resolve(item.filePath) !== resolved && fs.existsSync(item.filePath));
    entries.unshift({ filePath: resolved, savedAt: new Date().toISOString(), name: path.basename(resolved) });
    fs.mkdirSync(path.dirname(historyPath()), { recursive: true });
    fs.writeFileSync(historyPath(), `${JSON.stringify(entries.slice(0, 30), null, 2)}\n`, 'utf8');
    try { if (homeWin && !homeWin.isDestroyed() && !homeWin.webContents.isDestroyed()) homeWin.webContents.send('history:changed'); } catch (_) {}
  } catch (error) { console.warn('SnapGuide: screenshot history could not be updated:', error.message); }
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

function applySavedShortcuts() {
  const saved = loadSettings().shortcuts || {};
  for (const key of Object.keys(DEFAULT_SHORTCUTS)) shortcuts[key] = saved[key] || DEFAULT_SHORTCUTS[key];
}

function openSettings() {
  const existing = [...BrowserWindow.getAllWindows()].find((win) => !win.isDestroyed() && win._snapguideSettings);
  if (existing) { existing.show(); existing.focus(); return existing; }
  const win = createWindow('settings.html', { width: 620, height: 780, resizable: true });
  win._snapguideSettings = true;
  win.on('closed', () => { win._snapguideSettings = false; });
  return win;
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
  // Manche Systeme liefern keine display_id: dann ueber die Reihenfolge der Monitore zuordnen,
  // damit nicht jeder Monitor das Bild von sources[0] bekommt.
  const displayIndex = screen.getAllDisplays().findIndex((item) => item.id === display.id);
  const source = sources.find((item) => item.display_id && String(item.display_id) === String(display.id))
    || sources[displayIndex] || sources[0];
  if (!source || !source.thumbnail || source.thumbnail.isEmpty()) {
    throw new Error('No screenshot source was available for the selected display.');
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

async function startRegionCapture(mode = 'region') {
  if (overlaySessionActive || overlayWins.size) return;
  overlaySessionActive = true;
  let hidden = [];
  try {
    const displays = screen.getAllDisplays();
    hidden = await hideAllWindows();
    const captures = await Promise.all(displays.map(async (display) => ({ display, dataUrl: await captureDisplay(display) })));
    for (const { display, dataUrl } of captures) {
      const bounds = { ...display.bounds };
      const win = createWindow('overlay.html', {
        x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
        frame: false, transparent: true, resizable: false, movable: false,
        alwaysOnTop: true, fullscreen: true, fullscreenable: false,
        skipTaskbar: true, focusable: true
      });
      win._hiddenWins = hidden;
      win._displayBounds = bounds;
      overlayWins.add(win);
      if (!overlayWin) overlayWin = win;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) {
          win.show(); win.focus();
          win.webContents.send('overlay:init', { dataUrl, scale: display.scaleFactor || 1, bounds, mode });
        }
      });
      win.on('closed', () => {
        overlayWins.delete(win);
        if (overlayWin === win) overlayWin = overlayWins.values().next().value || null;
      });
    }
  } catch (error) {
    console.warn('SnapGuide: region capture failed:', error.message);
    for (const win of overlayWins) if (!win.isDestroyed()) win.close();
    overlayWins.clear(); overlayWin = null; overlaySessionActive = false;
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
    await handleCapture(dataUrl);
  } catch (error) {
    console.warn('SnapGuide: fullscreen capture failed:', error.message);
    notify('SnapGuide', `Screenshot failed: ${error.message}`);
  }
}

async function handleCapture(dataUrl, options = {}) {
  const settings = loadSettings();
  if (settings.quickCopy) {
    try {
      const copied = nativeImage.createFromDataURL(dataUrl);
      if (copied.isEmpty()) throw new Error('Bilddaten konnten nicht gelesen werden.');
      clipboard.writeImage(copied);
    } catch (error) {
      console.warn('SnapGuide: quick copy failed:', error.message);
      notify('SnapGuide', `Kopieren in die Zwischenablage fehlgeschlagen: ${error.message}`);
    }
  }
  if (settings.quickSave) {
    try {
      const image = nativeImage.createFromDataURL(dataUrl);
      if (image.isEmpty()) throw new Error('Bilddaten konnten nicht gelesen werden.');
      const format = settings.imageFormat === 'jpg' ? 'jpg' : 'png';
      const buffer = format === 'jpg' ? image.toJPEG(90) : image.toPNG();
      const folder = settings.saveFolder || path.join(app.getPath('pictures'), 'SnapGuide');
      fs.mkdirSync(folder, { recursive: true });
      const file = path.join(folder, `screenshot-${new Date().toISOString().replace(/[:.]/g, '-')}.${format}`);
      fs.writeFileSync(file, buffer);
      addScreenshotHistory(file);
    } catch (error) {
      console.warn('SnapGuide: quick save failed:', error.message);
      notify('SnapGuide', `Schnellspeichern fehlgeschlagen: ${error.message}`);
    }
  }
  openEditor(dataUrl, options);
}

function startTimedCapture(seconds) {
  const delay = Math.max(0, Number(seconds) || 0);
  if (delay > 0) notify('SnapGuide', `Aufnahme startet in ${delay} Sekunden – Menü oder Tooltip jetzt öffnen.`);
  setTimeout(() => { startRegionCapture(); }, delay * 1000);
}

function getWindowRectsForOverlay(win) {
  if (process.platform !== 'win32' || !win || win.isDestroyed() || !win._displayBounds) return [];
  const script = String.raw`Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public class WinEnum {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
 public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr lp);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
 [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out RECT rect, int size);
 [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out int value, int size);
 public static string Run() { var rows = new System.Collections.Generic.List<string>(); EnumWindows((h, l) => { if(!IsWindowVisible(h) || IsIconic(h)) return true; int cloaked; if(DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true; RECT r; if(DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) return true; if(r.Right<=r.Left || r.Bottom<=r.Top) return true; uint pid; GetWindowThreadProcessId(h,out pid); rows.Add(String.Format("{{\"x\":{0},\"y\":{1},\"width\":{2},\"height\":{3},\"pid\":{4}}}",r.Left,r.Top,r.Right-r.Left,r.Bottom-r.Top,pid)); return true; }, IntPtr.Zero); return "["+String.Join(",",rows)+"]"; }
}
'@; [WinEnum]::Run()`;
  try {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim();
    const windows = JSON.parse(output || '[]');
    const overlay = win._displayBounds;
    const display = screen.getDisplayMatching(overlay);
    return windows.filter((w) => w.pid !== process.pid).map((w) => {
      const physical = { x: w.x, y: w.y, width: w.width, height: w.height };
      const dip = screen.screenToDipRect(display, physical);
      const left = Math.max(overlay.x, dip.x), top = Math.max(overlay.y, dip.y);
      const right = Math.min(overlay.x + overlay.width, dip.x + dip.width);
      const bottom = Math.min(overlay.y + overlay.height, dip.y + dip.height);
      if (right <= left || bottom <= top) return null;
      return { x: left - overlay.x, y: top - overlay.y, w: right - left, h: bottom - top, title: w.title };
    }).filter(Boolean);
  } catch (error) {
    console.warn('SnapGuide: window enumeration failed:', error.message);
    return [];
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

function imageBuffer(dataUrl) {
  const match = /^data:image\/(png|jpeg|jpg);base64,([\s\S]+)$/i.exec(String(dataUrl || ''));
  if (!match) throw new Error('Expected a base64 PNG or JPEG data URL.');
  return { buffer: Buffer.from(match[2], 'base64'), format: match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase() };
}

function registerIpcHandlers() {
  ipcMain.on('overlay:done', (_event, payload = {}) => {
    if (!overlaySessionActive) return;
    overlaySessionActive = false;
    const wins = [...overlayWins];
    const hidden = (wins[0] && wins[0]._hiddenWins) || [];
    for (const win of wins) if (!win.isDestroyed()) win.close();
    overlayWins.clear(); overlayWin = null;
    if (payload && payload.dataUrl) handleCapture(payload.dataUrl, payload.options || {});
    restoreWindows(hidden.filter((item) => item !== homeWin && !editorWins.has(item) && !guideWins.has(item)));
  });

  ipcMain.on('overlay:lock', (event) => {
    const selected = BrowserWindow.fromWebContents(event.sender);
    if (!selected || !overlayWins.has(selected)) return;
    for (const other of [...overlayWins]) {
      if (other !== selected && !other.isDestroyed()) other.close();
    }
    overlayWins.clear();
    overlayWins.add(selected);
    overlayWin = selected;
  });

  ipcMain.handle('overlay:getWindowRects', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return getWindowRectsForOverlay(win);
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
      const decoded = imageBuffer(dataUrl);
      const settings = loadSettings();
      const format = settings.imageFormat === 'jpg' ? 'jpg' : 'png';
      let buffer = decoded.buffer;
      if (format !== decoded.format) {
        const image = nativeImage.createFromBuffer(decoded.buffer);
        if (image.isEmpty()) throw new Error('Bilddaten konnten nicht gelesen werden.');
        buffer = format === 'jpg' ? image.toJPEG(90) : image.toPNG();
      }
      const baseName = path.basename(String(defaultName || `snapguide-${Date.now()}`)).replace(/\.(png|jpe?g)$/i, '') || 'snapguide';
      const folder = settings.saveFolder || path.join(app.getPath('pictures'), 'SnapGuide');
      try { fs.mkdirSync(folder, { recursive: true }); } catch (_) {}
      const result = await dialog.showSaveDialog({
        defaultPath: path.join(folder, `${baseName}.${format}`),
        filters: [{ name: format.toUpperCase(), extensions: [format] }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      fs.writeFileSync(result.filePath, buffer);
      addScreenshotHistory(result.filePath);
      return { ok: true, canceled: false, filePath: result.filePath, path: result.filePath };
    } catch (error) { return { error: error.message }; }
  });

  ipcMain.handle('history:list', () => {
    try {
      const entries = readScreenshotHistory().filter((item) => { try { return fs.statSync(item.filePath).isFile(); } catch (_) { return false; } }).slice(0, 30);
      const result = entries.map((item) => {
        const image = nativeImage.createFromPath(item.filePath);
        if (image.isEmpty()) return null;
        return { name: item.name || path.basename(item.filePath), filePath: item.filePath, savedAt: item.savedAt, dataUrl: image.resize({ width: 240, height: 150, quality: 'good' }).toDataURL() };
      }).filter(Boolean);
      return result;
    } catch (error) { console.warn('SnapGuide: screenshot history could not be read:', error.message); return []; }
  });
  ipcMain.handle('history:open', (_event, filePath) => {
    try {
      const resolved = path.resolve(String(filePath || ''));
      const allowed = readScreenshotHistory().some((item) => path.resolve(item.filePath) === resolved);
      if (!allowed || !fs.statSync(resolved).isFile()) return { ok: false, error: 'Aufnahme nicht gefunden.' };
      const image = nativeImage.createFromPath(resolved);
      if (image.isEmpty()) throw new Error('Datei ist kein lesbares Bild.');
      openEditor(image.toDataURL());
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message }; }
  });
  ipcMain.handle('history:openFolder', async () => {
    try {
      const folder = loadSettings().saveFolder || path.join(app.getPath('pictures'), 'SnapGuide');
      fs.mkdirSync(folder, { recursive: true });
      const error = await shell.openPath(folder);
      return error ? { ok: false, error } : { ok: true };
    } catch (error) { return { ok: false, error: error.message }; }
  });
  ipcMain.handle('history:clear', () => {
    try { fs.writeFileSync(historyPath(), '[]\n', 'utf8'); return { ok: true }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
  ipcMain.handle('app:consumeReleaseNotes', () => {
    try {
      const settings = loadSettings();
      if (settings.lastSeenVersion === APP_VERSION) return null;
      let legacySettingsPresent = false;
      try {
        const stored = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
        legacySettingsPresent = ['shortcuts', 'timerDuration', 'imageFormat', 'saveFolder', 'quickSave', 'autoCheckUpdates', 'skippedVersion'].some((key) => Object.prototype.hasOwnProperty.call(stored, key));
      } catch (_) {}
      const previous = settings.lastSeenVersion || (legacySettingsPresent && APP_VERSION === '1.0.4' ? '1.0.3' : null);
      settings.lastSeenVersion = APP_VERSION;
      if (!saveSettings(settings) || !previous || previous === APP_VERSION) return null;
      return { version: APP_VERSION, previousVersion: previous, notes: ['Aufzeichnung: Stopp-Popup (Fertig/Abbrechen) und Schrittzähler reagieren wieder.', 'Neu: Fenster aufnehmen als eigene Aktion (Karte, Tray, Tastenkürzel).', 'Neu: Schnellkopieren in die Zwischenablage; Bildformat gilt auch beim Speichern im Editor.', 'Behoben: PDF-Export großer Anleitungen, Zuschnitt im Editor, Sonderzeichen in Schritt-Titeln, Multi-Monitor-Zuordnung.'] };
    } catch (error) { console.warn('SnapGuide: release notes could not be recorded:', error.message); return null; }
  });
  ipcMain.handle('file:exportPdf', async (_event, { html, defaultName } = {}) => {
    let pdfWin;
    let tempFile = null;
    try {
      const result = await dialog.showSaveDialog({
        defaultPath: defaultName || 'snapguide.pdf',
        filters: [{ name: 'PDF', extensions: ['pdf'] }]
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      // Ueber eine Temp-Datei laden: data:-URLs sind auf ca. 2 MB begrenzt, Anleitungen mit
      // mehreren Screenshots sind deutlich groesser.
      tempFile = path.join(os.tmpdir(), `snapguide-export-${process.pid}-${Date.now()}.html`);
      fs.writeFileSync(tempFile, String(html || ''), 'utf8');
      pdfWin = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
      await pdfWin.loadFile(tempFile);
      const data = await pdfWin.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
      fs.writeFileSync(result.filePath, data);
      return { canceled: false, filePath: result.filePath };
    } catch (error) { return { error: error.message }; }
    finally {
      if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy();
      if (tempFile) { try { fs.unlinkSync(tempFile); } catch (_) {} }
    }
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
  ipcMain.handle('app:getSettings', () => ({ ...loadSettings(), autostart: getAutostart(), version: APP_VERSION, packaged: app.isPackaged }));
  ipcMain.handle('app:saveSettings', (_event, incoming) => {
    try {
      if (!incoming || typeof incoming !== 'object') return { ok: false, error: 'Ungültige Einstellungen.' };
      const checked = validateShortcuts(incoming.shortcuts || {});
      if (!checked.valid) return { ok: false, error: checked.error };
      if (![3, 5, 10].includes(Number(incoming.timerDuration))) return { ok: false, error: 'Timer-Dauer muss 3, 5 oder 10 Sekunden betragen.' };
      if (!['png', 'jpg'].includes(incoming.imageFormat)) return { ok: false, error: 'Bildformat muss PNG oder JPG sein.' };
      const theme = ['system', 'light', 'dark'].includes(incoming.theme) ? incoming.theme : 'system';
      const autostart = setAutostart(Boolean(incoming.autostart));
      const settings = { ...loadSettings(), shortcuts: checked.shortcuts, timerDuration: Number(incoming.timerDuration), imageFormat: incoming.imageFormat, saveFolder: typeof incoming.saveFolder === 'string' ? incoming.saveFolder : '', quickSave: Boolean(incoming.quickSave), quickCopy: Boolean(incoming.quickCopy), autoCheckUpdates: Boolean(incoming.autoCheckUpdates), theme };
      settings.autostart = app.isPackaged ? autostart : Boolean(incoming.autostart);
      const previousShortcuts = { ...shortcuts };
      Object.assign(shortcuts, checked.shortcuts);
      const registrationErrors = registerShortcuts();
      if (registrationErrors.length) { Object.assign(shortcuts, previousShortcuts); registerShortcuts(); return { ok: false, error: registrationErrors.join('\n') }; }
      if (!saveSettings(settings)) { Object.assign(shortcuts, previousShortcuts); registerShortcuts(); return { ok: false, error: 'Einstellungen konnten nicht gespeichert werden.' }; }
      updateTray();
      return registrationErrors.length ? { ok: false, warning: registrationErrors.join('\n'), autostart } : { ok: true, autostart };
    } catch (error) { return { ok: false, error: error.message || 'Einstellungen konnten nicht gespeichert werden.' }; }
  });
  ipcMain.handle('settings:chooseFolder', async () => {
    try { const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }); return result.canceled ? null : (result.filePaths[0] || null); }
    catch (error) { return { error: error.message }; }
  });
  ipcMain.handle('app:getAutostart', () => getAutostart());
  ipcMain.handle('app:setAutostart', (_event, enabled) => setAutostart(enabled));
  ipcMain.on('settings:open', () => openSettings());
  ipcMain.handle('app:getVersion', () => APP_VERSION);
  ipcMain.handle('app:openReleases', async () => { try { await shell.openExternal('https://github.com/Markimark09/SnapGuide/releases'); return { ok: true }; } catch (error) { return { ok: false, message: error.message }; } });
  ipcMain.on('app:action', (_event, action) => {
    if (action === 'region') startRegionCapture();
    else if (action === 'window') startRegionCapture('window');
    else if (action === 'full') captureFullscreen();
    else if (action === 'record') toggleRecording();
    else if (action === 'timer') startTimedCapture(loadSettings().timerDuration || 3);
    else if (action === 'timer5') startTimedCapture(5);
  });
}

function registerShortcuts() {
  globalShortcut.unregisterAll();
  const errors = [];
  if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland') {
    console.warn('SnapGuide: globale Tastenkürzel können unter Wayland eingeschränkt sein.');
  }
  for (const [action, accelerator] of Object.entries(shortcuts)) {
    try {
      const registered = globalShortcut.register(accelerator, () => {
        if (action === 'region') startRegionCapture();
        else if (action === 'window') startRegionCapture('window');
        else if (action === 'full') captureFullscreen();
        else if (action === 'record') toggleRecording();
        else if (action === 'timer') startTimedCapture(loadSettings().timerDuration || 3);
      });
      if (!registered) {
        const message = `Tastenkürzel konnte nicht registriert werden: ${accelerator}`;
        console.warn('SnapGuide:', message); errors.push(message);
      }
    } catch (error) {
      const message = `Registrierung fehlgeschlagen (${accelerator}): ${error.message}`;
      console.warn('SnapGuide:', message); errors.push(message);
    }
  }
  return errors;
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Bereich aufnehmen', click: () => startRegionCapture() },
    { label: 'Fenster aufnehmen', click: () => startRegionCapture('window') },
    { label: 'Vollbild aufnehmen', click: () => captureFullscreen() },
    { label: 'Timer-Screenshot', submenu: [
      { label: 'In 3 Sekunden', click: () => startTimedCapture(3) },
      { label: 'In 5 Sekunden', click: () => startTimedCapture(5) }
    ] },
    { type: 'separator' },
    { label: recorder.active ? 'Aufzeichnung stoppen' : 'Aufzeichnung starten', click: () => toggleRecording() },
    { type: 'separator' },
    { label: 'Schnellkopieren (Zwischenablage)', type: 'checkbox', checked: Boolean(loadSettings().quickCopy), click: (item) => { const settings = loadSettings(); settings.quickCopy = item.checked; saveSettings(settings); updateTray(); } },
    { label: 'Schnellspeichern', type: 'checkbox', checked: Boolean(loadSettings().quickSave), click: (item) => { const settings = loadSettings(); settings.quickSave = item.checked; saveSettings(settings); updateTray(); } },
    { label: 'Automatisch nach Updates suchen', type: 'checkbox', checked: loadSettings().autoCheckUpdates !== false, click: (item) => { const settings = loadSettings(); settings.autoCheckUpdates = item.checked; saveSettings(settings); updateTray(); } },
    {
      label: process.platform === 'win32' ? 'Mit Windows starten' : 'Mit System starten',
      type: 'checkbox',
      checked: getAutostart(),
      click: (item) => setAutostart(item.checked)
    },
    { type: 'separator' },
    { label: 'Nach Updates suchen…', click: () => { if (updater) void updater.checkNow(true); } },
    { label: 'Einstellungen…', click: () => openSettings() },
    { label: `SnapGuide v${APP_VERSION}`, enabled: false },
    { type: 'separator' },
    { label: 'SnapGuide öffnen', click: () => showHome() },
    { label: 'Beenden', click: () => { isQuitting = true; app.quit(); } }
  ]);
}

function updateTray(tooltip) {
  if (!tray) return;
  try { if (tooltip) tray.setToolTip(`SnapGuide – ${tooltip}`); else tray.setToolTip(`SnapGuide v${APP_VERSION}`); tray.setContextMenu(buildTrayMenu()); }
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
    applySavedShortcuts();
    registerShortcuts();
    updater = createUpdater({ getSettings: loadSettings, saveSettings, updateTray });
    updater.registerIpc();
    updater.start();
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

module.exports = { getAutostart, setAutostart, loadSettings, saveSettings, validateShortcuts };