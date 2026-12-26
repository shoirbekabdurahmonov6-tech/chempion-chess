// Playing mode: connects a GameSession to the board, bars, clock, bots and eval bar.
import { GameSession } from '../game/session.js';
import { parsePlacement, materialDiff, findKing, lostPieces, other } from '../core/board-map.js';
import { premoveTargets } from '../core/premove.js';
import { loadOpenings, openingOf } from '../core/openings.js';
import { botById, botMove, acceptsDraw } from '../engine/bots.js';
import { engines } from '../engine/service.js';
import { evaluate, known, scoreNow, scoreOf } from '../engine/evaluate.js';
import { settings, read, write } from '../storage/settings.js';
import { db } from '../storage/db.js';
import { h, button, toolButton, confirmBox, toast } from '../ui/dom.js';
import { canFullscreen, toggleFullscreen } from '../platform.js';
import { MoveList } from '../ui/movelist.js';
import { sound } from '../ui/sound.js';
import { t } from '../i18n/index.js';

const CURRENT = 'ccuz.current';
const STEADY = 10;               // search depth from which a score is calm enough to show
const wait = ms => new Promise(r => setTimeout(r, ms));

export const TIMES = ['none', '1+0', '3+2', '5+0', '10+0', '15+10', '30+0'];
export const parseTime = s => { if (!s || s === 'none') return null; const [m, i] = s.split('+').map(Number); return { base: m * 60000, inc: i * 1000 }; };

export class PlayController {
  constructor(ui, app) {
    this.ui = ui;            // {board, evalBar, top, bottom, panel}
    this.app = app;          // {openMenu, openSettings, openDesigns, review, gameOver}
    this.view = null;        // null = live position, otherwise a ply number
    this.token = 0;          // changes whenever pending bot work becomes stale
    this.list = new MoveList(p => this.goto(p));
    this.#buildPanel();
    settings.on('change', () => this.active && this.refresh());
  }

  // --- life cycle ---------------------------------------------------------
  start({ mode = settings.get('mode'), bot = settings.get('bot'), color = settings.get('color'), time = settings.get('time') } = {}) {
    for (const [k, v] of Object.entries({ mode, bot, color, time })) settings.set(k, v);
    const me = color === 'random' ? (Math.random() < .5 ? 'w' : 'b') : color;
    const b = botById(bot);
    const players = mode === 'bot'
      ? { [me]: { type: 'human', name: t('you'), elo: settings.get('myElo') }, [other(me)]: { type: 'bot', botId: b.id, name: b.name, elo: b.elo, piece: b.piece } }
      : { w: { type: 'human', name: t('player1') }, b: { type: 'human', name: t('player2') } };
    this.load(new GameSession({ players, timeControl: parseTime(time) }));
  }
  resume() {
    const saved = read(CURRENT);
    if (saved && !saved.result) try { this.load(GameSession.fromJSON(saved)); return; } catch { write(CURRENT, null); }
    this.start();
  }
  load(session) {
    this.session?.clock?.stop();
    this.session?.clear();
    this.token++;
    this.session = session;
    this.view = null;
    session.on('move', m => { sound.forMove(m); this.view = null; this.#save(); this.refresh(); });
    session.on('undo', () => { this.token++; this.view = null; this.#save(); this.refresh(); });
    session.on('turn', () => this.#next());
    session.on('premoves', () => this.refresh());
    session.on('tick', () => this.#clocks());
    session.on('end', e => this.#ended(e));
    this.activate();
    if (session.clock && session.moves.length >= 2) session.clock.start(session.turn);
    this.#next();
  }
  activate() {
    this.active = true;
    const { board, panel } = this.ui;
    board.hooks = {
      canPick: s => this.#canPick(s), targets: (s, mode) => this.#targets(s, mode),
      onMove: (a, b, mode, dragged) => this.#onMove(a, b, mode, dragged), onCancel: () => this.session.clearPremoves(),
    };
    panel.replaceChildren(this.panel);
    this.orient(this.human ?? 'w');
    this.refresh(false);
    loadOpenings().then(() => this.active && this.#opening());
  }
  deactivate() { this.active = false; this.token++; this.session?.clock?.stop(); engines.analyst.stop(); }

  /** Colour of the single human player, or null when two people share the board. */
  get human() {
    const p = this.session.players;
    return p.w.type === 'bot' ? 'b' : p.b.type === 'bot' ? 'w' : null;
  }
  get bot() { const c = this.human; return c ? this.session.players[other(c)] : null; }

  // --- turns --------------------------------------------------------------
  #next() {
    const s = this.session;
    if (s.over) return;
    if (s.players[s.turn].type === 'bot') this.#botTurn();
    else if (s.premoves.length) {
      const token = this.token;
      setTimeout(() => { if (token === this.token && !s.over) s.playPremove(); }, 90);
    }
  }
  async #botTurn() {
    const token = ++this.token, s = this.session, bot = botById(s.players[s.turn].botId);
    const left = s.clock?.remaining(s.turn) ?? Infinity;
    const pause = s.moves.length < 2 ? 450 : Math.min(500 + Math.random() * 700, left / 40);
    try {
      const [uci] = await Promise.all([botMove(engines.player, left < 15000 ? { ...bot, movetime: Math.min(bot.movetime ?? 200, 200) } : bot, s), wait(pause)]);
      if (token !== this.token || s.over || !uci) return;
      s.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch (e) {
      console.error(e);
      if (token === this.token) toast(t('engineFail'), 8000);
    }
  }

  // --- board input --------------------------------------------------------
  #canPick(square) {
    const s = this.session;
    if (s.over) return null;
    if (this.view !== null) { this.goto(null); return null; }
    const p = s.virtualBoard.get(square);
    if (!p) return null;
    const me = this.human;
    if (p[0] === s.turn && (!me || me === s.turn) && !s.premoves.length) return 'move';
    return me && p[0] === me && settings.get('premove') ? 'premove' : null;
  }
  #targets(square, mode) {
    return mode === 'premove' ? premoveTargets(this.session.virtualBoard, square) : this.session.legalFrom(square);
  }
  async #askPiece(color, to) { return settings.get('autoQueen') ? 'q' : this.ui.board.askPromotion(color, to); }
  #onMove(from, to, mode, dragged) {
    const s = this.session;
    if (mode === 'premove') { sound.play('premove'); s.addPremove({ from, to, promotion: 'q' }); return true; }
    if (!s.needsPromotion(from, to)) { this.instant = dragged; const ok = !!s.move({ from, to }); this.instant = false; return ok; }
    const color = s.turn, ply = s.moves.length;
    this.#askPiece(color, to).then(promotion => {
      if (promotion && s.moves.length === ply && this.session === s) s.move({ from, to, promotion });
      else this.refresh();
    });
    return true;
  }

  // --- actions ------------------------------------------------------------
  undo() {
    const s = this.session, me = this.human;
    if (s.over || !s.moves.length) return;
    if (!me) { s.undo(1); return; }
    const n = s.turn === me ? 2 : 1;
    if (s.moves.length < n || (n === 1 && s.moves.length === 1 && me === 'b')) return;
    s.undo(n);
  }
  async resign() {
    const s = this.session;
    if (s.over || !s.moves.length) return;
    if (await confirmBox(t('resignAsk'), t('yes'), t('cancel'))) s.resign(this.human ?? s.turn);
  }
  async draw() {
    const s = this.session;
    if (s.over) return;
    if (!this.human) { if (await confirmBox(t('drawAsk'), t('yes'), t('cancel'))) s.finish('1/2-1/2', 'agreed'); return; }
    const e = known(s, s.moves.length, settings.get('level')), score = e ? scoreOf(e) : this.score;
    if (acceptsDraw(score, other(this.human), s.moves.length)) s.finish('1/2-1/2', 'agreed');
    else toast(t('drawNo', { name: this.bot.name }));
  }
  async hint() {
    const s = this.session, fen = s.fen;
    if (s.over || (this.human && s.turn !== this.human)) return;
    this.goto(null);
    const u = (await evaluate(engines.analyst, s, s.moves.length, { level: settings.get('level') })).lines[0]?.pv[0];
    if (u && s.fen === fen) this.ui.board.setArrows([{ from: u.slice(0, 2), to: u.slice(2, 4), color: '#5fb04a' }]);
  }
  goto(ply) {
    const n = this.session.moves.length;
    this.view = ply === null || ply >= n ? null : Math.max(0, ply);
    this.refresh();
  }
  step(d) { this.goto((this.view ?? this.session.moves.length) + d); }
  orient(c) {
    this.side = c;
    this.ui.board.setOrientation(c);
    this.ui.evalBar.setOrientation(c);
    const { players } = this.session;
    this.ui.bottom.setPlayer(players[c], c);
    this.ui.top.setPlayer(players[other(c)], other(c));
  }
  flip() { this.orient(other(this.side)); this.refresh(false); }

  async #ended({ result, reason }) {
    write(CURRENT, null);
    this.token++;
    sound.play('end');
    this.refresh();
    const s = this.session;
    if (s.moves.length >= 2) await db.put('games', s.toJSON());
    setTimeout(() => this.session === s && this.active && this.app.gameOver(s), 700);
  }
  #save() { if (!this.session.over) write(CURRENT, this.session.toJSON()); }

  // --- drawing ------------------------------------------------------------
  refresh(animate = true) {
    if (!this.active) return;
    const s = this.session, { board } = this.ui, live = this.view === null;
    const ply = live ? s.moves.length : this.view, fen = s.fenAt(ply);
    const map = live ? s.virtualBoard : parsePlacement(fen);
    board.dots = settings.get('dots');
    board.setPosition(map, { animate: animate && !this.instant && settings.get('anim') });
    const last = s.moves[ply - 1];
    const real = parsePlacement(fen);
    board.setMarks({
      last: last ? [last.from, last.to] : [], check: last?.check ? findKing(real, fen.split(' ')[1]) : null,
      premove: live ? s.premoves.flatMap(p => [p.from, p.to]) : [],
    });
    board.setArrows([]);
    drawTrays(this.ui, s.moves.slice(0, ply), real);
    this.#clocks();
    this.list.render(s.moves, ply, null, s.startTurn);
    this.#status();
    this.#opening();
    this.#evaluate(ply);
  }
  #clocks() {
    const s = this.session, c = s.clock;
    for (const bar of [this.ui.top, this.ui.bottom]) {
      bar.setClock(c ? c.remaining(bar.color) : null, c?.running === bar.color);
      bar.setActive(!s.over && s.turn === bar.color);
    }
    if (c && this.human && c.running === this.human) {
      const low = c.remaining(this.human) < 10000;
      if (low && !this.warned) sound.play('low');
      this.warned = low;
    }
  }
  #status() {
    const s = this.session;
    let text;
    if (s.over) text = s.result === '1/2-1/2' ? t('drawn') : s.result === '1-0' ? t('winW') : t('winB');
    else if (s.premoves.length) text = t('premoveOn', { n: s.premoves.length });
    else if (this.human) text = s.turn === this.human ? t('yourTurn') : t('thinking', { name: this.bot.name });
    else text = t(s.turn === 'w' ? 'turnW' : 'turnB');
    this.status.textContent = text;
    this.status.classList.toggle('mine', !s.over && s.turn === this.human);
    this.after.hidden = !s.over;
    for (const b of this.inGame) b.disabled = s.over;
  }
  #opening() {
    const o = openingOf(this.session.moves);
    this.opening.textContent = o ? `${o.eco} · ${o.name}` : '';
    this.opening.hidden = !o;
  }
  async #evaluate(ply) {
    const { evalBar } = this.ui, s = this.session, level = settings.get('level');
    if (!settings.get('evalBar')) return;
    const show = e => { this.score = scoreNow(s, ply, e); evalBar.set(this.score); };
    const e = known(s, ply, level), key = `${s.id} ${ply} ${s.fenAt(ply)}`;
    if (e || !ply) show(e);
    if (e) { this.evaluating = null; engines.analyst.stop(); return; }
    if (this.evaluating === key) return;
    this.evaluating = key;
    const fresh = () => this.active && this.evaluating === key;
    try {
      const res = await evaluate(engines.analyst, s, ply, { level, onInfo: r => { if (r.depth >= STEADY && fresh()) show(r); } });
      if (fresh() && !res.aborted) show(res);
    } catch { /* the bot turn reports engine trouble */ }
    if (this.evaluating === key) this.evaluating = null;
  }

  #buildPanel() {
    const a = this.app;
    this.status = h('p', { class: 'status', role: 'status' });
    this.opening = h('p', { class: 'opening' });
    this.after = h('div', { class: 'grid2' }, button(t('review'), () => a.review(this.session.toJSON()), 'primary'), button(t('rematch'), () => this.start()));
    this.subtitle = h('small');
    this.inGame = [
      toolButton('flag', t('resign'), t('resign'), () => this.resign()), toolButton('undo', t('undo'), t('short.undo'), () => this.undo()),
      toolButton('hint', t('hint'), t('hint'), () => this.hint()), toolButton('equal', t('draw'), t('draw'), () => this.draw())];
    const [resign, undo, hint, draw] = this.inGame;
    this.panel = h('div', { class: 'pane play-pane' },
      h('header', { class: 'title' }, h('h1', {}, t('appName')), this.subtitle),
      this.list.root, this.opening, this.status, this.after,
      // The first row is always at hand. Phones hide the second one: the same things are in the menu.
      h('div', { class: 'tools' }, toolButton('menu', t('menu'), t('menu'), () => a.openMenu()), resign, undo, hint,
        toolButton('prev', t('prev'), t('short.prev'), () => this.step(-1)), toolButton('next', t('next'), t('short.next'), () => this.step(1))),
      h('div', { class: 'tools more' }, draw, toolButton('flip', t('flip'), t('short.flip'), () => this.flip()),
        toolButton('palette', t('designs'), t('short.design'), () => a.openDesigns()), toolButton('gear', t('settings'), t('settings'), () => a.openSettings()),
        canFullscreen() ? toolButton('full', t('full'), t('short.full'), toggleFullscreen) : null));
  }
}

/** Shows which pieces left the board. Shared with review mode. */
export function drawTrays(ui, moves, map) {
  const lost = lostPieces(moves), diff = materialDiff(map), own = settings.get('tray') === 'lost';
  for (const bar of [ui.top, ui.bottom]) {
    const c = own ? bar.color : other(bar.color);
    bar.setTray(lost[c].map(p => c + p), bar.color === 'w' ? diff : -diff, t(own ? 'lostTitle' : 'takenTitle'));
  }
}
