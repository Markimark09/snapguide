const fmt = (s) => s.replace('CommandOrControl', 'Strg').replace('Shift', 'Umschalt').replace(/\+/g, '+');

window.api.getShortcuts().then(sc => {
    document.getElementById('k-region').textContent = fmt(sc.region);
    document.getElementById('k-full').textContent = fmt(sc.full);
    document.getElementById('k-record').textContent = fmt(sc.record);
});

document.getElementById('c-region').onclick = () => window.api.action('region');
document.getElementById('c-full').onclick = () => window.api.action('full');
document.getElementById('c-record').onclick = () => window.api.action('record');