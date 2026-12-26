// Clickable move list. In review it also shows class icons.
import { h } from './dom.js';
import { CLASSES } from '../review/classify.js';
import { t } from '../i18n/index.js';

export class MoveList {
  constructor(onpick) {
    this.root = h('div', { class: 'moves', role: 'list', tabindex: 0, 'aria-label': 'PGN' });
    this.root.addEventListener('click', e => { const p = e.target.closest('[data-ply]')?.dataset.ply; if (p) onpick(+p); });
  }
  /** `empty`: what to say before the first move. `real`: how many moves were really played; the rest is a variation. */
  render(moves, current, kinds, startTurn = 'w', empty = t('noMoves'), real = moves.length) {
    if (!moves.length) { this.root.replaceChildren(h('p', { class: 'empty' }, empty)); return; }
    const shift = startTurn === 'b' ? 1 : 0, rows = [];
    moves.forEach((m, i) => {
      const k = i + shift;
      if (k % 2 === 0 || !i) rows.push(h('div', { class: 'mv-row', role: 'listitem' }, h('span', { class: 'no' }, Math.floor(k / 2) + 1 + '.'), shift && !i ? h('span', { class: 'mv' }, '…') : null));
      const kind = kinds?.[i];
      rows.at(-1).append(h('button', { type: 'button', class: 'mv' + (m.ply === current ? ' on' : '') + (m.ply > real ? ' own' : ''), 'data-ply': m.ply },
        kind && !['good', 'excellent', 'best', 'forced'].includes(kind) ? h('i', { class: 'k', style: { background: CLASSES[kind].color } }, CLASSES[kind].icon) : null, m.san));
    });
    this.root.replaceChildren(...rows);
    // A list on wide screens, a single line on phones: keep the current move in the middle of either.
    const { root } = this, on = root.querySelector('.on');
    root.scrollTo(on ? on.offsetLeft + on.offsetWidth / 2 - root.clientWidth / 2 : 0, on ? on.offsetTop + on.offsetHeight / 2 - root.clientHeight / 2 : 0);
  }
}
