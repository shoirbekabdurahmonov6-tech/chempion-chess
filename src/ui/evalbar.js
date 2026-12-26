// The advantage column beside the board (on phones the style sheet lays it down above the board).
import { h } from './dom.js';
import { winPercent, formatScore } from '../core/eval-math.js';
import { t } from '../i18n/index.js';

export class EvalBar {
  constructor(root) {
    this.fill = h('div', { class: 'ev-white' });
    this.label = h('span', { class: 'ev-num' });
    root.append(this.fill, this.label);
    root.setAttribute('role', 'img');
    root.title = t('evalTitle');
    this.root = root;
    this.set(null);
  }
  setOrientation(c) { this.root.dataset.side = c; }
  set(score) {
    const w = score ? Math.max(3, Math.min(97, winPercent(score))) : 50;
    const full = score && 'mate' in score ? (score.mate > 0 ? 100 : 0) : w;
    this.fill.style.setProperty('--w', full / 100);
    const whiteAhead = w >= 50;
    this.root.classList.toggle('white-ahead', whiteAhead);
    this.label.textContent = score ? formatScore(score, false) : '';
    this.root.setAttribute('aria-label', t('evalAria', { v: formatScore(score) || '0.0' }));
  }
}
