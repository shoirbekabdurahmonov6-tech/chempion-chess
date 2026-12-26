// Playing mode: connects a GameSession to the board, bars, clock, bots and eval bar. In a game
// against a person on another device `room` (net/room.js) carries it; hints and evaluation are off.
import { GameSession } from '../game/session.js';
import { parsePlacement, materialDiff, findKing, lostPieces, other } from '../core/board-map.js';
import { premoveTargets } from '../core/premove.js';
import { exchange } from '../core/ladder.js';
import { loadOpenings, openingOf } from '../core/openings.js';
import { botById, botMove, acceptsDraw } from '../engine/bots.js';
import { engines } from '../engine/service.js';
import { evaluate, known, scoreNow, scoreOf } from '../engine/evaluate.js';
import { settings, read, write } from '../storage/settings.js';
import { db } from '../storage/db.js';
import { h, icon, button, toolButton, confirmBox, toast } from '../ui/dom.js';
import { canFullscreen, toggleFullscreen } from '../platform.js';
import { MoveList } from '../ui/movelist.js';
import { signed } from '../ui/playerbar.js';
import { sound } from '../ui/sound.js';
import { t } from '../i18n/index.js';

const CURRENT = 'ccuz.current';
const STEADY = 10;               // search depth from which a score is calm enough to show
const wait = ms => new Promise(r => setTimeout(r, ms));

export const TIMES = ['none', '1+0', '3+2', '5+0', '10+0', '15+10', '30+0'];
export const parseTime = s => { if (!s || s === 'none') return null; const [m, i] = s.split('+').map(Number); return { base: m * 60000, inc: i * 1000 }; };
export const timeName = x => (x === 'none' ? t('noTime') : x.replace(/\+0$/, ' daq'));

export class PlayController {
  constructor(ui, app) {
    this.ui = ui;            // {board, evalBar, top, bottom, panel}
    this.app = app;          // {openMenu, openSettings, openDesigns, review, gameOver, showEval}
    this.room = null;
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
    if (saved && !saved.result) try {
      const session = GameSession.fromJSON(saved);
      const room = saved.room ? this.app.rejoin(saved.room, session) : null;
      if (saved.room && !room) throw new Error('signed out');
      this.load(session, room);
      return;
    } catch (e) { console.warn(e); write(CURRENT, null); }
    this.start();
  }
  load(session, room = null) {
    if (this.room !== room) this.leaveRoom();              // while the old session still listens: its end is kept
    this.session?.clock?.stop();
    this.session?.clear();
    this.token++;
    this.session = session;
    if (room && this.room !== room) this.#follow(room);
    this.room = room;
    this.view = null;
    session.on('move', m => { sound.forMove(m); this.view = null; this.#save(); this.refresh(); });
    session.on('undo', () => { this.token++; this.view = null; this.#save(); this.refresh(); });
    session.on('turn', () => this.#next());
    session.on('premoves', () => this.refresh());
    session.on('tick', () => this.#clocks());
    session.on('end', e => this.#ended(e));
    this.activate();
    if (room) this.#save();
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
    this.#tools();
    this.orient(this.human ?? 'w');
    this.refresh(false);
    loadOpenings().then(() => this.active && this.#opening());
  }
  deactivate() { this.active = false; this.token++; this.session?.clock?.stop(); engines.analyst.stop(); this.app.showEval(true); }
  /** Asks before an unfinished game is given up. A look at something else (`aside`) ends only a game against a person. */
  async mayLeave(aside = false) {
    const s = this.session, n = s?.moves.length;
    if (!s || s.over || (!s.online && (aside || n <= 3))) return true;
    return confirmBox(t(!s.online ? 'newAsk' : n < 2 ? 'net.abortAsk' : 'net.leaveAsk'), t('yes'), t('cancel'));
  }
  /** Leaves the opponent for good; an unfinished game is lost. */
  leaveRoom() {
    const { room } = this;
    this.room = null;
    room?.leave();
  }

  /** Colour of the player at this device, or null when two people share the board. */
  get human() {
    const p = this.session.players;
    return p.w.type !== 'human' ? 'b' : p.b.type !== 'human' ? 'w' : null;
  }
  get rival() { const c = this.human; return c ? this.session.players[other(c)] : null; }
  /** A game against a person is on: no evaluation, no hints, no way back. */
  get fair() { return this.session.online && !this.session.over; }

  // --- turns --------------------------------------------------------------
  #next() {
    const s = this.session;
    if (s.over) return;
    const { type } = s.players[s.turn];
    if (type === 'bot') this.#botTurn();
    else if (type === 'human' && s.premoves.length) {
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
    if (s.over || this.room?.waiting) return null;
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
    if (s.over || this.fair || !s.moves.length) return;
    if (!me) { s.undo(1); return; }
    const n = s.turn === me ? 2 : 1;
    if (s.moves.length < n || (n === 1 && s.moves.length === 1 && me === 'b')) return;
    s.undo(n);
  }
  async resign() {
    const s = this.session, { room } = this;
    if (s.over || (!room && !s.moves.length)) return;
    if (!await confirmBox(t(room && s.moves.length < 2 ? 'net.abortAsk' : 'resignAsk'), t('yes'), t('cancel'))) return;
    if (room) this.#tell(room.resign()); else s.resign(this.human ?? s.turn);
  }
  /** What was meant for the server did not get there. */
  #tell(sent) { if (!sent) toast(t('net.offline')); }
  async draw() {
    const s = this.session, { room } = this;
    if (s.over) return;
    if (room) { room.offered || room.mayOffer ? this.#tell(room.draw()) : toast(t(room.offering ? 'net.offering' : 'net.offerLater')); return; }
    if (!this.human) { if (await confirmBox(t('drawAsk'), t('yes'), t('cancel'))) s.finish('1/2-1/2', 'agreed'); return; }
    const e = known(s, s.moves.length, settings.get('level')), score = e ? scoreOf(e) : this.score;
    if (acceptsDraw(score, other(this.human), s.moves.length)) s.finish('1/2-1/2', 'agreed');
    else toast(t('drawNo', { name: this.rival.name }));
  }
  async hint() {
    const s = this.session, fen = s.fen;
    if (s.over || this.fair || (this.human && s.turn !== this.human)) return;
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
    this.#names();
  }
  #names() {
    const { players } = this.session, c = this.side;
    this.ui.bottom.setPlayer(players[c], c);
    this.ui.top.setPlayer(players[other(c)], other(c));
  }
  flip() { this.orient(other(this.side)); this.refresh(false); }

  async #ended({ result, reason }) {
    write(CURRENT, null);
    this.token++;
    if (this.active) { sound.play('end'); this.#names(); }
    this.refresh();
    const s = this.session, left = s.online && !this.room;
    if (s.moves.length >= 2) await db.put('games', s.toJSON());
    setTimeout(() => this.session === s && this.active && !left && this.app.gameOver(s), 700);
  }
  #save() { if (!this.session.over) write(CURRENT, { ...this.session.toJSON(), room: this.room?.code }); }

  // --- a person on another device -------------------------------------------
  #follow(room) {
    const on = (event, fn) => room.on(event, () => this.room === room && fn());
    on('change', () => this.#roomChanged());
    on('closed', () => this.#roomChanged());
    on('delta', async () => { const g = this.session.toJSON(); db.put('games', { ...await db.get('games', g.id), ...g }); });
    on('noDraw', () => toast(t('drawNo', { name: this.rival.name })));
  }
  /** The server has let go of the room. `why`: 'elsewhere' means that the player has opened the game in another window. */
  roomGone(room, why) {
    if (this.room !== room || !room.live) return;
    room.why = why;
    if (why === 'elsewhere') this.#status(); else this.session.finish('*', 'gone');
  }
  #takeOver() {
    const session = GameSession.fromJSON(this.session.toJSON()), room = this.app.rejoin(this.room.code, session);
    if (room) this.load(session, room);
  }
  /** Which side one has, and what the game is worth. */
  #stakes() {
    const { players: { w, b }, rated } = this.session, me = this.human, side = t(me === 'w' ? 'net.beginW' : 'net.beginB');
    if (!rated) return `${side} ${t('net.casualD')}`;
    const points = result => signed(exchange(w.elo, b.elo, result)[me]);
    return `${side} ${t('net.stakes', { win: points(me === 'w' ? '1-0' : '0-1'), draw: points('1/2-1/2'), loss: points(me === 'w' ? '0-1' : '1-0') })}`;
  }
  #roomChanged() {
    const { room } = this;
    if (!this.active) {
      // The game is over and being looked at; the opponent asks for another one.
      if (room.again.theirs && !this.asked) toast(t('net.againAsk', { name: room.rival.name }), 15000, { label: t('net.agree'), fn: () => room.rematch() });
      this.asked = room.again.theirs;
      return;
    }
    if (room.watchers && this.watched !== this.session.id) { this.watched = this.session.id; toast(t('watch.count', { n: room.watchers }), 5000); }
    this.#names();
    this.#status();
  }
  /** The line under the moves while a game against a person is on, and what it asks for: [question, [answer, action]…]. */
  #roomStatus() {
    const { room } = this, { name } = this.rival, out = room.claimIn;
    if (room.why === 'elsewhere') return ['', [t('net.elsewhere'), [t('net.here'), () => this.#takeOver()]]];
    if (room.waiting || !room.online) return [t('net.connecting')];
    if (room.offered) return ['', [t('net.drawAsk', { name }), [t('net.no'), () => room.refuseDraw()], [t('net.agree'), () => room.draw()]]];
    if (out === 0) return ['', [t('net.claimAsk', { name }), [t(this.session.moves.length < 2 ? 'net.callOff' : 'net.claim'), () => room.claim()]]];
    if (out != null) return [t(room.rivalOut ? 'net.outNow' : 'net.gone', { name, n: out })];
    if (room.offering) return [t('net.offering')];
    return [this.session.turn !== this.human ? t('thinking', { name }) : t(room.rivalAway ? 'net.yourTurnAway' : 'yourTurn')];
  }

  // --- drawing ------------------------------------------------------------
  refresh(animate = true) {
    if (!this.active) return;
    this.app.showEval(!this.fair);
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
    this.list.render(s.moves, ply, null, s.startTurn, s.online ? this.#stakes() : undefined);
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
    let text, ask;
    if (s.over) text = { '1/2-1/2': t('drawn'), '1-0': t('winW'), '0-1': t('winB') }[s.result] ?? t('net.off');
    else if (this.room) {
      [text, ask] = this.#roomStatus();
      clearTimeout(this.counting);
      if (this.room.claimIn) this.counting = setTimeout(() => this.active && this.#status(), 1000);
    }
    else if (this.human) text = s.turn === this.human ? t('yourTurn') : t('thinking', { name: this.rival.name });
    else text = t(s.turn === 'w' ? 'turnW' : 'turnB');
    if (!s.over && !ask && s.premoves.length) text = t('premoveOn', { n: s.premoves.length });
    const n = !s.over && this.room?.watchers;
    this.status.replaceChildren(text, n ? h('span', { class: 'eyes', title: t('watch.count', { n }) }, icon('eye'), n) : '');
    this.status.classList.toggle('mine', !s.over && s.turn === this.human);
    this.#ask(ask);
    this.after.hidden = !s.over;
    if (s.over) { showAgain(this.again, this.room); this.toReview.disabled = s.moves.length < 2; }
    for (const b of this.inGame) b.disabled = s.over;
  }
  /** A question with its answers, in place of the status line. Rebuilt only when it changes, so that a tap is never lost. */
  #ask(ask) {
    this.question.hidden = !ask;
    this.status.hidden = !!ask;
    const key = ask?.[0];
    if (this.asking === key) return;
    this.asking = key;
    if (!ask) return;
    const [text, ...answers] = ask;
    this.question.replaceChildren(h('span', { role: 'status' }, text), ...answers.map(([label, fn], i) => button(label, fn, i === answers.length - 1 ? 'primary' : '')));
    sound.play('premove');
  }
  #opening() {
    const o = openingOf(this.session.moves);
    this.opening.textContent = o ? `${o.eco} · ${o.name}` : '';
    this.opening.hidden = !o;
  }
  async #evaluate(ply) {
    const { evalBar } = this.ui, s = this.session, level = settings.get('level');
    if (!settings.get('evalBar') || this.fair) return;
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
    this.question = h('div', { class: 'ask', hidden: true });
    this.again = button(t('rematch'), () => (this.room ? this.#tell(this.room.rematch()) : this.start()));
    this.toReview = button(t('review'), () => a.review(this.session.toJSON()), 'primary');
    this.after = h('div', { class: 'grid2' }, this.toReview, this.again);
    this.subtitle = h('small');
    this.inGame = [
      toolButton('flag', t('resign'), t('resign'), () => this.resign()), toolButton('undo', t('undo'), t('short.undo'), () => this.undo()),
      toolButton('hint', t('hint'), t('hint'), () => this.hint()), toolButton('equal', t('draw'), t('draw'), () => this.draw())];
    const [resign, undo, hint, draw] = this.inGame;
    this.main = h('div', { class: 'tools' }, toolButton('menu', t('menu'), t('menu'), () => a.openMenu()), resign, undo, hint,
      toolButton('prev', t('prev'), t('short.prev'), () => this.step(-1)), toolButton('next', t('next'), t('short.next'), () => this.step(1)));
    this.more = h('div', { class: 'tools more' }, draw, toolButton('flip', t('flip'), t('short.flip'), () => this.flip()),
      toolButton('palette', t('designs'), t('short.design'), () => a.openDesigns()), toolButton('gear', t('settings'), t('settings'), () => a.openSettings()),
      canFullscreen() ? toolButton('full', t('full'), t('short.full'), toggleFullscreen) : null);
    this.panel = h('div', { class: 'pane play-pane' },
      h('header', { class: 'title' }, h('h1', {}, t('appName')), this.subtitle),
      this.list.root, this.opening, this.status, this.question, this.after,
      // The first row is always at hand. Phones hide the second one: the same things are in the menu.
      this.main, this.more);
  }
  /** Against a person there is nothing to take back and no hint; the draw offer takes their place. */
  #tools() {
    const [resign, undo, hint, draw] = this.inGame, online = this.session.online;
    undo.hidden = hint.hidden = online;
    if (online) resign.after(draw); else this.more.prepend(draw);
  }
}

/** The button for another game. Against a person it tells how far the two have agreed. */
export function showAgain(button, room) {
  const { mine, theirs } = room?.again ?? {}, off = !!room?.left;
  button.disabled = off || !!mine;
  button.textContent = t(off ? 'net.left' : mine ? (room.rivalGone ? 'net.againGone' : 'net.againWait') : theirs ? 'net.againYes' : 'rematch');
}

/** Shows which pieces left the board. Shared with review mode. */
export function drawTrays(ui, moves, map) {
  const lost = lostPieces(moves), diff = materialDiff(map), own = settings.get('tray') === 'lost';
  for (const bar of [ui.top, ui.bottom]) {
    const c = own ? bar.color : other(bar.color);
    bar.setTray(lost[c].map(p => c + p), bar.color === 'w' ? diff : -diff, t(own ? 'lostTitle' : 'takenTitle'));
  }
}
