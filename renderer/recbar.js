'use strict';
document.getElementById('stop').addEventListener('click', () => window.recbarApi.stop());
document.getElementById('cancel').addEventListener('click', () => window.recbarApi.cancel());
window.recbarApi.onCount((count) => { document.getElementById('count').textContent = String(Number(count) || 0); });
