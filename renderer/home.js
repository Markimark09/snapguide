'use strict';

// Keep the renderer usable even if one optional element or IPC initialization fails.
const api = window.api || {};
const byId = (id) => document.getElementById(id);
const statusEl = byId('update-status');
const progressEl = byId('update-progress');
const installEl = byId('install-update');
let historyItems = [];

function showStatus(message) {
  if (statusEl) statusEl.textContent = String(message || '');
}
function reportError(action, error) {
  const detail = error && error.message ? error.message : String(error || 'Unbekannter Fehler');
  showStatus(`${action}: ${detail}`);
  console.error(`SnapGuide ${action}:`, error);
}
function on(id, event, fn) {
  try {
    const element = byId(id);
    if (!element) {
      console.warn(`SnapGuide: Element #${id} fehlt; Listener ${event} ausgelassen.`);
      return false;
    }
    element.addEventListener(event, fn);
    return true;
  } catch (error) {
    reportError(`Initialisierung von #${id} (${event}) fehlgeschlagen`, error);
    return false;
  }
}
function bindApiEvent(method, callback) {
  try {
    if (typeof api[method] === 'function') api[method](callback);
    else console.warn(`SnapGuide: window.api.${method} ist nicht verfügbar.`);
  } catch (error) { reportError(`IPC-Listener ${method} konnte nicht initialisiert werden`, error); }
}

function bindCaptureCard(id, action) {
  const invoke = () => {
    try {
      if (typeof api.action !== 'function') throw new Error('Aufnahmefunktion ist nicht verfügbar.');
      api.action(action);
    } catch (error) { reportError('Aufnahme konnte nicht gestartet werden', error); }
  };
  on(id, 'click', invoke);
  on(id, 'keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); invoke(); }
  });
}

function renderHistory() {
  try {
    const list = byId('history-list');
    const search = byId('history-search');
    if (!list || !search) return;
    const query = search.value.trim().toLocaleLowerCase('de');
    const items = historyItems.filter((item) => String(item.name || '').toLocaleLowerCase('de').includes(query));
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('span');
      empty.className = 'history-empty';
      empty.textContent = historyItems.length ? 'Keine passenden Aufnahmen.' : 'Noch keine gespeicherten Screenshots.';
      list.appendChild(empty);
      return;
    }
    for (const item of items) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'history-item'; button.title = item.name || '';
      const image = document.createElement('img'); image.src = item.dataUrl; image.alt = '';
      const name = document.createElement('span'); name.textContent = item.name || '';
      button.append(image, name);
      button.addEventListener('click', async () => {
        try {
          const result = await api.openHistoryImage(item.filePath);
          if (!result || !result.ok) showStatus(result && result.error || 'Aufnahme konnte nicht geöffnet werden.');
        } catch (error) { reportError('Aufnahme konnte nicht geöffnet werden', error); }
      });
      list.appendChild(button);
    }
  } catch (error) { reportError('Screenshot-Verlauf konnte nicht angezeigt werden', error); }
}

async function refreshHistory() {
  const list = byId('history-list');
  try {
    if (typeof api.listScreenshotHistory !== 'function') throw new Error('Verlaufsfunktion ist nicht verfügbar.');
    const result = await api.listScreenshotHistory();
    historyItems = Array.isArray(result) ? result : [];
    renderHistory();
  } catch (error) {
    if (list) list.textContent = `Verlauf konnte nicht geladen werden: ${error.message || error}`;
  }
}

// Primary controls are wired immediately; asynchronous startup cannot prevent their handlers.
try {
  bindCaptureCard('c-region', 'region');
  bindCaptureCard('c-full', 'full');
  bindCaptureCard('c-timer', 'timer');
  bindCaptureCard('c-record', 'record');
} catch (error) { reportError('Aufnahmeaktionen konnten nicht vollständig initialisiert werden', error); }

try {
  on('history-search', 'input', renderHistory);
  on('open-folder', 'click', async () => {
    try {
      const result = await api.openScreenshotFolder();
      if (result && !result.ok) showStatus(result.error || 'Screenshot-Ordner konnte nicht geöffnet werden.');
    } catch (error) { reportError('Screenshot-Ordner konnte nicht geöffnet werden', error); }
  });
  on('clear-history', 'click', async () => {
    try {
      const result = await api.clearScreenshotHistory();
      if (result && result.ok) { historyItems = []; renderHistory(); }
      else showStatus(result && result.error || 'Verlauf konnte nicht geleert werden.');
    } catch (error) { reportError('Verlauf konnte nicht geleert werden', error); }
  });
} catch (error) { reportError('Verlaufs-Steuerelemente konnten nicht initialisiert werden', error); }

try {
  on('release-notes', 'click', async (event) => {
    event.preventDefault();
    try {
      const result = await api.openReleases();
      if (result && !result.ok) showStatus(result.message || 'Release-Seite konnte nicht geöffnet werden.');
    } catch (error) { reportError('Release-Seite konnte nicht geöffnet werden', error); }
  });
  on('check-updates', 'click', async () => {
    showStatus('Suche nach Updates…');
    try { const result = await api.checkForUpdates(); if (result && result.message) showStatus(result.message); }
    catch (error) { reportError('Update-Prüfung fehlgeschlagen', error); }
  });
  on('install-update', 'click', async () => {
    try { const result = await api.installUpdate(); if (result && result.message) showStatus(result.message); }
    catch (error) { reportError('Update-Installation fehlgeschlagen', error); }
  });
  on('close-release-notes', 'click', () => {
    const panel = byId('release-notes-panel');
    if (panel) panel.hidden = true;
  });
} catch (error) { reportError('Update-/Release-Steuerelemente konnten nicht initialisiert werden', error); }

bindApiEvent('onHistoryChanged', () => { void refreshHistory(); });
bindApiEvent('onManualUpdateResult', (result) => showStatus(result && result.message));
bindApiEvent('onUpdateStatus', (data) => {
  try {
    if (!data) return;
    if (data.status === 'checking') showStatus('Suche nach Updates…');
    else if (data.status === 'available') showStatus(`Version ${data.version} ist verfügbar. Auswahl im Dialog.`);
    else if (data.status === 'not-available') showStatus('SnapGuide ist auf dem neuesten Stand.');
    else if (data.status === 'progress') {
      if (progressEl) { progressEl.hidden = false; progressEl.value = Math.max(0, Math.min(100, Number(data.percent) || 0)); }
      showStatus(`Update wird geladen: ${Math.floor(Number(data.percent) || 0)}%`);
    } else if (data.status === 'downloaded') {
      if (progressEl) progressEl.hidden = true;
      if (installEl) installEl.hidden = false;
      showStatus(`Version ${data.version} wurde heruntergeladen.`);
    } else if (data.status === 'dev') showStatus(data.message || 'Updates sind im Entwicklungsmodus deaktiviert.');
    else if (data.status === 'error') showStatus(data.message || 'Update-Prüfung fehlgeschlagen.');
  } catch (error) { reportError('Update-Status konnte nicht angezeigt werden', error); }
});

async function start() {
  try {
    if (typeof api.getVersion === 'function') {
      const version = await api.getVersion();
      const versionEl = byId('app-version');
      if (versionEl) versionEl.textContent = `v${version}`;
    }
  } catch (error) { reportError('Versionsinformation konnte nicht geladen werden', error); }

  let settings = null;
  try { if (typeof api.getSettings === 'function') settings = await api.getSettings(); }
  catch (error) { reportError('Einstellungen konnten nicht geladen werden', error); }

  await refreshHistory();
  try {
    if (typeof api.consumeReleaseNotes !== 'function') return;
    const notes = await api.consumeReleaseNotes();
    if (!notes) return;
    const panel = byId('release-notes-panel');
    const title = byId('release-notes-title');
    const list = byId('release-notes-list');
    if (title) title.textContent = `Neu in Version ${notes.version}`;
    if (list) {
      list.replaceChildren();
      for (const item of notes.notes || []) { const li = document.createElement('li'); li.textContent = item; list.appendChild(li); }
    }
    if (panel) panel.hidden = false;
  } catch (error) { reportError('Versionshinweise konnten nicht geladen werden', error); }

  try {
    if (settings && settings.packaged === false) showStatus('Updates sind im Entwicklungsmodus deaktiviert.');
    if (settings && settings.shortcuts) {
      const labels = { region: 'k-region', full: 'k-full', timer: 'k-timer', record: 'k-record' };
      for (const [action, id] of Object.entries(labels)) {
        const element = byId(id);
        if (element && settings.shortcuts[action]) element.textContent = settings.shortcuts[action];
      }
    }
    if (!settings || !settings.version) showStatus('SnapGuide ist bereit.');
  } catch (error) { reportError('Startseiteneinstellungen konnten nicht angewendet werden', error); }
}

try { void start().catch((error) => reportError('Startseite konnte nicht vollständig initialisiert werden', error)); }
catch (error) { reportError('Startseite konnte nicht gestartet werden', error); }
