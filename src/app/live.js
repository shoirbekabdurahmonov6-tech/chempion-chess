// Live analysis: moves of a game played elsewhere are entered by hand, and the position is judged
// at once. Works for both colours and needs no network. The same screen serves for own moves in a
// game that is given (branch.js) and for watching a game, where the moves come by themselves (watch.js).
import { GameSession } from '../game/session.js';
import { parsePlacement, findKing, other } from '../core/board-map.js';
import { openingAt } from '../core/openings.js';
import { scoreNow } from '../engine/evaluate.js';
import { engines } from '../engine/service.js';
import { LiveReview } from '../review/live.js';
import { CLASSES, BAD } from '../review/classify.js';
import { explain, lineToSan } from '../review/coach.js';
import { settings, read, write } from '../storage/settings.js';
import { db } from '../storage/db.js';
import { winPercent, formatScore } from '../core/eval-math.js';
import { h, button, iconButton, dialog, toast } from '../ui/dom.js';
import { MoveList } from '../ui/movelist.js';
import { Graph } from '../ui/graph.js';
import { sound } from '../ui/sound.js';
import { t } from '../i18n/index.js';
import { drawTrays } from './play.js';

const SAVED = 'ccuz.live', BEST = '#5fb04a';
const kindIcon = k => h('i', { class: 'k', style: { background: CLASSES[k].color } }, CLASSES[k].icon);
const newPlayers = () => ({ w: { type: 'human', name: t('white') }, b: { type: 'human', name: t('black') } });

export class LiveController {
  constructor(ui, app) {
    this.ui = ui;
    this.app = app;
    this.side = 'w';
    this.list = new MoveList(p => this.goto(p));
    this.graph = new Graph(p => this.goto(p));
    this.review = new LiveReview(engines.analyst, engines.thinker);
    this.review.on('lines', x => this.#lines(x));
    this.review.on('move', x => { this.single = x; this.#moment(); this.#marks(); });
    this.review.on('report', r => { this.report = r; this.#moment(); this.#marks(); });
    this.review.on('fail', e => { console.error(e); toast(t('engineFail'), 8000); });
    this.#buildPanel();
    settings.on('change', () => this.active && this.draw(false));
    // Nobody looks at a hidden page: that saves the battery.
    document.addEventListener('visibilitychange', () => { if (this.active) document.hidden ? this.review.rest() : this.draw(false); });
  }

  open() {
    this.show();
    const saved = read(SAVED);
    this.load(saved?.uci ?? [], saved?.ply);
    this.orient(this.side);
  }
  /** Takes over the board and the panel. */
  show() {
    this.active = true;
    this.shown = null;
    this.ui.board.hooks = { canPick: s => this.#canPick(s), targets: s => this.#here().legalFrom(s), onMove: (a, b) => this.#enter(a, b), onCancel() {} };
    this.ui.panel.replaceChildren(this.panel);
  }
  close() {
    if (!this.active) return;
    this.active = false;
    this.review.stop();
  }

  /** Rebuilds the game from its moves; also how a wrong entry is taken back. */
  load(uci, ply = uci.length) {
    this.game = GameSession.fromJSON({ id: this.game?.id ?? Date.now(), players: this.players(), startFen: undefined, uci, date: new Date().toISOString() });
    this.ply = Math.min(ply, this.game.moves.length);
    this.changed();
  }
  changed(animate) { this.keep(); this.draw(animate); }
  /** What must survive a closed app. */
  keep() { write(SAVED, this.game.moves.length ? { uci: this.game.uciMoves(), ply: this.ply } : null); }
  players() { return newPlayers(); }

  // --- entering moves -----------------------------------------------------
  #trial;
  /** The game as it stands at the shown position, for legal moves. */
  #here() {
    if (this.ply === this.game.moves.length) return this.game;
    const startFen = this.game.fenAt(this.ply);
    return this.#trial?.startFen === startFen ? this.#trial : this.#trial = new GameSession({ players: this.game.players, startFen });
  }
  #canPick(square) {
    const g = this.#here();
    return !g.over && parsePlacement(g.fen).get(square)?.[0] === g.turn ? 'move' : null;
  }
  #enter(from, to) {
    const g = this.#here(), ply = this.ply;
    if (!g.needsPromotion(from, to)) return this.play(from + to);
    this.ui.board.askPromotion(g.turn, to).then(p => (p && this.active && this.ply === ply ? this.play(from + to + p) : this.draw()));
    return true;
  }
  play(uci) {
    const old = this.game.uciMoves();
    if (old[this.ply] === uci) { this.goto(this.ply + 1); return true; }          // same move again: just step on
    if (this.ply < old.length) {
      const ply = this.ply;
      this.load([...old.slice(0, ply), uci]);
      toast(t('live.replaced', { n: old.length - ply }), 6000, { label: t('live.restore'), fn: () => this.active && this.load(old) });
    } else {
      if (!this.game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })) return false;
      this.ply = this.game.moves.length;
      this.changed();
    }
    sound.forMove(this.game.moves.at(-1));
    return true;
  }
  undo() { if (this.game.moves.length) this.load(this.game.uciMoves(this.game.moves.length - 1)); }
  goto(ply) {
    this.ply = Math.max(0, Math.min(this.game.moves.length, ply));
    this.changed();
  }
  step(d) { this.goto(this.ply + d); }
  orient(c) {
    this.side = c;
    this.ui.board.setOrientation(c);
    this.ui.evalBar.setOrientation(c);
    this.names();
    this.draw(false);
  }
  names() {
    const { players } = this.game, c = this.side;
    this.ui.bottom.setPlayer(players[c], c);
    this.ui.top.setPlayer(players[other(c)], other(c));
  }
  flip() { this.orient(other(this.side)); }

  /** Result and names are asked at the end, so nothing stands in the way of the first move. */
  finish() {
    const g = this.game;
    if (!g.moves.length) { this.app.back(); return; }
    const name = (id, label) => h('label', { class: 'field' }, label, h('input', { id, type: 'text', maxlength: 40, autocomplete: 'off' }));
    const end = async result => {
      const names = { w: d.el.querySelector('#live-w').value.trim(), b: d.el.querySelector('#live-b').value.trim() };
      d.close();
      const saved = { ...g.toJSON(), id: Date.now(), date: new Date().toISOString(), imported: true };
      for (const c of ['w', 'b']) if (names[c]) saved.players[c] = { ...saved.players[c], name: names[c] };
      if (!g.over) Object.assign(saved, { result, reason: result === '1/2-1/2' ? 'agreed' : 'imported' });
      write(SAVED, null);
      await db.put('games', saved);
      this.app.review(saved);
    };
    const d = dialog(t('live.finish'), h('div', { class: 'stack' },
      h('div', { class: 'grid2' }, name('live-w', t('white')), name('live-b', t('black'))),
      g.over ? button(t('review'), () => end(), 'primary wide') : [
        h('p', {}, t('live.result')),
        h('div', { class: 'grid2' }, button(t('winW'), () => end('1-0')), button(t('winB'), () => end('0-1')), button(t('drawn'), () => end('1/2-1/2')), button(t('live.noResult'), () => end('*')))],
      button(t('live.discard'), () => { d.close(); this.load([]); }, 'link')), { cls: 'small' });
  }

  // --- drawing ------------------------------------------------------------
  draw(animate = true) {
    if (!this.active) return;
    const g = this.game, { board, top, bottom } = this.ui, fen = g.fenAt(this.ply), map = parsePlacement(fen), shown = `${this.ply} ${g.uciMoves(this.ply).join(' ')}`;
    board.dots = settings.get('dots');
    board.setPosition(map, { animate: animate && settings.get('anim') });
    drawTrays(this.ui, g.moves.slice(0, this.ply), map);
    for (const b of [top, bottom]) b.setActive(!this.over && b.color === fen.split(' ')[1]);
    this.clocks();
    if (shown !== this.shown) {            // otherwise what the engine has said about this position still holds
      this.shown = shown;
      board.setArrows([]);
      this.lines.replaceChildren();
      this.depth.textContent = '';
    }
    this.#moment();
    this.#marks();
    this.review.follow(g, this.ply, settings.get('level'));
  }
  /** Nobody is to move in the shown position. */
  get over() { return this.game.over && this.ply === this.game.moves.length; }
  clocks() { for (const b of [this.ui.top, this.ui.bottom]) b.setClock(null); }
  /** Review entry for a ply, if the running report already covers exactly that move. */
  #entry(ply) {
    const after = this.game.moves[ply - 1]?.after;
    if (!after) return null;
    return this.report?.path[ply - 1] === after ? this.report.moves[ply - 1] : this.single?.after === after ? this.single.entry : null;
  }
  #marks() {
    const g = this.game, m = g.moves[this.ply - 1], r = this.#entry(this.ply), fen = g.fenAt(this.ply);
    this.ui.board.setMarks({
      last: m ? [m.from, m.to] : [], tint: r ? CLASSES[r.kind].color : null,
      check: m?.check ? findKing(parsePlacement(fen), fen.split(' ')[1]) : null, badge: r ? { square: m.to, ...CLASSES[r.kind] } : null,
    });
    const covered = g.moves.map((_, i) => this.#entry(i + 1)), whole = covered.every(Boolean) && this.report?.moves.length === g.moves.length;
    this.list.render(g.moves, this.ply, covered.map(x => x?.kind), g.startTurn, undefined, this.branch ?? undefined);
    const acc = whole && this.branch == null ? this.report.accuracy : {};
    for (const c of ['w', 'b']) this.acc[c].textContent = acc[c] == null ? '–' : acc[c].toFixed(1);
    if (whole) this.graph.render(this.report.wins, this.report.moves, this.ply);
    else if (!g.moves.length) this.graph.render([50, 50], [], 0);
  }
  /** What the last move was worth, in words. */
  #moment() {
    const g = this.game, m = g.moves[this.ply - 1], r = this.#entry(this.ply);
    if (!m) this.text.replaceChildren(this.hello());
    else if (r) this.text.replaceChildren(kindIcon(r.kind), ' ', this.ending(), explain(m, r, g.moves[this.ply - 2], openingAt(m.after)?.name), r.draft ? h('small', { class: 'draft' }, ' ' + t('live.draft')) : '');
    else this.text.replaceChildren(this.ending(), t('live.checking', { san: m.san }));
    this.text.classList.toggle('bad', !!r && BAD.has(r.kind));
  }
  /** Said before the first move. */
  hello() { return t('live.hello'); }
  /** Said about the end of the game, before the last move is judged. */
  ending() { return ''; }
  #lines({ ply, lines, depth, final }) {
    if (!this.active || ply !== this.ply) return;
    const g = this.game, fen = g.fenAt(ply), score = scoreNow(g, ply, { lines, final });
    if (depth >= 10 || final) this.ui.evalBar.set(score);
    if (!lines.length) { this.lines.replaceChildren(h('p', { class: 'note' }, t(g.reason ? 'reason.' + g.reason : 'drawn'))); return; }
    this.lines.replaceChildren(...lines.slice(0, 3).map(l => h('button', { type: 'button', class: 'ln', title: t('live.playLine'), onclick: () => this.play(l.pv[0]) },
      h('b', { class: winPercent(l.score) >= 50 ? 'light' : 'dark' }, formatScore(l.score)), h('span', {}, lineToSan(fen, l.pv)))));
    this.depth.textContent = t('live.depth', { n: depth });
    if (depth >= 10) { const u = lines[0].pv[0]; this.ui.board.setArrows([{ from: u.slice(0, 2), to: u.slice(2, 4), color: BEST }]); }
  }

  #buildPanel() {
    this.text = h('p', { class: 'coach-text', role: 'status' });
    this.lines = h('div', { class: 'lines' });
    this.depth = h('small');
    this.acc = { w: h('div', { class: 'cell light' }, '–'), b: h('div', { class: 'cell dark' }, '–') };
    this.panel = h('div', { class: 'pane review-pane live-pane' }, this.header(),
      h('div', { class: 'coach' }, this.text), this.lines,
      h('div', { class: 'r3 acc' }, h('span', { class: 'lab' }, t('rev.accuracy')), this.acc.w, this.acc.b),
      this.graph.root, this.list.root,
      h('div', { class: 'tools' },
        iconButton('first', t('first'), () => this.goto(0)), iconButton('prev', t('prev'), () => this.step(-1)),
        iconButton('next', t('next'), () => this.step(1)), this.undoTool = iconButton('undo', t('live.undo'), () => this.undo()),
        iconButton('flip', t('flip'), () => this.flip()), iconButton('palette', t('designs'), () => this.app.openDesigns()),
        iconButton('close', t('rev.back'), () => this.quit())));
  }
  header() { return h('header', { class: 'title' }, h('h1', {}, t('live.title')), this.depth, button(t('live.end'), () => this.finish(), 'link')); }
  quit() { this.app.back(); }
}
