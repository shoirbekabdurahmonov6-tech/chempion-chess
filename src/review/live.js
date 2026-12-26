// A running review of a game that is still going on. No DOM here. Two engines work side by side:
// one gives every position the same standard search as Game Review, so marks given live match the
// final report; the other looks into the shown position, deeper and deeper for as long as it is shown.
import { Emitter } from '../core/emitter.js';
import { winPercent } from '../core/eval-math.js';
import { evaluate, known, recall, remember, explore, scoreOf, BUDGET } from '../engine/evaluate.js';
import { buildReport, judgeMove } from './analyze.js';

const LOOK = { movetime: 300000, multipv: 3 };
// The standard search is now and then wrong, and a mark that the deep lines beside it contradict helps nobody. So a
// score is corrected when a far longer look puts the winning chances this many points elsewhere. To be fair to the
// player, the positions before and after are then looked at just as long: they may have been misjudged in the same way.
const APART = 4;
const long = level => level + '+';
const wins = e => winPercent(scoreOf(e));
const lineOf = (game, ply) => `${game.startFen} ${game.uciMoves(ply).join(' ')}`;

/** Events: lines{ply,lines,depth}, move{after,entry} for the shown move, report for the whole game, fail */
export class LiveReview extends Emitter {
  /** `marker` gives the marks, `thinker` looks at the shown position. */
  constructor(marker, thinker) { super(); Object.assign(this, { marker, thinker, corrections: 0 }); }

  /** Tell it what is on the screen. Call after every change. */
  follow(game, ply, level) {
    const key = lineOf(game, ply), fresh = key !== this.key;
    Object.assign(this, { game, ply, level, key, running: true });
    if (fresh) {
      this.#look();
      // Older moves can wait: the shown one is judged first.
      if (this.judging && ![key, ply && lineOf(game, ply - 1)].includes(this.judging)) this.marker.stop();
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
      await explore(this.thinker, game, ply, { ...LOOK, onInfo: r => {
        if (!mine()) return;
        this.seen = true;
        this.emit('lines', { ply, ...r });
        if (r.nodes < BUDGET[long(level)]) return;
        remember(game, ply, long(level), { lines: r.lines, depth: r.depth });
        if (this.judging === key + long('')) this.marker.stop();       // it was about to find out the same
        if (this.#task([ply])) this.#work();
      } });
    } catch (e) { if (mine()) console.warn(e); }       // then the marker's search is what there is to show
  }

  // --- marks ----------------------------------------------------------------
  /** What is still to be done about these positions: a search {i, level}, or a correction of the scores {from…to}. */
  #task(plies) {
    const { game, level } = this, blank = plies.find(i => !known(game, i, level)), inside = i => i > 0 && i <= game.moves.length;
    if (blank !== undefined) return { i: blank, level };
    const wrong = i => { const [a, b] = [level, long(level)].map(x => inside(i) && recall(game, i, x)); return !!a && !!b && Math.abs(wins(a) - wins(b)) > APART; };
    for (const i of plies) {
      if (!wrong(i) && !recall(game, i, level)?.corrected) continue;
      let from = i, to = i;
      while (wrong(from - 1)) from--;
      while (wrong(to + 1)) to++;
      const beside = [from - 1, to + 1].find(j => inside(j) && !known(game, j, long(level)));
      if (beside !== undefined) return { i: beside, level: long(level) };
      if (wrong(i)) return { from, to };
    }
  }
  /** The shown move first, then the rest from the end backwards. */
  async #work() {
    if (this.busy) return;
    this.busy = true;
    let misses = 0;
    try {
      while (this.running) {
        const { game, ply, level, key } = this, n = game.moves.length, mine = () => this.running && this.key === key;
        const near = this.#task([ply, ply - 1].filter(i => i >= 0));
        if (!near && await this.#single()) continue;
        const task = near ?? this.#task(Array.from({ length: n + 1 }, (_, i) => n - i));
        if (!task) { if (await this.#report()) break; else continue; }
        if (task.to) {
          for (let i = task.from; i <= task.to; i++) remember(game, i, level, { ...recall(game, i, long(level)), corrected: true });
          this.corrections++;
          continue;
        }
        const { i } = task;
        const show = r => i === ply && mine() && !this.seen && this.emit('lines', { ply, ...r });
        this.judging = lineOf(game, i) + task.level.slice(level.length);
        const e = await evaluate(this.marker, game, i, { level: task.level, onInfo: show });
        this.judging = null;
        misses = e.aborted && mine() ? misses + 1 : 0;
        if (misses > 2) throw new Error('engine gives no answer');
        if (!e.aborted) show(e);
      }
    } catch (error) { this.emit('fail', error); } finally { this.busy = false; this.judging = null; }
  }
  /** While older moves still wait for their turn, judges the shown one alone. Returns true when that is news. */
  async #single() {
    const { game, ply, level, key, corrections } = this, state = `${level} ${corrections} ${key}`, m = game.moves[ply - 1];
    if (!m || state === this.judged) return false;
    this.judged = state;
    this.emit('move', { after: m.after, entry: await judgeMove(game, ply - 1, known(game, ply - 1, level), known(game, ply, level)) });
    return true;
  }
  /** Returns true when there is nothing new since the last report. */
  async #report() {
    const { game, level, corrections } = this, path = () => `${level} ${corrections} ${game.uciMoves().join(' ')}`, now = path();
    if (now === this.reported) return true;
    const evals = Array.from({ length: game.moves.length + 1 }, (_, i) => known(game, i, level)), report = await buildReport(game, evals);
    if (this.game === game && path() === now) { this.reported = now; this.emit('report', report); }
    return false;
  }
}
