'use strict';
const statusEl = document.getElementById('update-status');
const progress = document.getElementById('update-progress');
const install = document.getElementById('install-update');
const text = (message) => { if (statusEl) statusEl.textContent = String(message || ''); };
async function start() {
  try {
    const version = await window.api.getVersion();
    document.getElementById('app-version').textContent = `v${version}`;
    const settings = await window.api.getSettings();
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
