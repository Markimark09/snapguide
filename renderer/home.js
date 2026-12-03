'use strict';
const statusEl = document.getElementById('update-status');
const progress = document.getElementById('update-progress');
const install = document.getElementById('install-update');
const text = (message) => { if (statusEl) statusEl.textContent = String(message || ''); };
let historyItems = [];
async function refreshHistory() {
  const list = document.getElementById('history-list');
  try {
    historyItems = await window.api.listScreenshotHistory();
    renderHistory();
  } catch (error) { list.textContent = `Verlauf konnte nicht geladen werden: ${error.message}`; }
}
function renderHistory() {
  const list = document.getElementById('history-list');
  const query = document.getElementById('history-search').value.trim().toLocaleLowerCase('de');
  const items = historyItems.filter((item) => item.name.toLocaleLowerCase('de').includes(query));
  list.replaceChildren();
  if (!items.length) { const empty = document.createElement('span'); empty.className='history-empty'; empty.textContent = historyItems.length ? 'Keine passenden Aufnahmen.' : 'Noch keine gespeicherten Screenshots.'; list.appendChild(empty); return; }
  for (const item of items) {
    const button = document.createElement('button'); button.type='button'; button.className='history-item'; button.title=item.name;
    const img = document.createElement('img'); img.src=item.dataUrl; img.alt='';
    const name=document.createElement('span'); name.textContent=item.name;
    button.append(img,name);
    button.addEventListener('click', async () => { const result=await window.api.openHistoryImage(item.filePath); if (!result || !result.ok) text(result && result.error || 'Aufnahme konnte nicht geöffnet werden.'); });
    list.appendChild(button);
  }
}

async function start() {
  try {
    const version = await window.api.getVersion();
    document.getElementById('app-version').textContent = `v${version}`;
    const settings = await window.api.getSettings();
    await refreshHistory();
    window.api.onHistoryChanged(() => { void refreshHistory(); });
    document.getElementById('history-search').addEventListener('input', renderHistory);
    document.getElementById('open-folder').addEventListener('click', async () => { const result=await window.api.openScreenshotFolder(); if (result && !result.ok) text(result.error); });
    document.getElementById('clear-history').addEventListener('click', async () => { const result=await window.api.clearScreenshotHistory(); if (result && result.ok) { historyItems=[]; renderHistory(); } else text(result && result.error || 'Verlauf konnte nicht geleert werden.'); });
    const notes=await window.api.consumeReleaseNotes();
    if (notes) { const panel=document.getElementById('release-notes-panel'); document.getElementById('release-notes-title').textContent=`Neu in Version ${notes.version}`; const ul=document.getElementById('release-notes-list'); for (const item of notes.notes || []) { const li=document.createElement('li'); li.textContent=item; ul.appendChild(li); } panel.hidden=false; document.getElementById('close-release-notes').addEventListener('click', () => { panel.hidden=true; }); }
    if (settings && settings.packaged === false) text('Updates sind im Entwicklungsmodus deaktiviert.');
    if (settings && settings.shortcuts) {
      const labels = { region: 'k-region', full: 'k-full', record: 'k-record' };
      for (const [action, id] of Object.entries(labels)) { const element = document.getElementById(id); if (element) element.textContent = settings.shortcuts[action] || element.textContent; }
    }
    for (const [id, action] of [['c-region','region'],['c-full','full'],['c-record','record']]) document.getElementById(id).addEventListener('click', () => window.api.action(action));
    document.getElementById('release-notes').addEventListener('click', (event) => { event.preventDefault(); window.api.openReleases(); });
    document.getElementById('check-updates').addEventListener('click', async () => { text('Suche nach Updates…'); const result = await window.api.checkForUpdates(); if (result && result.message) text(result.message); });
    install.addEventListener('click', async () => { const result = await window.api.installUpdate(); if (result && result.message) text(result.message); });
    window.api.onManualUpdateResult((result) => text(result.message));
    window.api.onUpdateStatus((data) => {
      if (!data) return;
      if (data.status === 'checking') text('Suche nach Updates…');
      else if (data.status === 'available') text(`Version ${data.version} ist verfügbar. Auswahl im Dialog.`);
      else if (data.status === 'not-available') text('SnapGuide ist auf dem neuesten Stand.');
      else if (data.status === 'progress') { progress.hidden = false; progress.value = Math.max(0, Math.min(100, Number(data.percent) || 0)); text(`Update wird geladen: ${Math.floor(progress.value)}%`); }
      else if (data.status === 'downloaded') { progress.hidden = true; install.hidden = false; text(`Version ${data.version} wurde heruntergeladen.`); }
      else if (data.status === 'dev') text(data.message || 'Updates sind im Entwicklungsmodus deaktiviert.');
      else if (data.status === 'error') text(data.message || 'Update-Prüfung fehlgeschlagen.');
    });
    if (!settings || !settings.version) text('SnapGuide ist bereit.');
  } catch (error) { text(`Update-Informationen konnten nicht geladen werden: ${error.message}`); }
}
void start();
