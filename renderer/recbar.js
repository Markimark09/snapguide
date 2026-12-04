'use strict';
document.getElementById('stop').addEventListener('click', () => window.recbar.stop());
document.getElementById('cancel').addEventListener('click', () => window.recbar.cancel());
window.recbar.onCount((count) => { document.getElementById('count').textContent = String(Number(count) || 0); });
