// A small signature pad that behaves like the ones on signing websites:
// pointerdown on the canvas starts a stroke, pointermove / pointerup are tracked on the window.
// It does NOT check isTrusted, so it reacts to replayed events exactly like a real site would.
// With `locked` it takes replayed strokes only and ignores the user's own mouse, pen or finger:
// that is the test pad, which shows a replay and is not a place to sign.
class SimplePad {
  constructor(canvas, { color = '#1d4f91', width = 2.6, onChange, locked = false } = {}) {
    this.c = canvas;
    this.color = color;
    this.width = width;
    this.onChange = onChange || (() => {});
    this.strokes = []; // in CSS pixels relative to the canvas
    this.cur = null;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);

    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || (locked && e.isTrusted)) return;
      e.preventDefault();
      this.cur = [this.pt(e)];
      this.strokes.push(this.cur);
      this.redraw();
    });
    window.addEventListener('pointermove', e => {
      if (!this.cur) return;
      const p = this.pt(e), l = this.cur[this.cur.length - 1];
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1) return;
      this.cur.push(p);
      this.segment(this.cur);
    });
    window.addEventListener('pointerup', () => {
      if (!this.cur) return;
      this.cur = null;
      this.onChange();
    });
  }
  pt(e) {
    const r = this.c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    if (!r.width) return;
    const dpr = devicePixelRatio || 1;
    if (this._w && this._w !== r.width) { // keep drawing proportional on resize
      const k = r.width / this._w;
      this.strokes = this.strokes.map(s => s.map(([x, y]) => [x * k, y * k]));
    }
    this._w = r.width;
    this.c.width = r.width * dpr;
    this.c.height = r.height * dpr;
    this.ctx = this.c.getContext('2d');
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.redraw();
  }
  style() {
    const x = this.ctx;
    x.strokeStyle = this.color; x.fillStyle = this.color;
    x.lineWidth = this.width; x.lineCap = 'round'; x.lineJoin = 'round';
  }
  segment(s) {
    const n = s.length;
    if (n < 2) return;
    this.style();
    const x = this.ctx;
    x.beginPath();
    x.moveTo(...s[n - 2]);
    x.lineTo(...s[n - 1]);
    x.stroke();
  }
  redraw() {
    if (!this.ctx) return;
    const r = this.c.getBoundingClientRect();
    this.ctx.clearRect(0, 0, r.width, r.height);
    this.style();
    for (const s of this.strokes) {
      if (s.length === 1) { this.ctx.beginPath(); this.ctx.arc(s[0][0], s[0][1], this.width / 2, 0, Math.PI * 2); this.ctx.fill(); continue; }
      this.ctx.beginPath();
      this.ctx.moveTo(...s[0]);
      for (let i = 1; i < s.length; i++) this.ctx.lineTo(...s[i]);
      this.ctx.stroke();
    }
  }
  clear() { this.strokes = []; this.cur = null; this.redraw(); this.onChange(); }
  undo() { this.strokes.pop(); this.redraw(); this.onChange(); }
  isEmpty() { return !this.strokes.length; }

  // Export as a size-independent signature: 0..1 inside the ink's bounding box.
  toSignature(name) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of this.strokes) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    return {
      name,
      fit: true,
      source: 'drawn',
      aspect: w / h,
      strokes: this.strokes.map(s => s.map(([x, y]) => [+((x - x0) / w).toFixed(4), +((y - y0) / h).toFixed(4)]))
    };
  }
}
