// A running review of a game that is still going on. No DOM here. Two engines work side by side:
// one gives every position the same standard search as Game Review, so marks given live match the
// final report; the other looks into the shown position, deeper and deeper for as long as it is shown.
import { Emitter } from '../core/emitter.js';
import { evaluate, known, explore } from '../engine/evaluate.js';
import { buildReport, judgeMove } from './analyze.js';

const LOOK = { movetime: 300000, multipv: 3 };

/** Events: lines{ply,lines,depth}, move{after,entry} for the shown move, report for the whole game, fail */
export class LiveReview extends Emitter {
  /** `marker` gives the marks, `thinker` looks at the shown position. */
  constructor(marker, thinker) { super(); Object.assign(this, { marker, thinker }); }

  /** Tell it what is on the screen. Call after every change. */
  follow(game, ply, level) {
    const moves = game.uciMoves(ply), key = `${game.startFen} ${moves.join(' ')}`, fresh = key !== this.key;
    Object.assign(this, { game, ply, level, key, running: true });
    if (fresh) {
      this.#look();
      // Older moves can wait: the shown one is judged first.
      if (this.judging && ![key, `${game.startFen} ${moves.slice(0, -1).join(' ')}`].includes(this.judging)) this.marker.stop();
    }
    this.#work();
  }
  /** Nobody is looking at the moment. */
  rest() { this.key = null; this.thinker.stop(); }
  stop() { this.running = false; this.key = null; this.marker.stop(); this.thinker.quit(); }

  // --- the shown position ---------------------------------------------------
  async #look() {
    const { game, ply, level, key } = this, over = known(game, ply, level), mine = () => this.running && this.key === key;
    this.seen = false;           // whether the thinker has said anything about this position
    this.thinker.stop();
    if (over && !over.lines.length) { this.emit('lines', { ply, ...over }); return; }
    try {
      await explore(this.thinker, game, ply, { ...LOOK, onInfo: r => { if (mine()) { this.seen = true; this.emit('lines', { ply, ...r }); } } });
    } catch (e) { if (mine()) console.warn(e); }       // then the marker's search is what there is to show
  }

  // --- marks ----------------------------------------------------------------
  /** The shown position, then the one before it, then the rest from the end backwards. */
  #missing() {
    const { game, ply, level } = this, n = game.moves.length;
    return [ply, ply - 1, ...Array.from({ length: n + 1 }, (_, i) => n - i)].find(i => i >= 0 && i <= n && !known(game, i, level));
  }
  async #work() {
    if (this.busy) return;
    this.busy = true;
    let misses = 0;
    try {
      while (this.running) {
        const { game, ply, level, key } = this, i = this.#missing(), mine = () => this.running && this.key === key;
        const show = r => i === ply && mine() && !this.seen && this.emit('lines', { ply, ...r });
        if (i === undefined) {
          await this.#report();
          if (this.game === game && this.key === key && this.level === level) break;
          continue;
        }
        this.judging = `${game.startFen} ${game.uciMoves(i).join(' ')}`;
        const e = await evaluate(this.marker, game, i, { level, onInfo: show });
        this.judging = null;
        misses = e.aborted && mine() ? misses + 1 : 0;
        if (misses > 2) throw new Error('engine gives no answer');
        if (!e.aborted) show(e);
        if (i === ply || i === ply - 1) await this.#single(game, ply, level);
      }
    } catch (error) { this.emit('fail', error); } finally { this.busy = false; this.judging = null; }
  }
  /** While older moves still wait for their turn, judge the shown one alone. */
  async #single(game, ply, level) {
    const m = game.moves[ply - 1], a = ply && known(game, ply - 1, level), b = known(game, ply, level);
    if (m && a && b) this.emit('move', { after: m.after, entry: await judgeMove(game, ply - 1, a, b) });
  }
  async #report() {
    const { game, level } = this, path = game.uciMoves().join(' ');
    if (path === this.reported?.path && level === this.reported.level) return;
    const evals = Array.from({ length: game.moves.length + 1 }, (_, i) => known(game, i, level));
    const report = await buildReport(game, evals);
    if (this.game !== game || game.uciMoves().join(' ') !== path) return;
    this.reported = { path, level };
    this.emit('report', report);
  }
}
