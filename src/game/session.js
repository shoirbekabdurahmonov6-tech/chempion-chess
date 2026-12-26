// One game: rules, players, clock, premoves, result. No DOM here.
import { Chess, DEFAULT_POSITION } from '../../vendor/chess.js';
import { Emitter } from '../core/emitter.js';
import { Clock } from '../core/clock.js';
import { parsePlacement, other } from '../core/board-map.js';
import { applyPremoves } from '../core/premove.js';

/**
 * Events: move{move}, undo, turn{color}, premoves, end{result,reason}, tick
 * Player: {type:'human'|'bot', name, elo?, botId?}. A new kind of player (for
 * example an online opponent) only has to call session.move() on its turn.
 */
export class GameSession extends Emitter {
  constructor({ players, timeControl = null, startFen = DEFAULT_POSITION, id = Date.now() }) {
    super();
    this.id = id;
    this.date = new Date(id).toISOString();
    this.players = players;
    this.timeControl = timeControl;
    this.startFen = startFen;
    this.chess = new Chess(startFen);
    this.moves = [];
    this.premoves = [];
    this.result = null;           // '1-0' | '0-1' | '1/2-1/2'
    this.reason = null;
    if (timeControl) this.#setClock(new Clock(timeControl));
  }
  #setClock(clock) {
    this.clock = clock;
    clock.on('tick', () => this.emit('tick'));
    clock.on('flag', c => {
      // A lone king cannot win on time.
      const bare = [...parsePlacement(this.fen).values()].filter(p => p[0] === other(c)).length === 1;
      this.finish(bare ? '1/2-1/2' : c === 'w' ? '0-1' : '1-0', bare ? 'timeoutDraw' : 'timeout');
    });
  }

  get fen() { return this.chess.fen(); }
  get turn() { return this.chess.turn(); }
  get over() { return this.result !== null; }
  get startTurn() { return this.startFen.split(' ')[1]; }
  fenAt(ply) { return ply <= 0 ? this.startFen : this.moves[ply - 1].after; }
  uciMoves(ply = this.moves.length) { return this.moves.slice(0, ply).map(m => m.uci); }

  legalFrom(from) { return this.chess.moves({ square: from, verbose: true }).map(m => m.to); }
  needsPromotion(from, to) {
    return this.chess.moves({ square: from, verbose: true }).some(m => m.to === to && m.promotion);
  }

  /** Returns the move record, or null when the move is illegal. */
  move({ from, to, promotion }) {
    if (this.over) return null;
    const before = this.chess.fen();
    const capturedWas = this.#originalType(to);
    let m;
    try { m = this.chess.move({ from, to, promotion: promotion ?? 'q' }); } catch { return null; }
    const rec = {
      ply: this.moves.length + 1, color: m.color, piece: m.piece.toUpperCase(), from, to,
      san: m.san, uci: m.from + m.to + (m.promotion ?? ''), promotion: m.promotion,
      captured: m.captured?.toUpperCase(), capturedWas: m.captured ? capturedWas ?? m.captured.toUpperCase() : undefined,
      before, after: this.chess.fen(), check: this.chess.isCheck(),
    };
    this.moves.push(rec);
    if (this.clock) {
      // The clock starts after both sides have made their first move.
      if (this.moves.length >= 2) this.clock.press(m.color);
      rec.clock = this.clock.remaining(m.color);
    }
    this.emit('move', rec);
    this.#checkEnd();
    if (!this.over) this.emit('turn', this.turn);
    return rec;
  }
  // A promoted queen that is taken left the game as a pawn.
  #originalType(square) {
    let s = square;
    for (let i = this.moves.length - 1; i >= 0; i--) {
      const m = this.moves[i];
      if (m.to === s) { if (m.promotion) return 'P'; s = m.from; }
    }
    return undefined;
  }
  #checkEnd() {
    const c = this.chess;
    if (c.isCheckmate()) this.finish(c.turn() === 'w' ? '0-1' : '1-0', 'checkmate');
    else if (c.isStalemate()) this.finish('1/2-1/2', 'stalemate');
    else if (c.isInsufficientMaterial()) this.finish('1/2-1/2', 'material');
    else if (c.isThreefoldRepetition()) this.finish('1/2-1/2', 'repetition');
    else if (c.isDrawByFiftyMoves()) this.finish('1/2-1/2', 'fifty');
  }
  finish(result, reason) {
    if (this.over) return;
    this.result = result;
    this.reason = reason;
    this.clock?.stop();
    this.clearPremoves();
    this.emit('end', { result, reason });
  }
  resign(color) { this.finish(color === 'w' ? '0-1' : '1-0', 'resign'); }

  undo(plies = 1) {
    if (this.over) return false;
    let n = Math.min(plies, this.moves.length);
    if (!n) return false;
    while (n--) { this.chess.undo(); this.moves.pop(); }
    this.clearPremoves();
    if (this.clock?.running) this.clock.start(this.turn);
    this.emit('undo');
    this.emit('turn', this.turn);
    return true;
  }

  // --- premoves -----------------------------------------------------------
  get virtualBoard() { return applyPremoves(parsePlacement(this.fen), this.premoves); }
  addPremove(pm) { this.premoves.push(pm); this.emit('premoves'); }
  clearPremoves() { if (this.premoves.length) { this.premoves = []; this.emit('premoves'); } }
  /** Plays the first queued premove if it is legal now; otherwise drops the queue. */
  playPremove() {
    const pm = this.premoves.shift();
    if (!pm) return null;
    const rec = this.move(pm);
    if (!rec) this.premoves = [];
    this.emit('premoves');
    return rec;
  }

  // --- saving -------------------------------------------------------------
  toJSON() {
    return {
      id: this.id, date: this.date, players: this.players, timeControl: this.timeControl, startFen: this.startFen,
      uci: this.uciMoves(), result: this.result, reason: this.reason,
      clocks: this.moves.map(m => m.clock ?? null),
      left: this.clock ? { w: this.clock.remaining('w'), b: this.clock.remaining('b') } : null,
    };
  }
  static fromJSON(d) {
    const g = new GameSession({ players: d.players, startFen: d.startFen, id: d.id });
    g.date = d.date;
    g.timeControl = d.timeControl;
    d.uci.forEach((u, i) => {
      g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      if (g.moves[i] && d.clocks?.[i] != null) g.moves[i].clock = d.clocks[i];
    });
    if (d.result) { g.result = d.result; g.reason = d.reason; }
    if (d.timeControl) g.#setClock(new Clock(d.timeControl, d.left ?? undefined));
    return g;
  }
}
