'use strict';
const DEFAULTS = Object.freeze({ region: 'CommandOrControl+Shift+S', full: 'CommandOrControl+Shift+F', record: 'CommandOrControl+Shift+R', timer: 'CommandOrControl+Shift+T', window: 'CommandOrControl+Alt+W' });
const form = document.getElementById('settings-form');
const message = document.getElementById('settings-message');
const updateMessage = document.getElementById('update-message');
const inputIds = { region: 'shortcut-region', full: 'shortcut-full', record: 'shortcut-record', timer: 'shortcut-timer', window: 'shortcut-window' };
function showMessage(value, error = false) { message.textContent = value || ''; message.classList.toggle('error', error); }
function collectShortcuts() { return Object.fromEntries(Object.entries(inputIds).map(([key, id]) => [key, document.getElementById(id).value.trim()])); }
function localValidate(shortcuts) {
  const pattern = /^(?:(?:CommandOrControl|Command|Control|Ctrl|Alt|Option|Shift|Super|Meta)\+)*(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Space|Tab|Escape|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|PrintScreen|Plus|Minus)$/;
  const seen = new Set();
  for (const [key, value] of Object.entries(shortcuts)) {
    if (!pattern.test(value)) return `Ungültiges Tastenkürzel für ${key}: ${value}`;
    const normalized = value.toLowerCase().replace(/commandorcontrol|ctrl/g, 'control').split('+').sort().join('+');
    if (seen.has(normalized)) return `Tastenkürzel für ${key} ist doppelt vergeben.`;
    seen.add(normalized);
  }
  return '';
}
async function initialize() {
  try {
    const settings = await window.api.getSettings();
    Object.entries(inputIds).forEach(([key, id]) => { document.getElementById(id).value = (settings.shortcuts || DEFAULTS)[key] || DEFAULTS[key]; });
    document.getElementById('save-folder').value = settings.saveFolder || '';
    document.getElementById('image-format').value = settings.imageFormat || 'png';
    document.getElementById('timer-duration').value = String(settings.timerDuration || 3);
    document.getElementById('quick-save').checked = Boolean(settings.quickSave);
    document.getElementById('quick-copy').checked = Boolean(settings.quickCopy);
    document.getElementById('autostart').checked = Boolean(settings.autostart);
    document.getElementById('auto-updates').checked = settings.autoCheckUpdates !== false;
    document.getElementById('theme').value = ['system','light','dark'].includes(settings.theme) ? settings.theme : 'system';
  } catch (error) { showMessage(`Einstellungen konnten nicht geladen werden: ${error.message}`, true); }
}
document.getElementById('theme').addEventListener('change', (event) => {
  const theme = event.target.value;
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
});
document.getElementById('reset-shortcuts').addEventListener('click', () => { Object.entries(inputIds).forEach(([key, id]) => { document.getElementById(id).value = DEFAULTS[key]; }); showMessage('Standard-Tastenkürzel wiederhergestellt.'); });
document.getElementById('choose-folder').addEventListener('click', async () => {
  try { const folder = await window.api.chooseFolder(); if (folder && typeof folder === 'string') document.getElementById('save-folder').value = folder; else if (folder && folder.error) showMessage(folder.error, true); }
  catch (error) { showMessage(`Ordnerauswahl fehlgeschlagen: ${error.message}`, true); }
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const shortcuts = collectShortcuts();
    const invalid = localValidate(shortcuts);
    if (invalid) { showMessage(invalid, true); return; }
    const result = await window.api.saveSettings({ shortcuts, saveFolder: document.getElementById('save-folder').value, imageFormat: document.getElementById('image-format').value, timerDuration: Number(document.getElementById('timer-duration').value), quickSave: document.getElementById('quick-save').checked, quickCopy: document.getElementById('quick-copy').checked, autostart: document.getElementById('autostart').checked, autoCheckUpdates: document.getElementById('auto-updates').checked, theme: document.getElementById('theme').value });
    if (!result || !result.ok) showMessage(result && (result.warning || result.error) || 'Einstellungen konnten nicht gespeichert werden.', true);
    else showMessage('Einstellungen gespeichert.');
  } catch (error) { showMessage(`Speichern fehlgeschlagen: ${error.message}`, true); }
});
window.api.onUpdateStatus((data) => { if (data && updateMessage) updateMessage.textContent = `Update-Status: ${data.message || data.status || 'bereit'}${data.percent !== undefined ? ` (${Math.floor(data.percent)}%)` : ''}`; });
void initialize();
