// A player's end of a room on the server. The server decides everything (see server/referee.js);
// here its word is turned into a GameSession that the board can show. Own moves appear at once and
// are taken back if the server refuses them.
import { other } from '../core/board-map.js';
import { GameSession } from '../game/session.js';
import { Line } from './line.js';

const IDLE = 600000;             // after a game the room stays open this long for another one
const CLAIM = 60;                // seconds, as in referee.js
const step = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

/** Events: game{session} (a game begins or is found again), change, refused{why}, noDraw, delta (the rating points are known), closed */
export class Room extends Line {
  /** `session`: an unfinished game this device remembers; the server's version of it follows. `guest`: here by invitation. */
  constructor({ session = null, guest = false, ...line }) {
    super({ ...line, as: guest ? '&guest' : '' });
    Object.assign(this, { waiting: !!session, pending: null, isOut: false });
    if (session) this.#attach(session);
    this.connect();
  }
  beat() { if (this.session?.over && performance.now() - this.turnAt > IDLE) this.leave(); else super.beat(); }

  // --- what the screen asks ---------------------------------------------------
  get game() { return this.state?.game ?? null; }
  get live() { return !!this.session && !this.session.over; }
  get color() { return this.session.players.w.type === 'human' ? 'w' : 'b'; }
  get rival() { return this.session.players[other(this.color)]; }
  get #them() { return other(this.color); }
  /** How many people are watching the game. */
  get watchers() { return this.state?.watchers ?? 0; }
  /** One of the two has closed the room: no more games here. */
  get left() { return !!this.closed || !!this.state?.closed; }
  get offered() { return this.live && this.game?.draw === this.#them; }
  get offering() { return this.live && this.game?.draw === this.color; }
  get mayOffer() { return this.live && !!this.game?.mayOffer; }
  get again() { const a = this.game?.again; return { mine: !!a?.[this.color], theirs: !!a?.[this.#them] }; }
  get rivalOut() { return this.live && !!this.game?.out[this.#them][2]; }
  /** After the game: the opponent is not in the app any more, but may come back. */
  get rivalGone() { return !this.live && this.game?.away[this.#them] != null; }
  /** The opponent is in another app or has no connection. */
  get rivalAway() { return this.live && this.online && this.game?.away[this.#them] != null; }
  /** Seconds until the win can be claimed from an opponent who is away and to move; otherwise null. */
  get claimIn() {
    if (!this.rivalAway || this.session.turn === this.color) return null;
    return Math.max(0, Math.ceil(CLAIM - this.game.away[this.#them] - (performance.now() - this.heard) / 1000));
  }

  // --- what the player does -----------------------------------------------------
  draw() { return this.send({ t: 'draw' }); }
  refuseDraw() { return this.send({ t: 'refuse' }); }
  resign() { return this.send({ t: 'resign' }); }
  claim() { return this.send({ t: 'claim' }); }
  rematch() { return this.send({ t: 'again' }); }
  /** In another window or app, or back. */
  setOut(on) { this.isOut = on; if (this.live) this.send({ t: 'out', on }); }
  /** Goes for good. An unfinished game is lost, which the server will find too. */
  leave() {
    this.send({ t: 'leave' });
    this.close();
    const s = this.session;
    if (this.live) s.moves.length < 2 ? s.finish('*', 'aborted') : s.resign(this.color);
  }

  // --- the server's word ------------------------------------------------------------
  hear(m) {
    if (m.t === 'bad') { if (this.pending?.n === m.n) this.pending = null; return; }       // the state that follows takes the move back
    if (m.t !== 'state') return;
    const before = this.game, fresh = this.took(m);
    if (m.game) this.#follow(m.game);
    this.waiting = false;
    if (fresh && this.live) {
      if (this.pending) this.send(this.pending);
      this.send({ t: 'out', on: this.isOut });
    }
    if (this.live && before?.at === m.game.at && before.draw === this.color && !m.game.draw && before.uci === m.game.uci) this.emit('noDraw');
    this.emit('change');
  }
  #follow(g) {
    const uci = g.uci ? g.uci.split(' ') : [], { terms } = this.state;
    if (this.session?.id !== g.at) {
      const player = c => ({ type: c === g.you ? 'human' : 'online', ...g.seats[c] });
      this.pending = null;
      this.#attach(GameSession.fromJSON({ id: g.at, date: new Date(g.at).toISOString(), players: { w: player('w'), b: player('b') },
        timeControl: terms.time, rated: terms.rated, uci, clocks: g.clocks, left: g.left }));
      this.#details(g);
      this.emit('game', this.session);
      if (this.isOut && !g.end) this.send({ t: 'out', on: true, early: true });
    }
    const s = this.session, mine = s.uciMoves();
    let same = 0;
    while (same < mine.length && mine[same] === uci[same]) same++;
    if (uci.length > same) this.pending = null;
    // The last own move may still be on its way to the server.
    const ahead = this.pending?.n === same && uci.length === same && mine.length === same + 1;
    this.following = true;
    if (mine.length > same && !ahead) s.undo(mine.length - same);
    for (const u of uci.slice(same)) s.move(step(u));
    this.following = false;
    if (s.clock && g.left && !ahead) {
      for (const c of ['w', 'b']) s.clock.sync(c, g.left[c]);
      if (!g.end && uci.length >= 2 && s.clock.running !== s.turn) s.clock.start(s.turn);
      g.clocks.forEach((ms, i) => { if (s.moves[i]) s.moves[i].clock = ms; });
    }
    this.#details(g);
    if (g.end && !s.over) s.finish(...g.end);
    if (g.delta && this.booked !== g.at) { this.booked = g.at; this.emit('delta'); }
  }
  /** Rating points and time outside the app belong to the game's record. */
  #details(g) {
    const { players } = this.session;
    for (const c of ['w', 'b']) {
      if (g.delta) players[c].delta = g.delta[c];
      if (g.out[c][0]) players[c].out = { n: g.out[c][0], s: g.out[c][1] };
    }
  }
  #attach(session) {
    this.session = session;
    this.turnAt = performance.now();
    for (const e of ['turn', 'end']) session.on(e, () => { this.turnAt = performance.now(); });
    session.on('move', m => {
      if (this.following || m.color !== this.color) return;
      this.pending = { t: 'move', n: m.ply - 1, uci: m.uci, ms: Math.round(performance.now() - this.turnAt) };
      this.send(this.pending);
    });
    // Out of time, by this device's clock: ask the server, which allows a moment for the network.
    session.on('flag', () => setTimeout(() => this.send({ t: 'look' }), 600));
  }
}
