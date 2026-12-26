// Name, rating, pieces that left the board, and clock for one side.
import { h, icon } from './dom.js';
import { formatClock } from '../core/clock.js';
import { t } from '../i18n/index.js';

export class PlayerBar {
  constructor(root) {
    this.root = root;
    this.avatar = h('span', { class: 'av' });
    this.name = h('b');
    this.elo = h('span', { class: 'elo' });
    this.tray = h('span', { class: 'tray' });
    this.plus = h('span', { class: 'plus' });
    this.clock = h('span', { class: 'clock' });
    root.append(this.avatar, h('span', { class: 'who' }, this.name, this.elo), h('span', { class: 'traybox' }, this.tray, this.plus), this.clock);
  }
  setPlayer(p, color) {
    this.color = color;
    this.root.dataset.color = color;
    this.name.textContent = p.name;
    this.elo.textContent = p.elo ? `(${p.elo})` : '';
    this.avatar.replaceChildren(p.type === 'bot' ? h('i', { class: `pc ${color}${p.piece ?? 'N'}` }) : icon('user'));
  }
  /** pieces: ['wQ','wP',…], ahead: material lead (number > 0) or 0 */
  setTray(pieces, ahead, title) {
    const key = pieces.join() + ahead;
    if (key === this.key) return;
    this.key = key;
    this.tray.title = title;
    this.tray.setAttribute('aria-label', `${title}: ${pieces.map(p => t('piece.' + p[1])).join(', ') || '0'}`);
    this.tray.replaceChildren(...pieces.map((p, i) => h('i', { class: `pc ${p}` + (i && pieces[i - 1] !== p ? ' gap' : '') })));
    this.plus.textContent = ahead > 0 ? '+' + ahead : '';
  }
  setClock(ms, active) {
    this.clock.hidden = ms == null;
    if (ms == null) return;
    const s = formatClock(ms);
    if (this.clock.textContent !== s) this.clock.textContent = s;
    this.clock.classList.toggle('active', active);
    this.clock.classList.toggle('low', ms < 20000);
  }
  setActive(on) { this.root.classList.toggle('turn', on); }
}
