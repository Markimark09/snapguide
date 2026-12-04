// ============================================================
//  SnapGuide – Bild-Editor (wiederverwendbare Klasse)
// ============================================================
const EMOJIS = ['😀','😂','😍','😘','😎','🤔','😱','😡','👍','👎','👉','👆','✅','❌','⚠️','❓','❗','⭐','🔥','💡','🎯','🔒','🔑','⚙️','📌','🚀','💬','❤️'];

class ImageEditor {
    constructor(canvas, opts = {}) {
        this.cv = canvas;
        this.ctx = canvas.getContext('2d');
        this.objects = [];
        this.undoStack = [];
        this.redoStack = [];
        this.tool = 'arrow';
        this.color = '#ef4444';
        this.stroke = 5;
        this.size = 36;
        this.emoji = '😘';
        this.blurAmt = 14;
        this.pixAmt = 12;
        this.numberCounter = 1;
        this.selected = null;
        this.drawing = null;
        this.dragStart = null;
        this.base = null;
        this.textBox = null;
        this.onChange = opts.onChange || (() => {});
        this.onStatus = opts.onStatus || (() => {});
        this._bind();
    }

    // ---------- Laden ----------
    async loadImage(dataUrl, objects) {
        const img = await new Promise((res, rej) => {
            const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl;
        });
        this.base = img;
        this.cv.width = img.naturalWidth;
        this.cv.height = img.naturalHeight;
        this.objects = objects ? JSON.parse(JSON.stringify(objects)) : [];
        this.undoStack = [];
        this.redoStack = [];
        this.numberCounter = 1 + this.objects.filter(o => o.type === 'number').length;
        this.selected = null;
        this._fitDisplay();
        this.render();
    }

    _fitDisplay() {
        const parent = this.cv.parentElement && this.cv.parentElement.parentElement;
        const maxW = Math.max(300, (parent ? parent.clientWidth : 1000) - 60);
        const maxH = Math.max(200, (parent ? parent.clientHeight : 700) - 60);
        const s = Math.min(1, maxW / this.cv.width, maxH / this.cv.height);
        this.cv.style.width = Math.round(this.cv.width * s) + 'px';
        this.cv.style.height = Math.round(this.cv.height * s) + 'px';
    }

    // ---------- Koordinaten ----------
    _pos(e) {
        const r = this.cv.getBoundingClientRect();
        return {
            x: (e.clientX - r.left) * (this.cv.width / r.width),
            y: (e.clientY - r.top) * (this.cv.height / r.height)
        };
    }

    // ---------- Undo/Redo ----------
    _snapshot() {
        this.undoStack.push(JSON.stringify({ o: this.objects, n: this.numberCounter }));
        if (this.undoStack.length > 100) this.undoStack.shift();
        this.redoStack = [];
    }
    undo() {
        if (!this.undoStack.length) return;
        this.redoStack.push(JSON.stringify({ o: this.objects, n: this.numberCounter }));
        const s = JSON.parse(this.undoStack.pop());
        this.objects = s.o; this.numberCounter = s.n; this.selected = null;
        this.render(); this.onChange();
    }
    redo() {
        if (!this.redoStack.length) return;
        this.undoStack.push(JSON.stringify({ o: this.objects, n: this.numberCounter }));
        const s = JSON.parse(this.redoStack.pop());
        this.objects = s.o; this.numberCounter = s.n; this.selected = null;
        this.render(); this.onChange();
    }
    deleteSelected() {
        if (this.selected == null) return;
        this._snapshot();
        this.objects.splice(this.selected, 1);
        this.selected = null;
        this.render(); this.onChange();
    }

    // ---------- Events ----------
    _bind() {
        this.cv.addEventListener('mousedown', (e) => this._down(e));
        window.addEventListener('mousemove', (e) => this._move(e));
        window.addEventListener('mouseup', (e) => this._up(e));
        window.addEventListener('resize', () => this._fitDisplay());
    }

    _down(e) {
        if (e.button !== 0 || !this.base) return;
        if (this.textBox) { this._commitText(); }
        const p = this._pos(e);
        const t = this.tool;

        if (t === 'select') {
            const idx = this._hitTest(p);
            this.selected = idx;
            if (idx != null) {
                this._snapshot();
                this.dragStart = { p, orig: JSON.parse(JSON.stringify(this.objects[idx])) };
            }
            this.render();
            return;
        }
        if (t === 'text') { this._openTextBox(p, e); return; }
        if (t === 'number') {
            this._snapshot();
            this.objects.push({ type: 'number', x: p.x, y: p.y, n: this.numberCounter++, color: this.color, size: Math.max(28, this.size) });
            this.render(); this.onChange();
            return;
        }
        if (t === 'emoji') {
            this._snapshot();
            this.objects.push({ type: 'emoji', x: p.x, y: p.y, emoji: this.emoji, size: Math.max(40, this.size * 1.8) });
            this.render(); this.onChange();
            return;
        }
        // Zeichen-Werkzeuge
        this.drawing = { type: t, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: this.color, stroke: this.stroke,
            amt: t === 'blur' ? this.blurAmt : this.pixAmt, points: t === 'pen' ? [{ x: p.x, y: p.y }] : null };
    }

    _move(e) {
        if (!this.base) return;
        const p = this._pos(e);
        if (this.dragStart && this.selected != null) {
            const o = this.objects[this.selected];
            const dx = p.x - this.dragStart.p.x, dy = p.y - this.dragStart.p.y;
            const orig = this.dragStart.orig;
            if (o.points) o.points = orig.points.map(q => ({ x: q.x + dx, y: q.y + dy }));
            if ('x1' in o) { o.x1 = orig.x1 + dx; o.y1 = orig.y1 + dy; o.x2 = orig.x2 + dx; o.y2 = orig.y2 + dy; }
            if ('x' in o) { o.x = orig.x + dx; o.y = orig.y + dy; }
            this.render();
            return;
        }
        if (!this.drawing) return;
        this.drawing.x2 = p.x; this.drawing.y2 = p.y;
        if (this.drawing.points) this.drawing.points.push({ x: p.x, y: p.y });
        this.render();
    }

    _up() {
        if (this.dragStart) { this.dragStart = null; this.onChange(); return; }
        if (!this.drawing) return;
        const d = this.drawing; this.drawing = null;
        const w = Math.abs(d.x2 - d.x1), h = Math.abs(d.y2 - d.y1);
        if (d.type === 'crop') {
            if (w > 5 && h > 5) this._applyCrop(d);
            this.render(); return;
        }
        if (d.type !== 'pen' && w < 3 && h < 3) { this.render(); return; }
        this._snapshot();
        this.objects.push(d);
        this.render(); this.onChange();
    }

    // ---------- Text ----------
    _openTextBox(p, e) {
        const holder = this.cv.parentElement;
        const r = this.cv.getBoundingClientRect();
        const hr = holder.getBoundingClientRect();
        const ta = document.createElement('textarea');
        ta.className = 'text-input-overlay';
        ta.style.left = (e.clientX - hr.left) + 'px';
        ta.style.top = (e.clientY - hr.top) + 'px';
        ta.style.fontSize = (this.size * (r.width / this.cv.width)) + 'px';
        ta.style.color = this.color;
        ta.rows = 1;
        holder.appendChild(ta);
        ta.focus();
        this.textBox = { el: ta, p, color: this.color, size: this.size };
        ta.addEventListener('keydown', (ev) => {
            ev.stopPropagation();
            if (ev.key === 'Escape') { ta.value = ''; this._commitText(); }
            if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); this._commitText(); }
        });
    }
    _commitText() {
        if (!this.textBox) return;
        const { el, p, color, size } = this.textBox;
        const text = el.value.trim();
        el.remove();
        this.textBox = null;
        if (!text) return;
        this._snapshot();
        this.objects.push({ type: 'text', x: p.x, y: p.y, text, color, size });
        this.render(); this.onChange();
    }

    // ---------- Crop ----------
    _applyCrop(d) {
        // Objekte zuerst in ein Canvas einbrennen; ein Canvas ist sofort lesbar
        // (ein frisch gesetztes Image waere noch nicht dekodiert).
        const flat = document.createElement('canvas');
        flat.width = this.cv.width; flat.height = this.cv.height;
        this._renderTo(flat.getContext('2d'), false);

        const x = Math.max(0, Math.round(Math.min(d.x1, d.x2)));
        const y = Math.max(0, Math.round(Math.min(d.y1, d.y2)));
        const w = Math.min(flat.width - x, Math.round(Math.abs(d.x2 - d.x1)));
        const h = Math.min(flat.height - y, Math.round(Math.abs(d.y2 - d.y1)));
        if (w < 1 || h < 1) { this.render(); return; }

        const c = document.createElement('canvas'); c.width = w; c.height = h;
        c.getContext('2d').drawImage(flat, x, y, w, h, 0, 0, w, h);
        const img = new Image();
        img.onload = () => {
            this._snapshotImage();
            this.base = img; this.objects = []; this.selected = null; this.numberCounter = 1;
            this.cv.width = w; this.cv.height = h;
            this._fitDisplay(); this.render(); this.onChange();
        };
        img.src = c.toDataURL('image/png');
    }
    // Zuschnitt ist nicht rueckgaengig machbar: Verlauf leeren, damit Undo keine
    // Objekte mit falschen Koordinaten auf das neue Bild legt.
    _snapshotImage() { this.undoStack = []; this.redoStack = []; }

    // ---------- Hit-Test ----------
    _hitTest(p) {
        for (let i = this.objects.length - 1; i >= 0; i--) {
            const o = this.objects[i];
            const b = this._bounds(o);
            if (p.x >= b.x - 6 && p.x <= b.x + b.w + 6 && p.y >= b.y - 6 && p.y <= b.y + b.h + 6) return i;
        }
        return null;
    }
    _bounds(o) {
        if (o.points) {
            const xs = o.points.map(q => q.x), ys = o.points.map(q => q.y);
            const x = Math.min(...xs), y = Math.min(...ys);
            return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
        }
        if ('x1' in o) {
            return { x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
        }
        if (o.type === 'text') {
            this.ctx.font = `bold ${o.size}px 'Segoe UI', sans-serif`;
            const lines = o.text.split('\n');
            const w = Math.max(...lines.map(l => this.ctx.measureText(l).width));
            return { x: o.x, y: o.y, w, h: o.size * 1.2 * lines.length };
        }
        if (o.type === 'number') return { x: o.x - o.size / 2, y: o.y - o.size / 2, w: o.size, h: o.size };
        if (o.type === 'emoji') return { x: o.x - o.size / 2, y: o.y - o.size / 2, w: o.size, h: o.size };
        return { x: 0, y: 0, w: 0, h: 0 };
    }

    // ---------- Rendering ----------
    render() {
        this._renderTo(this.ctx, true);
    }

    _renderTo(ctx, interactive) {
        ctx.clearRect(0, 0, this.cv.width, this.cv.height);
        if (this.base) ctx.drawImage(this.base, 0, 0, this.cv.width, this.cv.height);
        for (const o of this.objects) this._drawObj(ctx, o);
        if (interactive && this.drawing) {
            if (this.drawing.type === 'crop') this._drawCropPreview(ctx, this.drawing);
            else this._drawObj(ctx, this.drawing, true);
        }
        if (interactive && this.selected != null && this.objects[this.selected]) {
            const b = this._bounds(this.objects[this.selected]);
            ctx.save();
            ctx.setLineDash([6, 4]);
            ctx.strokeStyle = '#8bc34a'; ctx.lineWidth = 2;
            ctx.strokeRect(b.x - 4, b.y - 4, b.w + 8, b.h + 8);
            ctx.restore();
        }
        this.onStatus(`${this.cv.width} × ${this.cv.height} px · ${this.objects.length} Objekte`);
    }

    _drawCropPreview(ctx, d) {
        const x = Math.min(d.x1, d.x2), y = Math.min(d.y1, d.y2);
        const w = Math.abs(d.x2 - d.x1), h = Math.abs(d.y2 - d.y1);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.fillRect(0, 0, this.cv.width, this.cv.height);
        ctx.drawImage(this.base, x, y, w, h, x, y, w, h);
        ctx.strokeStyle = '#8bc34a'; ctx.lineWidth = 2; ctx.setLineDash([8, 5]);
        ctx.strokeRect(x, y, w, h);
        ctx.restore();
    }

    _drawObj(ctx, o) {
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.stroke;

        switch (o.type) {
            case 'line':
                ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.stroke();
                break;
            case 'arrow': {
                const ang = Math.atan2(o.y2 - o.y1, o.x2 - o.x1);
                const head = Math.max(14, o.stroke * 4);
                const ex = o.x2 - Math.cos(ang) * head * 0.6, ey = o.y2 - Math.sin(ang) * head * 0.6;
                ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(ex, ey); ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(o.x2, o.y2);
                ctx.lineTo(o.x2 - head * Math.cos(ang - Math.PI / 7), o.y2 - head * Math.sin(ang - Math.PI / 7));
                ctx.lineTo(o.x2 - head * Math.cos(ang + Math.PI / 7), o.y2 - head * Math.sin(ang + Math.PI / 7));
                ctx.closePath(); ctx.fill();
                break;
            }
            case 'highlight': {
                ctx.fillStyle = 'rgba(255, 230, 0, 0.38)';
                ctx.fillRect(Math.min(o.x1,o.x2), Math.min(o.y1,o.y2), Math.abs(o.x2-o.x1), Math.abs(o.y2-o.y1));
                break;
            }
            case 'redact': {
                ctx.fillStyle = '#000000';
                ctx.fillRect(Math.min(o.x1,o.x2), Math.min(o.y1,o.y2), Math.abs(o.x2-o.x1), Math.abs(o.y2-o.y1));
                break;
            }
            case 'rect':
                ctx.strokeRect(Math.min(o.x1, o.x2), Math.min(o.y1, o.y2), Math.abs(o.x2 - o.x1), Math.abs(o.y2 - o.y1));
                break;
            case 'ellipse': {
                const cx = (o.x1 + o.x2) / 2, cy = (o.y1 + o.y2) / 2;
                ctx.beginPath();
                ctx.ellipse(cx, cy, Math.abs(o.x2 - o.x1) / 2, Math.abs(o.y2 - o.y1) / 2, 0, 0, Math.PI * 2);
                ctx.stroke();
                break;
            }
            case 'pen':
                if (o.points && o.points.length) {
                    ctx.beginPath(); ctx.moveTo(o.points[0].x, o.points[0].y);
                    o.points.forEach(q => ctx.lineTo(q.x, q.y)); ctx.stroke();
                }
                break;
            case 'text':
                ctx.font = `bold ${o.size}px 'Segoe UI', sans-serif`;
                ctx.textBaseline = 'top';
                o.text.split('\n').forEach((line, i) => {
                    ctx.lineWidth = Math.max(2, o.size / 8);
                    ctx.strokeStyle = 'rgba(0,0,0,.55)';
                    ctx.strokeText(line, o.x, o.y + i * o.size * 1.2);
                    ctx.fillStyle = o.color;
                    ctx.fillText(line, o.x, o.y + i * o.size * 1.2);
                });
                break;
            case 'number':
                ctx.beginPath(); ctx.arc(o.x, o.y, o.size / 2, 0, Math.PI * 2); ctx.fill();
                ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
                ctx.fillStyle = '#fff';
                ctx.font = `bold ${o.size * 0.55}px 'Segoe UI', sans-serif`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(String(o.n), o.x, o.y + 1);
                break;
            case 'emoji':
                ctx.font = `${o.size}px 'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(o.emoji, o.x, o.y);
                break;
            case 'blur':
            case 'pixel': {
                const x = Math.max(0, Math.round(Math.min(o.x1, o.x2)));
                const y = Math.max(0, Math.round(Math.min(o.y1, o.y2)));
                const w = Math.min(this.cv.width - x, Math.round(Math.abs(o.x2 - o.x1)));
                const h = Math.min(this.cv.height - y, Math.round(Math.abs(o.y2 - o.y1)));
                if (w < 2 || h < 2) break;
                if (o.type === 'blur') this._blurRegion(ctx, x, y, w, h, o.amt);
                else this._pixelRegion(ctx, x, y, w, h, o.amt);
                break;
            }
        }
        ctx.restore();
    }

    _blurRegion(ctx, x, y, w, h, amt) {
        const tmp = document.createElement('canvas');
        tmp.width = w; tmp.height = h;
        const t = tmp.getContext('2d');
        t.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        ctx.filter = `blur(${amt}px)`;
        // Rand-Artefakte vermeiden: etwas größer zeichnen
        ctx.drawImage(tmp, x - amt, y - amt, w + amt * 2, h + amt * 2);
        ctx.filter = 'none';
        ctx.restore();
    }

    _pixelRegion(ctx, x, y, w, h, size) {
        const s = Math.max(2, size);
        const tmp = document.createElement('canvas');
        tmp.width = Math.max(1, Math.ceil(w / s)); tmp.height = Math.max(1, Math.ceil(h / s));
        const t = tmp.getContext('2d');
        t.imageSmoothingEnabled = true;
        t.drawImage(ctx.canvas, x, y, w, h, 0, 0, tmp.width, tmp.height);
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, x, y, tmp.width * s, tmp.height * s);
        ctx.restore();
    }

    // ---------- Export ----------
    toDataURL() {
        this.selected = null;
        const c = document.createElement('canvas');
        c.width = this.cv.width; c.height = this.cv.height;
        this._renderTo(c.getContext('2d'), false);
        return c.toDataURL('image/png');
    }
}

window.ImageEditor = ImageEditor;
window.SNAP_EMOJIS = EMOJIS;

// ============================================================
//  Editor-Fenster (nur wenn editor.html geladen ist)
// ============================================================
if (document.getElementById('cv') && document.getElementById('toolbar')) {
    const ed = new ImageEditor(document.getElementById('cv'), {
        onStatus: (t) => { document.getElementById('status').textContent = t; }
    });

    // Emoji-Palette
    const grid = document.getElementById('emojis');
    EMOJIS.forEach((e, i) => {
        const b = document.createElement('button');
        b.textContent = e;
        if (e === ed.emoji) b.classList.add('sel');
        b.onclick = () => {
            ed.emoji = e;
            grid.querySelectorAll('button').forEach(x => x.classList.remove('sel'));
            b.classList.add('sel');
            setTool('emoji');
        };
        grid.appendChild(b);
    });

    // Werkzeuge
    const toolBtns = document.querySelectorAll('[data-tool]');
    function setTool(t) {
        ed.tool = t;
        toolBtns.forEach(b => b.classList.toggle('active', b.dataset.tool === t));
        document.getElementById('cv').style.cursor = t === 'select' ? 'default' : 'crosshair';
    }
    toolBtns.forEach(b => b.onclick = () => setTool(b.dataset.tool));
    setTool('arrow');

    // Einstellungen
    document.getElementById('color').oninput = (e) => ed.color = e.target.value;
    document.getElementById('stroke').oninput = (e) => ed.stroke = +e.target.value;
    document.getElementById('size').oninput = (e) => ed.size = +e.target.value;
    document.getElementById('blurAmt').oninput = (e) => ed.blurAmt = +e.target.value;
    document.getElementById('pixAmt').oninput = (e) => ed.pixAmt = +e.target.value;

    // Aktionen
    document.getElementById('undo').onclick = () => ed.undo();
    document.getElementById('redo').onclick = () => ed.redo();
    document.getElementById('del').onclick = () => ed.deleteSelected();
    const statusEl = document.getElementById('status');
    document.getElementById('copy').onclick = async () => {
        try {
            const r = await window.api.copyImage(ed.toDataURL());
            statusEl.textContent = r && r.error ? '❌ Kopieren fehlgeschlagen: ' + r.error : '✅ In Zwischenablage kopiert';
        } catch (error) { statusEl.textContent = '❌ Kopieren fehlgeschlagen: ' + error.message; }
    };
    document.getElementById('save').onclick = async () => {
        try {
            const r = await window.api.saveImage(ed.toDataURL(), `screenshot-${Date.now()}`);
            if (r && r.error) statusEl.textContent = '❌ Speichern fehlgeschlagen: ' + r.error;
            else if (r && r.ok) statusEl.textContent = '✅ Gespeichert: ' + (r.path || r.filePath);
        } catch (error) { statusEl.textContent = '❌ Speichern fehlgeschlagen: ' + error.message; }
    };

    // Tastatur
    const keyMap = { v:'select', a:'arrow', l:'line', r:'rect', e:'ellipse', p:'pen', t:'text', n:'number', j:'emoji', b:'blur', x:'pixel', c:'crop', h:'highlight', k:'redact' };
    window.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
        const k = e.key.toLowerCase();
        if (e.ctrlKey && k === 'z') { e.preventDefault(); ed.undo(); }
        else if (e.ctrlKey && k === 'y') { e.preventDefault(); ed.redo(); }
        else if (e.ctrlKey && k === 'c') { e.preventDefault(); document.getElementById('copy').click(); }
        else if (e.ctrlKey && k === 's') { e.preventDefault(); document.getElementById('save').click(); }
        else if (e.key === 'Delete' || e.key === 'Backspace') ed.deleteSelected();
        else if (!e.ctrlKey && keyMap[k]) setTool(keyMap[k]);
    });

    window.api.onEditorLoad(async ({ dataUrl }) => {
        await ed.loadImage(dataUrl);
    });
}