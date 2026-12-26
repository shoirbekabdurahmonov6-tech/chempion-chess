// Advantage over time. Click or drag to jump to a move.
import { CLASSES } from '../review/classify.js';

const NS = 'http://www.w3.org/2000/svg';
export class Graph {
  constructor(onpick) {
    this.root = document.createElementNS(NS, 'svg');
    this.root.setAttribute('class', 'graph');
    this.root.setAttribute('viewBox', '0 0 300 72');
    this.root.setAttribute('preserveAspectRatio', 'none');
    const pick = e => { const b = this.root.getBoundingClientRect(); onpick(Math.max(0, Math.min(this.n, Math.round((e.clientX - b.left) / b.width * this.n)))); };
    this.root.addEventListener('pointerdown', e => { this.root.setPointerCapture(e.pointerId); pick(e); });
    this.root.addEventListener('pointermove', e => { if (e.buttons) pick(e); });
  }
  render(wins, moves, current) {
    const n = this.n = wins.length - 1, x = i => i / Math.max(1, n) * 300, y = w => 72 - w * .72;
    const line = wins.map((w, i) => `${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' L');
    const dots = moves.filter(m => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.kind))
      .map(m => `<path d="M${x(m.ply).toFixed(1)},${y(wins[m.ply]).toFixed(1)}h0" stroke="${CLASSES[m.kind].color}" class="pt"/>`).join('');
    this.root.innerHTML = `<rect width="300" height="72" class="g-black"/><path d="M0,72 L${line} L300,72Z" class="g-white"/><path d="M0,36H300" class="g-mid"/>${dots}<path d="M${x(current).toFixed(1)},0V72" class="g-now"/>`;
  }
}
