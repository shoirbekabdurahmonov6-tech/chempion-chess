// The board: draws pieces, handles tap, drag, promotion, arrows and badges.
// It knows nothing about rules. The owner answers three questions via hooks:
//   canPick(square) -> 'move' | 'premove' | null
//   targets(square, mode) -> squares to offer
//   onMove(from, to, mode, promotionNeeded)
import { h } from './dom.js';
import { sq, fileOf, rankOf } from '../core/board-map.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

export class Board {
  hooks = { canPick: () => null, targets: () => [], onMove() {}, onCancel() {} };
  orientation = 'w';
  dots = true;
  #pieces = new Map();       // square -> element
  #marks = {};
  #sel = null;
  #drag = null;
  #userArrows = [];
  #arrows = [];

  constructor(root) {
    this.root = root;
    this.marksLayer = h('div', { class: 'layer marks' });
    this.pieceLayer = h('div', { class: 'layer pieces' });
    this.arrowLayer = svg('svg', { class: 'layer arrows', viewBox: '0 0 8 8' });
    this.topLayer = h('div', { class: 'layer top' });
    root.append(this.marksLayer, this.pieceLayer, this.arrowLayer, this.topLayer);
    root.addEventListener('pointerdown', e => this.#down(e));
    root.addEventListener('pointermove', e => this.#move(e));
    root.addEventListener('pointerup', e => this.#up(e));
    root.addEventListener('pointercancel', () => this.#cancelDrag());
    root.addEventListener('contextmenu', e => e.preventDefault());
  }

  // --- geometry -----------------------------------------------------------
  #xy(square) {
    const f = fileOf(square), r = rankOf(square);
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }
  #place(el, square) { const [x, y] = this.#xy(square); el.style.transform = `translate(${x * 100}%,${y * 100}%)`; }
  #at(e) {
    const b = this.root.getBoundingClientRect();
    const x = Math.floor((e.clientX - b.left) / b.width * 8), y = Math.floor((e.clientY - b.top) / b.height * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this.orientation === 'w' ? sq(x, 7 - y) : sq(7 - x, y);
  }

  // --- drawing ------------------------------------------------------------
  /** @param {Map<string,string>} map */
  setPosition(map, { animate = true } = {}) {
    // Keep a piece in hand while the opponent moves, unless that piece is gone.
    if (this.#drag && map.get(this.#drag.from) !== this.#drag.el.dataset.p) this.#cancelDrag();
    this.root.classList.toggle('still', !animate);
    const old = this.#pieces, now = new Map(), free = [];
    for (const [s, el] of old) {
      if (map.get(s) === el.dataset.p) now.set(s, el);
      else free.push([s, el]);
    }
    const near = (a, b) => Math.hypot(fileOf(a) - fileOf(b), rankOf(a) - rankOf(b));
    for (const [s, p] of map) {
      if (now.has(s)) continue;
      let best = -1;
      free.forEach(([fs, el], i) => { if (el?.dataset.p === p && (best < 0 || near(fs, s) < near(free[best][0], s))) best = i; });
      if (best >= 0) {
        const [, el] = free.splice(best, 1)[0];
        this.#place(el, s);
        now.set(s, el);
      } else {
        const el = h('div', { class: `pc ${p}`, 'data-p': p });
        this.#place(el, s);
        this.pieceLayer.append(el);
        now.set(s, el);
      }
    }
    for (const [, el] of free) el.remove();
    this.#pieces = now;
    if (this.#sel) {
      const mode = map.has(this.#sel) ? this.hooks.canPick(this.#sel) : null;
      this.select(mode ? this.#sel : null, mode);
    }
  }
  setOrientation(c) {
    if (c === this.orientation) return;
    this.orientation = c;
    this.root.classList.add('still');
    for (const [s, el] of this.#pieces) this.#place(el, s);
    this.#drawMarks();
    this.#drawArrows();
    this.root.dataset.side = c;
  }
  /** marks: {last:[], check, premove:[], good:[], badge:{square,kind,icon,color}} */
  setMarks(marks) { this.#marks = marks; this.#drawMarks(); }
  setArrows(list) { this.#arrows = list; this.#drawArrows(); }
  clearUserArrows() { if (this.#userArrows.length) { this.#userArrows = []; this.#drawArrows(); } }

  /** A piece is in somebody's hand. */
  get holding() { return !!this.#drag; }
  select(square, mode) {
    this.#sel = square;
    this.mode = mode;
    this.targets = square ? this.hooks.targets(square, mode) : [];
    this.#drawMarks();
  }
  #drawMarks() {
    const m = this.#marks, out = [];
    const add = (s, cls, props) => { if (!s) return; const el = h('div', { class: 'mk ' + cls, ...props }); this.#place(el, s); out.push(el); };
    m.last?.forEach(s => add(s, 'last', m.tint ? { style: { '--last': m.tint } } : {}));
    m.premove?.forEach(s => add(s, 'pre'));
    add(m.check, 'check');
    if (this.#sel) {
      add(this.#sel, this.mode === 'premove' ? 'sel pre' : 'sel');
      if (this.dots) for (const s of this.targets) add(s, (this.#pieces.has(s) ? 'ring' : 'dot') + (this.mode === 'premove' ? ' soft' : ''));
    }
    this.marksLayer.replaceChildren(...out);
    this.topLayer.querySelector('.badge')?.remove();
    if (m.badge) {
      const b = h('div', { class: 'badge' }, h('i', { style: { background: m.badge.color } }, m.badge.icon));
      this.#place(b, m.badge.square);
      if (this.#xy(m.badge.square)[0] === 7) b.classList.add('edge');
      this.topLayer.append(b);
    }
  }
  #drawArrows() {
    const all = [...this.#arrows, ...this.#userArrows];
    this.arrowLayer.replaceChildren(...all.map(({ from, to, color = '#e9a23b' }) => {
      const [x1, y1] = this.#xy(from).map(v => v + .5);
      if (!to || from === to) return svg('circle', { cx: x1, cy: y1, r: .44, fill: 'none', stroke: color, 'stroke-width': .08, opacity: .85 });
      const [x2, y2] = this.#xy(to).map(v => v + .5), a = Math.atan2(y2 - y1, x2 - x1), len = Math.hypot(x2 - x1, y2 - y1);
      const w = .09, hw = .23, hl = .36, s = .25;
      const pts = [[s, -w], [len - hl, -w], [len - hl, -hw], [len, 0], [len - hl, hw], [len - hl, w], [s, w]];
      return svg('polygon', { points: pts.map(p => p.join(',')).join(' '), fill: color, opacity: .85, transform: `translate(${x1} ${y1}) rotate(${a * 180 / Math.PI})` });
    }));
  }

  /** Asks which piece to promote to. Resolves 'q'|'r'|'b'|'n' or null. */
  askPromotion(color, square) {
    return new Promise(resolve => {
      const [x, y] = this.#xy(square), down = y === 0;
      let fresh = true;             // on touch screens the tap that made the move ends as a click on what has just appeared here
      const done = (v, e) => { e.stopPropagation(); if (fresh && e.detail) return; veil.remove(); resolve(v); };
      const box = h('div', { class: 'promo', style: { left: x * 12.5 + '%', [down ? 'top' : 'bottom']: 0 } },
        ...'QNRB'.split('').map(p => h('button', { type: 'button', class: `pc ${color}${p}`, 'aria-label': p, onclick: e => done(p.toLowerCase(), e) })));
      const veil = h('div', { class: 'veil', onpointerdown: e => { e.stopPropagation(); fresh = false; }, onclick: e => done(null, e) }, box);
      this.topLayer.append(veil);
    });
  }

  // --- input --------------------------------------------------------------
  #down(e) {
    const s = this.#at(e);
    if (!s) return;
    if (e.button === 2) { this.#rightFrom = s; this.#cancelDrag(); this.select(null); this.hooks.onCancel(); return; }
    if (e.button !== 0 || this.#drag) return;
    this.clearUserArrows();
    const prev = this.#sel, prevMode = this.mode;
    if (prev && prev !== s && this.targets.includes(s)) {
      this.select(null);
      this.hooks.onMove(prev, s, prevMode);
      return;
    }
    const mode = this.hooks.canPick(s);
    if (!mode) { if (prev) this.select(null); else this.hooks.onCancel(); return; }
    this.select(s, mode);
    const el = this.#pieces.get(s);
    if (!el) return;
    try { this.root.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
    this.#drag = { from: s, el, x: e.clientX, y: e.clientY, moved: false, again: prev === s, touch: e.pointerType === 'touch' };
  }
  #move(e) {
    const d = this.#drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    if (!d.moved) { d.moved = true; d.el.classList.add('drag'); this.hover = h('div', { class: 'mk hover' }); this.topLayer.append(this.hover); }
    const b = this.root.getBoundingClientRect(), c = b.width / 8;
    // On touch screens the piece floats above the finger.
    d.el.style.transform = `translate(${e.clientX - b.left - c / 2}px,${e.clientY - b.top - c * (d.touch ? 1 : .5)}px) scale(${d.touch ? 1.5 : 1.08})`;
    const s = this.#at(e);
    this.hover.hidden = !s;
    if (s) this.#place(this.hover, s);
  }
  #up(e) {
    if (e.button === 2 && this.#rightFrom) {
      const to = this.#at(e), from = this.#rightFrom;
      this.#rightFrom = null;
      if (!to) return;
      const i = this.#userArrows.findIndex(a => a.from === from && a.to === to);
      if (i >= 0) this.#userArrows.splice(i, 1); else this.#userArrows.push({ from, to });
      this.#drawArrows();
      return;
    }
    const d = this.#drag;
    if (!d) return;
    if (!d.moved) { this.#drag = null; if (d.again) this.select(null); return; }
    const to = this.#at(e), ok = to && to !== d.from && this.targets.includes(to), mode = this.mode;
    this.#cancelDrag();
    if (ok) {
      this.root.classList.add('still');
      this.#place(d.el, to);
      this.select(null);
      if (this.hooks.onMove(d.from, to, mode, true) === false) this.#place(d.el, d.from);
    }
  }
  #rightFrom = null;
  #cancelDrag() {
    const d = this.#drag;
    if (!d) return;
    this.#drag = null;
    d.el.classList.remove('drag');
    this.#place(d.el, d.from);
    this.hover?.remove();
  }
}
