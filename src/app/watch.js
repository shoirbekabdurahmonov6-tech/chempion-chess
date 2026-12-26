// Watching a game between two people on other devices. Their moves come by themselves and are judged at
// once, as in live analysis. The spectator may also try moves of their own, from any position: the
// engine follows them there, the game goes on meanwhile, and one button leads back to it.
import { Clock } from '../core/clock.js';
import { Watch, watchLink } from '../net/watch.js';
import { account, home } from '../net/account.js';
import { keepAwake } from '../platform.js';
import { h, icon, button, toast } from '../ui/dom.js';
import { sound } from '../ui/sound.js';
import { t } from '../i18n/index.js';
import { LiveController } from './live.js';

const RESULT = { '1-0': 'winW', '0-1': 'winB', '1/2-1/2': 'drawn', '*': 'net.off' };
const split = uci => (uci ? uci.split(' ') : []);
/** How many moves two lines have in common from the start. */
const common = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };

export class WatchController extends LiveController {
  constructor(ui, app) { super(ui, app); this.panel.classList.add('watch-pane'); }

  /** `refused(why)`: the server does not let this device watch. */
  open(code, refused) {
    this.code = code;
    this.show();
    this.#begin(null);
    this.orient('w');
    history.replaceState(null, '', watchLink(code));
    const net = this.net = new Watch({ code, token: account.token }), on = (e, fn) => net.on(e, x => this.net === net && fn(x));
    on('change', () => this.#news());
    on('refused', why => { if (this.info) this.#head(); else { this.app.back(); refused(why); } });       // a game that has been seen stays on the screen
  }
  close() {
    if (!this.active) return;
    super.close();
    const { net } = this;
    this.net = null;
    net?.close();
    this.clock?.stop();
    this.#awake(false);
    history.replaceState(null, '', home());
  }
  #awake(on) { if (on !== this.awake) keepAwake(this.awake = on); }

  // --- what comes from the room -----------------------------------------------
  /** `info`: the game as the server tells it, or null before there is one. `real`: its moves. `branch`: how many of them the
   *  shown line follows before the spectator's own moves; null while the game itself is shown. `seen`: moves seen so far. */
  #begin(info) {
    const real = split(info?.uci);
    Object.assign(this, { info, real, branch: null, seen: real.length });
    this.#time();
    this.load(real);
    this.names();
  }
  /** The board shows the game as it stands now. */
  get following() { return this.branch === null && this.ply === this.real.length; }
  /** The two have begun another game, and this one is still on the screen. */
  get newer() { const g = this.net?.game; return !!g && g.at !== this.info?.at; }

  #news() {
    if (!this.newer) { if (this.net.game) this.#update(this.net.game); } else if (this.following) this.#next();
    this.#head();
  }
  #next() {
    const last = this.info && this.#record();
    this.#begin(this.net.game);
    if (!this.info.end && !this.real.length) sound.play('good');
    if (last) toast(t('watch.next'), 8000, { label: t('watch.last'), fn: () => this.#toReview(last) });
  }
  #update(info) {
    const { following, real: { length } } = this, real = split(info.uci), fresh = real.slice(length), ended = info.end && !this.info.end;
    Object.assign(this, { info, real });
    this.#time();
    this.game.players = this.players();
    this.names();
    if (ended && following) sound.play('end');
    if (fresh.length && this.branch !== null) {
      const own = this.game.uciMoves();
      if (common(own, real) === own.length) { this.#show(own, this.ply); return; }        // they have played just what was tried here
    } else if (fresh.length) {
      for (const u of fresh) this.game.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (following && !this.ui.board.holding) {
        this.ply = real.length;
        if (!ended) sound.forMove(this.game.moves.at(-1));
        this.draw();
        return;
      }
      // A piece in the spectator's hand is not torn away: the game comes back when they have let go of it.
      if (following) addEventListener('pointerup', () => setTimeout(() => { if (this.active && this.branch === null && this.ply === length) this.live(); }), { once: true });
    }
    this.draw(false);
  }
  /** The clocks of the position the game has reached. */
  #time() {
    const { info, real } = this;
    this.clock?.stop();
    this.clock = info?.left ? new Clock({ base: 0, inc: 0 }, info.left) : null;
    this.clock?.on('tick', () => { if (this.active && this.following) this.clocks(); });
    if (!info?.end && real.length >= 2) this.clock?.start(real.length % 2 ? 'b' : 'w');
    this.#awake(!info?.end);
  }

  // --- moving around --------------------------------------------------------------
  /** Shows a line of moves: the game itself for as long as they are the same, otherwise a variation of it. */
  #show(line, ply) {
    const n = common(line, this.real);
    this.branch = n === line.length ? null : n;
    this.load(this.branch === null ? this.real : line, ply);
  }
  live() { this.#show(this.real, this.real.length); }
  play(uci) {
    if (this.game.moves[this.ply]?.uci === uci) this.goto(this.ply + 1);
    else this.#show([...this.game.uciMoves(this.ply), uci], this.ply + 1);
    sound.forMove(this.game.moves[this.ply - 1]);
    return true;
  }
  undo() { if (this.branch !== null) { const line = this.game.uciMoves(this.game.moves.length - 1); this.#show(line, line.length); } }
  changed(animate) { super.changed(animate); this.#head(); }
  keep() { /* the room keeps the game */ }

  finish() { this.#toReview(this.#record()); }
  #toReview(game) { const { code } = this; this.app.review(game, () => this.app.watch(code)); }
  /** The game as the archive keeps it. */
  #record() {
    const { at, clocks, end } = this.info, { time, rated } = this.net.state.terms;
    return { id: at, date: new Date(at).toISOString(), players: this.players(), timeControl: time, rated, uci: this.real, clocks, result: end?.[0] ?? '*', reason: end?.[1] ?? 'imported', imported: true };
  }

  // --- drawing ----------------------------------------------------------------------
  players() {
    const g = this.info;
    if (!g) return super.players();
    const one = c => ({ type: 'human', ...g.seats[c], delta: g.delta?.[c], out: g.out[c][0] ? { n: g.out[c][0], s: g.out[c][1] } : undefined });
    return { w: one('w'), b: one('b') };
  }
  get over() { return super.over || !!this.ending(); }
  hello() { return this.ending() || t(this.info ? 'noMoves' : 'watch.wait'); }
  ending() {
    const end = this.following && this.info?.end;
    return end ? t('watch.ended', { result: t(RESULT[end[0]]), reason: t('reason.' + end[1]) }) + ' ' : '';
  }
  /** The running clocks, or in an earlier position those of that moment. A variation has none. */
  clocks() {
    const { info, following, ply, clock } = this;
    for (const bar of [this.ui.top, this.ui.bottom]) {
      const c = bar.color, last = ply - ((ply % 2 === 1) === (c === 'w') ? 0 : 1);          // this side's latest move
      bar.setClock(!clock || this.branch !== null ? null : following ? clock.remaining(c) : info.clocks[last - 1] ?? this.net?.state.terms.time.base ?? null, following && clock?.running === c);
    }
  }
  header() {
    this.title = h('h1', {}, t('watch.title'));
    this.go = button('', () => this.act?.(), 'primary');
    this.air = h('span', { class: 'air' });
    return h('header', { class: 'title' }, this.title, this.depth, this.air, this.go);
  }
  /** What is on the screen, and the way back to the game. */
  #head() {
    const { info, branch, following, net } = this;
    if (branch === null) this.seen = Math.max(this.seen, this.ply);
    const missed = this.real.length - this.seen, back = t(info?.end ? 'watch.back' : 'watch.live');
    const [label, act] = this.newer ? [t('watch.new'), () => { this.#next(); this.#head(); }]
      : !following ? [missed ? `${back} +${missed}` : back, () => this.live()] : info?.end ? [t('review'), () => this.finish()] : [];
    this.act = act;
    this.go.textContent = label ?? '';
    this.go.hidden = !act;
    this.air.hidden = !!act;
    if (!act) this.air.replaceChildren(!net?.online ? t('net.connecting') : h('span', { class: 'eyes', title: t('watch.count', { n: net.watchers }) }, icon('eye'), net.watchers),
      net?.online && info ? h('b', {}, t('watch.now')) : '');
    this.title.textContent = t(branch !== null ? 'watch.own' : info?.end && following ? 'watch.over' : 'watch.title');
    this.panel.classList.toggle('away', !!act);
    this.undoTool.disabled = branch === null;
  }
}
