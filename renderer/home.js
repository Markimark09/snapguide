'use strict';

const api = window.api;
const byId = (id) => document.getElementById(id);
const statusEl = byId('update-status');
const progress = byId('update-progress');
const installButton = byId('install-update');
let historyItems = [];

function showStatus(message) {
  if (statusEl) statusEl.textContent = String(message || '');
}
function reportError(action, error) {
  const detail = error && error.message ? error.message : String(error || 'Unbekannter Fehler');
  showStatus(`${action}: ${detail}`);
  console.error(`SnapGuide ${action}:`, error);
}

// Aufnahmeaktionen werden synchron beim Laden der Seite gebunden, bevor irgendein
// asynchroner Einstellungs-/Verlaufsaufruf gestartet wird.
function bindCaptureCard(id, action) {
  const element = byId(id);
  if (!element) return;
  const invoke = () => {
    try { api.action(action); }
    catch (error) { reportError('Aufnahme konnte nicht gestartet werden', error); }
  };
  element.addEventListener('click', invoke);
  element.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); invoke(); }
  });
}
bindCaptureCard('c-region', 'region');
bindCaptureCard('c-full', 'full');
bindCaptureCard('c-window', 'window');
bindCaptureCard('c-timer', 'timer');
bindCaptureCard('c-record', 'record');

function renderHistory() {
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
}

async function refreshHistory() {
  const list = byId('history-list');
  try {
    historyItems = await api.listScreenshotHistory();
    if (!Array.isArray(historyItems)) historyItems = [];
    renderHistory();
  } catch (error) {
    if (list) list.textContent = `Verlauf konnte nicht geladen werden: ${error.message || error}`;
  }
}

// Alle Bedienelemente werden ebenfalls vor start() und seinen ersten await-Aufrufen gebunden.
byId('history-search')?.addEventListener('input', renderHistory);
byId('open-folder')?.addEventListener('click', async () => {
  try { const result = await api.openScreenshotFolder(); if (result && !result.ok) showStatus(result.error); }
  catch (error) { reportError('Screenshot-Ordner konnte nicht geöffnet werden', error); }
});
byId('clear-history')?.addEventListener('click', async () => {
  try {
    const result = await api.clearScreenshotHistory();
    if (result && result.ok) { historyItems = []; renderHistory(); }
    else showStatus(result && result.error || 'Verlauf konnte nicht geleert werden.');
  } catch (error) { reportError('Verlauf konnte nicht geleert werden', error); }
});
byId('release-notes')?.addEventListener('click', async (event) => {
  event.preventDefault();
  try { const result = await api.openReleases(); if (result && !result.ok) showStatus(result.message); }
  catch (error) { reportError('Release-Seite konnte nicht geöffnet werden', error); }
});
byId('check-updates')?.addEventListener('click', async () => {
  showStatus('Suche nach Updates…');
  try { const result = await api.checkForUpdates(); if (result && result.message) showStatus(result.message); }
  catch (error) { reportError('Update-Prüfung fehlgeschlagen', error); }
});
installButton?.addEventListener('click', async () => {
  try { const result = await api.installUpdate(); if (result && result.message) showStatus(result.message); }
  catch (error) { reportError('Update-Installation fehlgeschlagen', error); }
});
api.onHistoryChanged(() => { void refreshHistory(); });
api.onManualUpdateResult((result) => showStatus(result && result.message));
api.onUpdateStatus((data) => {
  if (!data) return;
  if (data.status === 'checking') showStatus('Suche nach Updates…');
  else if (data.status === 'available') showStatus(`Version ${data.version} ist verfügbar. Auswahl im Dialog.`);
  else if (data.status === 'not-available') showStatus('SnapGuide ist auf dem neuesten Stand.');
  else if (data.status === 'progress') {
    if (progress) { progress.hidden = false; progress.value = Math.max(0, Math.min(100, Number(data.percent) || 0)); }
    showStatus(`Update wird geladen: ${Math.floor(Number(data.percent) || 0)}%`);
  } else if (data.status === 'downloaded') {
    if (progress) progress.hidden = true;
    if (installButton) installButton.hidden = false;
    showStatus(`Version ${data.version} wurde heruntergeladen.`);
  } else if (data.status === 'dev') showStatus(data.message || 'Updates sind im Entwicklungsmodus deaktiviert.');
  else if (data.status === 'error') showStatus(data.message || 'Update-Prüfung fehlgeschlagen.');
});

async function start() {
  try {
    const version = await api.getVersion();
    const versionEl = byId('app-version');
    if (versionEl) versionEl.textContent = `v${version}`;
  } catch (error) { reportError('Versionsinformation konnte nicht geladen werden', error); }

  let settings = null;
  try { settings = await api.getSettings(); }
  catch (error) { reportError('Einstellungen konnten nicht geladen werden', error); }

  await refreshHistory();
  try {
    const notes = await api.consumeReleaseNotes();
    if (notes) {
      const panel = byId('release-notes-panel');
      const title = byId('release-notes-title');
      const list = byId('release-notes-list');
      if (title) title.textContent = `Neu in Version ${notes.version}`;
      if (list) {
        list.replaceChildren();
        for (const item of notes.notes || []) { const li = document.createElement('li'); li.textContent = item; list.appendChild(li); }
      }
      if (panel) panel.hidden = false;
      byId('close-release-notes')?.addEventListener('click', () => { if (panel) panel.hidden = true; });
    }
  } catch (error) { reportError('Versionshinweise konnten nicht geladen werden', error); }

  if (settings && settings.packaged === false) showStatus('Updates sind im Entwicklungsmodus deaktiviert.');
  if (settings && settings.shortcuts) {
    const labels = { region: 'k-region', full: 'k-full', record: 'k-record' };
    for (const [action, id] of Object.entries(labels)) {
      const element = byId(id);
      if (element) element.textContent = settings.shortcuts[action] || element.textContent;
    }
  }
  if (!settings || !settings.version) showStatus('SnapGuide ist bereit.');
}
void start().catch((error) => reportError('Startseite konnte nicht vollständig initialisiert werden', error));
