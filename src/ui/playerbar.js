// Name, rating, pieces that left the board, and clock for one side. In a game against a person also
// how often they left the app, and the rating points the game was worth.
import { h, icon } from './dom.js';
import { formatClock } from '../core/clock.js';
import { t, nameOf } from '../i18n/index.js';

/** +10, −8, 0 */
export const signed = n => (n > 0 ? '+' + n : n < 0 ? '−' + -n : '0');
export const gained = n => h('b', { class: n > 0 ? 'up' : n < 0 ? 'down' : '' }, signed(n));

export class PlayerBar {
  constructor(root) {
    this.root = root;
    this.avatar = h('span', { class: 'av' });
    this.name = h('b');
    this.elo = h('span', { class: 'elo' });
    this.out = h('span', { class: 'out', hidden: true }, icon('exit'), h('b'));
    this.tray = h('span', { class: 'tray' });
    this.plus = h('span', { class: 'plus' });
    this.clock = h('span', { class: 'clock' });
    root.append(this.avatar, h('span', { class: 'who' }, this.name, this.elo), this.out, h('span', { class: 'traybox' }, this.tray, this.plus), this.clock);
  }
  setPlayer(p, color) {
    this.color = color;
    this.root.dataset.color = color;
    this.name.textContent = nameOf(p);
    this.elo.replaceChildren(p.elo && p.type !== 'bot' ? `(${p.elo + (p.delta ?? 0)})` : '', ...(p.delta == null ? [] : [' ', gained(p.delta)]));
    this.avatar.replaceChildren(p.type === 'bot' ? h('i', { class: `pc ${color}${p.piece ?? 'N'}` }) : icon('user'));
    this.out.hidden = !p.out;
    if (p.out) { this.out.lastChild.textContent = p.out.n; this.out.title = t('net.outTitle', p.out); }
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
