'use strict';
const DEFAULT_SHORTCUTS = Object.freeze({
  region: 'CommandOrControl+Shift+S',
  full: 'CommandOrControl+Shift+F',
  record: 'CommandOrControl+Shift+R',
  timer: 'CommandOrControl+Shift+T',
  window: 'CommandOrControl+Alt+W'
});
function validateShortcuts(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { valid: false, error: 'Tastenkürzel fehlen.' };
  const keys = Object.keys(DEFAULT_SHORTCUTS);
  const values = {};
  for (const key of keys) {
    const value = input[key];
    if (typeof value !== 'string' || !value.trim()) return { valid: false, error: `Tastenkürzel für ${key} fehlt.` };
    const accelerator = value.trim();
    if (!/^(?:(?:CommandOrControl|Command|Control|Ctrl|Alt|Option|Shift|Super|Meta)\+)*(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Space|Tab|Escape|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Up|Down|Left|Right|PrintScreen|Plus|Minus)$/.test(accelerator)) {
      return { valid: false, error: `Ungültiges Tastenkürzel: ${accelerator}` };
    }
    values[key] = accelerator;
  }
  const normalized = Object.entries(values).map(([key, value]) => [key, value.toLowerCase().replace(/commandorcontrol|ctrl/g, 'control').split('+').sort().join('+')]);
  const seen = new Set();
  for (const [key, value] of normalized) {
    if (seen.has(value)) return { valid: false, error: `Tastenkürzel für ${key} ist bereits vergeben.` };
    seen.add(value);
  }
  return { valid: true, shortcuts: values };
}
module.exports = { DEFAULT_SHORTCUTS, validateShortcuts };
