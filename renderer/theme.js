'use strict';
(async () => {
  try {
    const settings = await window.api.getSettings();
    const theme = ['light','dark','system'].includes(settings.theme) ? settings.theme : 'system';
    if (theme === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
  } catch (error) { console.warn('SnapGuide: Theme konnte nicht geladen werden:', error.message); }
})();
