// A running review of a game that is still being entered. No DOM here.
// Every position first gets the same standard search as Game Review, so marks
// given live match the final report. After that the shown position is searched deeper.
import { Emitter } from '../core/emitter.js';
import { evaluate, known, search } from '../engine/evaluate.js';
import { buildReport, judgeMove } from './analyze.js';

const DEEP = { nodes: 12e6, movetime: 25000, multipv: 3 };

/** Events: lines{ply,lines,depth}, move{after,entry} for the shown move, report for the whole game, fail */
export class LiveReview extends Emitter {
  constructor(engine) { super(); this.engine = engine; }

  /** Tell it what is on the screen. Call after every change. */
  follow(game, ply, level) {
    const key = `${game.startFen} ${game.uciMoves(ply).join(' ')}`;
    if (key !== this.key) { this.key = key; this.deep = null; if (this.deepening) this.engine.stop(); }
    Object.assign(this, { game, ply, level, running: true });
    this.#work();
  }
  stop() { this.running = false; this.key = null; this.engine.stop(); }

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
        if (i !== undefined) {
          const e = await evaluate(this.engine, game, i, { level, onInfo: r => i === ply && mine() && this.emit('lines', { ply, ...r }) });
          misses = e.aborted && mine() ? misses + 1 : 0;
          if (misses > 2) throw new Error('engine gives no answer');
          if (i === ply || i === ply - 1) await this.#single(game, ply, level);
          continue;
        }
        const e = known(game, ply, level);
        if (mine() && !this.deep) this.emit('lines', { ply, ...e });
        await this.#report();
        if (!mine()) continue;
        if (this.deep === 'done' || e.final && !e.lines.length) break;
        this.deep = this.deepening = true;
        const res = await search(this.engine, game, ply, { ...DEEP, onInfo: r => mine() && r.depth > e.depth && this.emit('lines', { ply, ...r }) });
        this.deepening = false;
        if (mine() && !res.aborted) this.deep = 'done';
      }
    } catch (error) { this.emit('fail', error); } finally { this.busy = this.deepening = false; }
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
