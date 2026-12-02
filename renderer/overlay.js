const bg = document.getElementById('bg');
const sel = document.getElementById('sel');
const info = document.getElementById('info');
const dim = document.getElementById('dim');

let full = null;      // Original-Screenshot als Image in Bildpixeln
let scaleX = 1, scaleY = 1;
let start = null, rect = null, dragging = false;

window.api.onOverlayInit(({ dataUrl }) => {
    bg.src = dataUrl;
    const img = new Image();
    img.onload = () => {
        full = img;
        // Umrechnung von CSS-Pixeln des Overlays in Bildpixel des Monitors
        scaleX = img.naturalWidth / window.innerWidth;
        scaleY = img.naturalHeight / window.innerHeight;
    };
    img.src = dataUrl;
});

function updateSel() {
    if (!rect) return;
    sel.style.display = 'block';
    sel.style.left = rect.x + 'px';
    sel.style.top = rect.y + 'px';
    sel.style.width = rect.w + 'px';
    sel.style.height = rect.h + 'px';
    sel.style.backgroundImage = `url(${bg.src})`;
    sel.style.backgroundSize = `${window.innerWidth}px ${window.innerHeight}px`;
    sel.style.backgroundPosition = `${-rect.x - 2}px ${-rect.y - 2}px`;

    info.style.display = 'block';
    info.textContent = `${Math.round(rect.w * scaleX)} × ${Math.round(rect.h * scaleY)} px`;
    info.style.left = rect.x + 'px';
    info.style.top = Math.max(0, rect.y - 26) + 'px';
}

window.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    start = { x: e.clientX, y: e.clientY };
    rect = { x: start.x, y: start.y, w: 0, h: 0 };
    document.getElementById('help').style.display = 'none';
});

window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const x = Math.min(start.x, e.clientX);
    const y = Math.min(start.y, e.clientY);
    rect = { x, y, w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y) };
    updateSel();
});

window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    if (!rect || rect.w < 4 || rect.h < 4) {
        rect = null;
        sel.style.display = 'none';
        info.style.display = 'none';
        return;
    }
    finish(rect);
});

function finish(r) {
    if (!full) return;
    const sx = Math.round(r.x * scaleX), sy = Math.round(r.y * scaleY);
    const sw = Math.max(1, Math.round(r.w * scaleX)), sh = Math.max(1, Math.round(r.h * scaleY));
    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    c.getContext('2d').drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
    window.api.overlayDone({ dataUrl: c.toDataURL('image/png') });
}

function cancel() { window.api.overlayDone(null); }

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancel();
    if (e.key === 'Enter' && full) {
        window.api.overlayDone({ dataUrl: full.src });
    }
});
window.addEventListener('dblclick', () => { if (full) window.api.overlayDone({ dataUrl: full.src }); });
window.addEventListener('contextmenu', (e) => { e.preventDefault(); cancel(); });