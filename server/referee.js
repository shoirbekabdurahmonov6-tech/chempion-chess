// One room: two people and the game between them. This is where a game against a person is decided:
// whose move it is, whether it is legal, how much time is left, how it ended. Rules only, no network
// and no timers: the caller says what time it is, so everything can be tested.
import { Chess } from '../vendor/chess.js';

export const CLAIM = 60000;      // an opponent who is to move and has been away this long loses, if the other one says so
const LAG = 500;                 // network delay per move that is not charged to the player
const OFFER_GAP = 10;            // half-moves between two draw offers of one player
const HOUR = 3600000;

const other = c => (c === 'w' ? 'b' : 'w');
const wins = c => (c === 'w' ? '1-0' : '0-1');
const step = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const between = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const both = f => ({ w: f('w'), b: f('b') });

/** Makes sense of what the host asks for. A rated game has a clock and drawn colours, so that it is fair. */
export function readTerms({ time, color, rated } = {}) {
  const clock = time && between(time.base, 30000, 3 * HOUR) && between(time.inc, 0, 60000) ? { base: Math.round(time.base), inc: Math.round(time.inc) } : null;
  if (rated && !clock) return null;
  return { time: clock, rated: !!rated, color: rated || !['w', 'b'].includes(color) ? 'random' : color };
}

export class Referee {
  /** @param d  everything there is to know about the room, as plain data that can be stored */
  constructor(d) {
    this.d = d;
    this.changed = false;        // true when `d` differs from what was stored and shown last
    this.#setUp();
  }
  static open(code, host, terms, now) {
    return new Referee({ code, terms, at: now, people: [host, null], gone: {}, closed: false, game: null });
  }
  #setUp() {
    this.chess = new Chess();
    for (const u of this.d.game?.uci ?? []) this.chess.move(step(u));
  }

  get game() { return this.d.game; }
  get live() { return !!this.game && !this.game.end; }
  get full() { return this.d.people.every(Boolean); }
  /** When the room can be forgotten. */
  get expires() { return this.d.at + (this.game ? 24 * HOUR : this.d.closed ? 0 : HOUR); }
  color(id) { const s = this.game?.seats; return s?.w.id === id ? 'w' : s?.b.id === id ? 'b' : null; }
  #touch(now) { this.d.at = now; this.changed = true; }

  // --- people ---------------------------------------------------------------
  /** Someone comes in, or comes back. Returns the reason when they cannot. `guest`: they follow an invitation. */
  join(player, now, guest = false) {
    const { people, gone } = this.d, i = people.findIndex(p => p?.id === player.id);
    if (i === 0 && guest && !this.game) return 'own';      // nobody plays against themselves
    if (i < 0 && this.full) return 'taken';
    if (i < 0 && this.d.closed) return 'none';
    if (!this.live) people[i < 0 ? 1 : i] = player;        // between games: the latest name and rating
    delete gone[player.id];
    this.#touch(now);
    return null;
  }
  /** Their connection has ended. */
  lost(id, now) { if (this.d.people.some(p => p?.id === id)) { this.d.gone[id] = now; this.changed = true; } }
  /** Leaves for good. An unfinished game is lost. A guest who got tired of waiting only frees the seat. */
  leave(id, now) {
    this.resign(this.color(id), now);
    if (!this.game && this.d.people[0].id !== id) this.d.people[1] = null; else this.d.closed = true;
    this.#touch(now);
  }

  // --- the game -------------------------------------------------------------
  begin(now) {
    const { people: [host, guest], terms: { time, color } } = this.d, last = this.game;
    const white = last ? last.seats.b.id === host.id : color === 'random' ? Math.random() < .5 : color === 'w';
    // Two players with the same name could not be told apart on the board.
    const one = { ...host }, two = { ...guest, name: guest.name + (guest.name.toLowerCase() === host.name.toLowerCase() ? ' (2)' : '') };
    this.d.game = {
      at: now, seats: white ? { w: one, b: two } : { w: two, b: one },
      uci: [], clocks: [], left: time && { w: time.base, b: time.base }, since: now,
      draw: null, offered: { w: -OFFER_GAP, b: -OFFER_GAP }, again: { w: false, b: false },
      out: { w: { n: 0, ms: 0, since: 0 }, b: { n: 0, ms: 0, since: 0 } }, end: null, delta: null, settled: false,
    };
    this.#setUp();
    this.#touch(now);
  }
  /** The clock runs once both have made their first move. */
  get #timed() { return this.live && !!this.game.left && this.game.uci.length >= 2; }
  remaining(c, now) {
    const g = this.game;
    return g.left && Math.max(0, g.left[c] - (this.#timed && this.chess.turn() === c ? now - g.since : 0));
  }
  /** The moment at which the player to move is out of time. */
  get deadline() { return this.#timed ? this.game.since + this.game.left[this.chess.turn()] + LAG : null; }
  tick(now) { if (this.#timed && now >= this.deadline) this.#flag(this.chess.turn(), now); }
  #flag(c, now) {
    // A lone king cannot win on time.
    const bare = !/[pnbrq]/.test(this.chess.fen().split(' ')[0].replace(c === 'w' ? /[A-Z]/g : /[a-z]/g, '').toLowerCase());
    this.game.left[c] = 0;
    bare ? this.#finish('1/2-1/2', 'timeoutDraw', now) : this.#finish(wins(other(c)), 'timeout', now);
  }

  /** `n`: how many moves the player has seen; `ms`: how long they thought, by their own device. Returns false when refused. */
  move(c, n, uci, ms, now) {
    const g = this.game;
    if (!this.live || c !== this.chess.turn() || n !== g.uci.length || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return false;
    const took = now - g.since, thought = Math.min(took, Math.max(took - LAG, Number.isFinite(ms) ? ms : took));
    if (this.#timed && thought >= g.left[c]) { this.#flag(c, now); return false; }
    let m;
    try { m = this.chess.move(step(uci)); } catch { return false; }
    if (this.#timed) g.left[c] += this.d.terms.time.inc - thought;
    g.uci.push(m.lan);
    if (g.left) g.clocks.push(Math.round(g.left[c]));
    g.since = now;
    if (g.draw && g.draw !== c) g.draw = null;             // moving on is an answer to the other side's offer
    this.#touch(now);
    this.#judge(now);
    return true;
  }
  #judge(now) {
    const { chess } = this;
    if (chess.isCheckmate()) this.#finish(wins(other(chess.turn())), 'checkmate', now);
    else if (chess.isStalemate()) this.#finish('1/2-1/2', 'stalemate', now);
    else if (chess.isInsufficientMaterial()) this.#finish('1/2-1/2', 'material', now);
    else if (chess.isThreefoldRepetition()) this.#finish('1/2-1/2', 'repetition', now);
    else if (chess.isDrawByFiftyMoves()) this.#finish('1/2-1/2', 'fifty', now);
  }
  #finish(result, reason, now) {
    const g = this.game;
    if (g.left) for (const c of ['w', 'b']) g.left[c] = Math.round(this.remaining(c, now));
    for (const c of ['w', 'b']) this.#back(c, now);
    g.end = [result, reason];
    g.draw = null;
    g.settled = !this.d.terms.rated || result === '*';     // nothing to book
    this.#touch(now);
  }

  /** Offers a draw, or accepts the one on the table. */
  offer(c, now) {
    const g = this.game, n = g?.uci.length;
    if (!this.live || !c || g.draw === c) return;
    if (g.draw) { this.#finish('1/2-1/2', 'agreed', now); return; }
    if (!this.#mayOffer(c)) return;
    g.draw = c;
    g.offered[c] = n;
    this.#touch(now);
  }
  #mayOffer(c) { const n = this.game.uci.length; return this.live && n >= 2 && n >= this.game.offered[c] + OFFER_GAP; }
  refuse(c, now) { if (this.live && c && this.game.draw === other(c)) { this.game.draw = null; this.#touch(now); } }
  /** Gives up. Before both have moved the game is simply called off. */
  resign(c, now) {
    if (!this.live || !c) return;
    this.game.uci.length < 2 ? this.#finish('*', 'aborted', now) : this.#finish(wins(other(c)), 'resign', now);
  }
  /** `away`: since when the opponent has been gone (see Room), or null. */
  claim(c, away, now) {
    if (!this.live || !c || this.chess.turn() === c || away == null || now - away < CLAIM) return;
    this.game.uci.length < 2 ? this.#finish('*', 'aborted', now) : this.#finish(wins(c), 'left', now);
  }
  again(c, now) {
    const g = this.game;
    if (!g?.end || !c || this.d.closed || g.again[c]) return;
    g.again[c] = true;
    this.#touch(now);
    if (g.again.w && g.again.b) this.begin(now);
  }

  // --- fair play --------------------------------------------------------------
  /** A player has left the app for another window, or is back. Counted, shown to the opponent, kept with the game.
   *  `early`: they were in the other window already when the game began (sending the invitation), which does not count. */
  out(c, on, now, early = false) {
    if (!this.live || !c || !!this.game.out[c].since === on) return;
    if (on) { this.game.out[c].n += early ? 0 : 1; this.game.out[c].since = now; } else this.#back(c, now);
    this.#touch(now);
  }
  #back(c, now) {
    const o = this.game.out[c];
    if (o.since && o.n) o.ms += now - o.since;
    o.since = 0;
  }
  outSince(c) { return this.game?.out[c].since || null; }

  /** What one player is told. `away(c)`: since when that side has been gone, or null. */
  view(id, now, away) {
    const { code, terms, closed, people } = this.d, g = this.game, me = people.findIndex(p => p?.id === id);
    const v = { t: 'state', code, terms, closed, role: me ? 'guest' : 'host', game: null };
    if (!g) return v;
    const you = this.color(id);
    v.game = {
      ...this.#shown(now), you, draw: g.draw, mayOffer: !!you && this.#mayOffer(you), again: g.again,
      away: both(c => { const t = away(c); return t == null ? null : Math.round((now - t) / 1000); }),
    };
    return v;
  }
  /** What a spectator is told: every move at once, but nothing that is only between the players. */
  watch(now) {
    const { code, terms, closed } = this.d;
    return { t: 'watch', code, terms, closed, game: this.game && this.#shown(now) };
  }
  /** The part of the game that players and spectators see alike. */
  #shown(now) {
    const g = this.game;
    return {
      at: g.at, seats: both(c => ({ name: g.seats[c].name, elo: g.seats[c].elo })), uci: g.uci.join(' '), clocks: g.clocks,
      left: g.left && both(c => Math.round(this.remaining(c, now))), end: g.end, delta: g.delta,
      out: both(c => [g.out[c].n, Math.ceil((g.out[c].ms + (g.out[c].since ? now - g.out[c].since : 0)) / 1000), !!g.out[c].since]),
    };
  }
}
