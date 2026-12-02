'use strict';

const { screen } = require('electron');

class Recorder {
  constructor() {
    this.active = false;
    this.steps = [];
    this.hook = null;
    this._handler = null;
    this.lastClickTime = 0;
    this.opts = null;
    this.queue = Promise.resolve();
    this.ignoreRects = [];
    this.onStep = null;
    this.onError = null;
  }

  // Bereiche (Bildschirmkoordinaten), in denen Klicks ignoriert werden (z. B. das Stopp-Popup)
  setIgnoreRects(rects) {
    this.ignoreRects = Array.isArray(rects) ? rects : [];
  }

  _isIgnored(p) {
    return this.ignoreRects.some(
        (r) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height
    );
  }

  async start(opts) {
    if (this.active) return;
    this.opts = opts || {};
    this.steps = [];
    this.queue = Promise.resolve();
    this.lastClickTime = 0;

    let uIOhook;
    try {
      ({ uIOhook } = require('uiohook-napi'));
    } catch (err) {
      throw new Error('uiohook-napi konnte nicht geladen werden: ' + err.message);
    }

    this.hook = uIOhook;
    this._handler = (e) => this._onClick(e);
    uIOhook.on('mousedown', this._handler);

    try {
      uIOhook.start();
    } catch (err) {
      try { uIOhook.off('mousedown', this._handler); } catch (_) {}
      this.hook = null;
      this._handler = null;
      throw new Error('Maus-Hook konnte nicht gestartet werden: ' + err.message);
    }

    this.active = true;
  }

  async stop() {
    if (this.hook && this._handler) {
      try { this.hook.off('mousedown', this._handler); } catch (_) {}
      try { this.hook.stop(); } catch (_) {}
    }
    this.hook = null;
    this._handler = null;
    this.active = false;

    try { await this.queue; } catch (_) {}

    const out = this.steps;
    this.steps = [];
    return out;
  }

  _onClick(e) {
    if (!this.active) return;

    const now = Date.now();
    if (now - this.lastClickTime < 350) return;

    const point = screen.getCursorScreenPoint();
    if (this._isIgnored(point)) return;
    this.lastClickTime = now;

    const display = screen.getDisplayNearestPoint(point);
    const scale = display.scaleFactor || 1;
    const button = e.button === 1 ? 'links' : e.button === 2 ? 'rechts' : 'mitte';

    // Klicks nacheinander abarbeiten, damit die Reihenfolge stimmt
    this.queue = this.queue
        .then(() => this._record(display, point, scale, button, now))
        .catch(() => {});
  }

  async _record(display, point, scale, button, now) {
    try {
      await new Promise((r) => setTimeout(r, 80));

      const dataUrl = await this.opts.capture(display);
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) {
        throw new Error('Screenshot lieferte kein Bild.');
      }

      // Bildgröße aus dem Display berechnen (ohne nativeImage, vermeidet getSize-Fehler)
      const width = Math.round(display.bounds.width * scale);
      const height = Math.round(display.bounds.height * scale);

      const step = {
        id: `s${this.steps.length + 1}_${now}`,
        dataUrl,
        width,
        height,
        click: {
          x: (point.x - display.bounds.x) * scale,
          y: (point.y - display.bounds.y) * scale
        },
        button,
        text: ''
      };

      this.steps.push(step);
      if (typeof this.onStep === 'function') this.onStep(this.steps.length);
    } catch (err) {
      console.error('Schritt konnte nicht aufgezeichnet werden:', err);
      if (typeof this.onError === 'function') this.onError(err);
    }
  }
}

module.exports = Recorder;