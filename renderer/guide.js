'use strict';

let steps = [];
let selId = null;
const bodyEl = document.getElementById('body');
const thumbsEl = document.getElementById('thumbs');
const modal = document.getElementById('modal');

// ---------- Hilfsfunktionen ----------
function esc(s) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(s ?? '').replace(/[&<>"']/g, (c) => map[c]);
}

const BUTTON_TEXT = { links: 'linken', rechts: 'rechten', mitte: 'mittleren' };

// Klick-Markierung ins Bild einbrennen (roter Ring + Pfeil)
async function burnClickMarker(step) {
    const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('Bild konnte nicht geladen werden'));
        i.src = step.dataUrl;
    });

    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);

    const { x, y } = step.click;
    const r = Math.max(22, c.width * 0.014);
    ctx.lineWidth = Math.max(4, c.width * 0.0028);
    ctx.strokeStyle = '#ef4444';
    ctx.fillStyle = 'rgba(239,68,68,.18)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 1.7, 0, Math.PI * 2);
    ctx.globalAlpha = 0.55;
    ctx.stroke();
    ctx.globalAlpha = 1;

    return c.toDataURL('image/png');
}

// ---------- Laden ----------
async function loadIncoming(incoming) {
    if (!Array.isArray(incoming) || !incoming.length) return;

    const built = [];
    let i = 1;
    for (const s of incoming) {
        let image = s.dataUrl;
        try {
            image = await burnClickMarker(s);
        } catch (err) {
            console.error('Klick-Markierung fehlgeschlagen, nutze Originalbild:', err);
        }
        built.push({
            id: s.id,
            type: 'shot',
            image,
            title: `Schritt ${i}`,
            text: `Klicke mit der ${BUTTON_TEXT[s.button] || 'linken'} Maustaste auf die markierte Stelle.`
        });
        i++;
    }

    steps = built;
    if (steps.length) selId = steps[0].id;
    renderAll();
}

// Events vom Hauptprozess empfangen
window.api.onGuideLoad((incoming) => { loadIncoming(incoming); });

// Schritte beim Start einmal aktiv abholen (fängt verlorene Events ab)
window.api.getGuideSteps()
    .then((incoming) => { if (!steps.length) loadIncoming(incoming); })
    .catch((err) => console.error('getGuideSteps fehlgeschlagen:', err));

// ---------- Rendern ----------
function renderAll() { renderThumbs(); renderBody(); }

function renderThumbs() {
    thumbsEl.innerHTML = '';
    steps.forEach((s, idx) => {
        const d = document.createElement('div');
        d.className = 'step-thumb' + (s.id === selId ? ' sel' : '');
        d.draggable = true; d.dataset.stepIndex = String(idx);
        d.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(idx)); e.dataTransfer.effectAllowed='move'; });
        d.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect='move'; });
        d.addEventListener('drop', (e) => { e.preventDefault(); reorderStep(Number(e.dataTransfer.getData('text/plain')), idx); });
        d.innerHTML =
            (s.image
                ? `<img src="${s.image}">`
                : `<div style="padding:18px;font-size:12px;color:#8a978c">📝 Textblock</div>`) +
            `<div class="num">${idx + 1}</div>`;
        d.onclick = () => {
            selId = s.id;
            renderThumbs();
            const el = document.getElementById('card-' + s.id);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        thumbsEl.appendChild(d);
    });
}

function renderBody() {
    bodyEl.innerHTML = '';
    steps.forEach((s, idx) => {
        const card = document.createElement('div');
        card.className = 'step-card' + (s.id === selId ? ' sel' : '');
        card.draggable = true;
        card.addEventListener('dragstart', (e) => { if (e.target.closest('input,textarea,button')) { e.preventDefault(); return; } e.dataTransfer.setData('text/plain', String(idx)); e.dataTransfer.effectAllowed='move'; });
        card.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect='move'; });
        card.addEventListener('drop', (e) => { e.preventDefault(); reorderStep(Number(e.dataTransfer.getData('text/plain')), idx); });
        card.id = 'card-' + s.id;
        card.innerHTML = `
      <div class="head">
        <div class="n">${idx + 1}</div>
        <input type="text" value="${esc(s.title)}" data-f="title">
      </div>
      <textarea data-f="text" placeholder="Beschreibung…">${esc(s.text)}</textarea>
      ${s.image ? `<img src="${s.image}">` : ''}
      <div class="actions">
        ${s.image ? `<button data-a="edit">🖌️ Bild bearbeiten</button>` : ''}
        <button data-a="up">⬆️</button>
        <button data-a="down">⬇️</button>
        <button data-a="dup">⧉ Duplizieren</button>
        <button data-a="del" class="danger">🗑️ Entfernen</button>
      </div>`;

        card.addEventListener('click', () => {
            if (selId !== s.id) { selId = s.id; renderThumbs(); }
        });
        card.querySelectorAll('[data-f]').forEach((inp) => {
            inp.oninput = () => { s[inp.dataset.f] = inp.value; };
        });
        card.querySelectorAll('[data-a]').forEach((btn) => {
            btn.onclick = () => action(btn.dataset.a, idx);
        });
        bodyEl.appendChild(card);
    });
}

function reorderStep(from, to) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= steps.length || to >= steps.length || from === to) return;
    const [moved] = steps.splice(from, 1); steps.splice(to, 0, moved); renderAll();
}

function action(a, idx) {
    if (a === 'up' && idx > 0) {
        [steps[idx - 1], steps[idx]] = [steps[idx], steps[idx - 1]];
    } else if (a === 'down' && idx < steps.length - 1) {
        [steps[idx + 1], steps[idx]] = [steps[idx], steps[idx + 1]];
    } else if (a === 'dup') {
        steps.splice(idx + 1, 0, { ...steps[idx], id: 'd' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) });
    } else if (a === 'del') {
        steps.splice(idx, 1);
    } else if (a === 'edit') {
        openModal(steps[idx]);
        return;
    }
    renderAll();
}

document.getElementById('addText').onclick = () => {
    steps.push({ id: 't' + Date.now(), type: 'text', image: null, title: 'Hinweis', text: '' });
    renderAll();
};

// ---------- Bild-Editor (Modal) ----------
let modalEd = null;
let modalStep = null;

function initModalEditor() {
    modalEd = new ImageEditor(document.getElementById('mcv'), {
        onStatus: (t) => { document.getElementById('mstatus').textContent = t; }
    });

    const grid = document.getElementById('emojis');
    window.SNAP_EMOJIS.forEach((e) => {
        const b = document.createElement('button');
        b.textContent = e;
        b.onclick = () => { modalEd.emoji = e; setTool('emoji'); };
        grid.appendChild(b);
    });

    const btns = modal.querySelectorAll('[data-tool]');
    window.setTool = (t) => {
        modalEd.tool = t;
        btns.forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
    };
    btns.forEach((b) => { b.onclick = () => setTool(b.dataset.tool); });
    setTool('blur');

    modal.querySelector('#color').oninput = (e) => { modalEd.color = e.target.value; };
    modal.querySelector('#stroke').oninput = (e) => { modalEd.stroke = +e.target.value; };
    modal.querySelector('#size').oninput = (e) => { modalEd.size = +e.target.value; };
    modal.querySelector('#blurAmt').oninput = (e) => { modalEd.blurAmt = +e.target.value; };
    modal.querySelector('#pixAmt').oninput = (e) => { modalEd.pixAmt = +e.target.value; };
    modal.querySelector('#undo').onclick = () => modalEd.undo();
    modal.querySelector('#redo').onclick = () => modalEd.redo();
    modal.querySelector('#del').onclick = () => modalEd.deleteSelected();
    modal.querySelector('#mCancel').onclick = closeModal;
    modal.querySelector('#mOk').onclick = () => {
        modalStep.image = modalEd.toDataURL();
        closeModal();
        renderAll();
    };
}

async function openModal(step) {
    if (!modalEd) initModalEditor();
    modalStep = step;
    modal.style.display = 'block';
    await modalEd.loadImage(step.image);
}

function closeModal() {
    modal.style.display = 'none';
    modalStep = null;
}

window.addEventListener('keydown', (e) => {
    if (modal.style.display !== 'block') return;
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') closeModal();
    if (e.ctrlKey && e.key.toLowerCase() === 'z') modalEd.undo();
    if (e.key === 'Delete') modalEd.deleteSelected();
});

// ---------- Export HTML ----------
function buildExportHtml() {
    const title = document.getElementById('title').value || 'Anleitung';
    const items = steps.map((s, i) => `
    <section>
      <h2><span>${i + 1}</span>${esc(s.title)}</h2>
      <p>${esc(s.text).replace(/\n/g, '<br>')}</p>
      ${s.image ? `<img src="${s.image}" alt="Schritt ${i + 1}">` : ''}
    </section>`).join('\n');

    const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${esc(title)}</title>
<style>
body{font-family:Segoe UI,Arial,sans-serif;background:#f4f6f4;color:#1b231d;margin:0;padding:40px 16px}
main{max-width:900px;margin:auto}
h1{font-size:32px;margin-bottom:30px}
@page{size:A4;margin:18mm}body{padding:0}main{max-width:none}section{background:#fff;border-radius:14px;padding:22px;margin-bottom:26px;box-shadow:0 2px 12px rgba(0,0,0,.08);page-break-inside:avoid;break-inside:avoid}
h2{display:flex;align-items:center;gap:12px;font-size:20px;margin:0 0 10px}
h2 span{background:#6fa536;color:#fff;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-size:16px}
p{line-height:1.6;color:#3a463d}
img{max-width:100%;border-radius:10px;border:1px solid #dfe5df;margin-top:10px}
</style></head><body><main><h1>${esc(title)}</h1>${items}</main></body></html>`;

    return { html, title };
}

document.getElementById('expHtml').onclick = async () => {
    const { html, title } = buildExportHtml();
    const r = await window.api.saveText(html, `${title}.html`, [{ name: 'HTML', extensions: ['html'] }]);
    if (r && r.error) alert('Fehler: ' + r.error);
    else if (r && !r.canceled) alert('Gespeichert: ' + r.filePath);
};

document.getElementById('expPdf').onclick = async () => {
    const { html, title } = buildExportHtml();
    const r = await window.api.exportPdf(html, `${title}.pdf`);
    if (r && r.error) alert('Fehler: ' + r.error);
    else if (r && !r.canceled) alert('Exportiert nach: ' + r.filePath);
};
// ---------- Export Markdown ----------
document.getElementById('expMd').onclick = async () => {
    const title = document.getElementById('title').value || 'Anleitung';
    let md = `# ${title}\n\n`;
    const images = [];

    steps.forEach((s, i) => {
        md += `## ${i + 1}. ${s.title}\n\n${s.text}\n\n`;
        if (s.image) {
            const name = `schritt-${i + 1}.png`;
            images.push({ name, dataUrl: s.image });
            md += `![Schritt ${i + 1}](bilder/${name})\n\n`;
        }
    });

    const r = await window.api.exportMarkdown(md, images, title);
    if (r && r.error) alert('Fehler: ' + r.error);
    else if (r && !r.canceled) alert('Exportiert nach: ' + r.filePath);
};