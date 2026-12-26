// A running review of a game that is still going on. No DOM here. Two engines work side by side:
// one gives every position the same standard search as Game Review, so marks given live match the
// final report; the other looks into the shown position, deeper and deeper for as long as it is shown.
// They take turns: the shown move is marked first, with the device to itself. On a phone the many threads of the
// second engine would otherwise push the first one onto a slow core, and a mark would take several times as long.
import { Emitter } from '../core/emitter.js';
import { winPercent } from '../core/eval-math.js';
import { evaluate, known, recall, remember, explore, scoreOf, BUDGET } from '../engine/evaluate.js';
import { buildReport, judgeMove } from './analyze.js';

const LOOK = { movetime: 300000, multipv: 3 };
// The standard search is now and then wrong, and a mark that the deep lines beside it contradict helps nobody. So a
// score is corrected when a far longer look puts the winning chances this many points elsewhere. To be fair to the
// player, the positions before and after are then looked at just as long: they may have been misjudged in the same way.
const APART = 4;
// A deep search has said enough for a first mark after this many nodes. Of 350 moves in games between people, 92% kept
// that mark to the end of the search, and one moved by more than one step.
const ENOUGH = BUDGET.normal;
const long = level => level + '+';
const first = new WeakMap();         // corrected score -> what the standard search had said
const wins = e => winPercent(scoreOf(e));
const lineOf = (game, ply) => `${game.startFen} ${game.uciMoves(ply).join(' ')}`;

/** Events: lines{ply,lines,depth}, move{after,entry} for the shown move (entry.draft: the search still goes on), report for the whole game, fail */
export class LiveReview extends Emitter {
  /** `marker` gives the marks, `thinker` looks at the shown position. */
  constructor(marker, thinker) { super(); Object.assign(this, { marker, thinker, corrections: 0 }); }

  /** Tell it what is on the screen. Call after every change. */
  follow(game, ply, level) {
    const key = lineOf(game, ply), fresh = key !== this.key;
    Object.assign(this, { game, ply, level, key, running: true });
    if (fresh) {
      Object.assign(this, { looked: false, seen: false, depth: 0 });      // seen: whether the thinker has said anything about this position
      this.thinker.stop();
      const e = known(game, ply, level);
      if (e) this.#show(e);
      // Older moves can wait: the shown one is judged first.
      if (this.judging && ![key, ply && lineOf(game, ply - 1)].includes(this.judging)) this.marker.stop();
    }
    this.#work();
  }
  /** Nobody is looking at the moment. */
  rest() { this.key = null; this.thinker.stop(); }
  stop() { this.running = false; this.key = null; this.marker.stop(); this.thinker.quit(); }

  // --- the shown position ---------------------------------------------------
  #show(r) { this.depth = r.depth; this.emit('lines', { ply: this.ply, ...r }); }
  /** Called once the shown move has its mark. */
  async #look() {
    const { game, ply, level, key } = this, mine = () => this.running && this.key === key;
    if (!key || this.looked) return;
    this.looked = true;
    if (known(game, ply, level)?.lines.length === 0) return;             // the game is over
    try {
      await explore(this.thinker, game, ply, { ...LOOK, onInfo: r => {
        if (!mine()) return;
        if (r.depth >= this.depth) { this.seen = true; this.#show(r); }   // it starts from the beginning: wait until it has caught up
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
        if (near?.level !== level) {                 // nothing left but corrections, and those can wait
          this.#look();
          if (await this.#single()) continue;
        }
        const task = near ?? this.#task(Array.from({ length: n + 1 }, (_, i) => n - i));
        if (!task) { if (await this.#report()) break; else continue; }
        if (task.to) {
          for (let i = task.from; i <= task.to; i++) {
            const e = { ...recall(game, i, long(level)), corrected: true };
            first.set(e, recall(game, i, level));
            remember(game, i, level, e);
          }
          this.corrections++;
          continue;
        }
        const { i } = task;
        let early = i >= ply - 1 && i <= ply && task.level === level && BUDGET[level] > ENOUGH, over = false;
        const show = r => {
          if (!mine()) return;
          if (i === ply && !this.seen && r.depth >= this.depth) this.#show(r);
          if (early && !over && r.nodes >= ENOUGH) { early = false; this.#draft(i, r, () => mine() && !over); }
        };
        this.judging = lineOf(game, i) + task.level.slice(level.length);
        const e = await evaluate(this.marker, game, i, { level: task.level, onInfo: show });
        over = true;
        this.judging = null;
        misses = e.aborted && mine() ? misses + 1 : 0;
        if (misses > 2) throw new Error('engine gives no answer');
        if (!e.aborted) show(e);
      }
    } catch (error) { this.emit('fail', error); this.#look(); } finally { this.busy = false; this.judging = null; }
  }
  /** A first mark from a search that is still going on. The finished search confirms it, or now and then changes it. */
  async #draft(i, r, current) {
    const { game, ply, level } = this, m = game.moves[ply - 1], [a, b] = [ply - 1, ply].map(j => {
      const e = j === i ? r : m && known(game, j, level);
      return first.get(e) ?? e;
    });
    if (!a || !b) return;
    const entry = await judgeMove(game, ply - 1, a, b);
    if (current()) this.emit('move', { after: m.after, entry: { ...entry, draft: true } });
  }
  /** While older moves still wait for their turn, judges the shown one alone. Returns true when that is news. */
  async #single() {
    const { game, ply, level, key, corrections } = this, state = `${level} ${corrections} ${key}`, m = game.moves[ply - 1];
    if (!m || state === this.judged) return false;
    this.judged = state;
    let [a, b] = [ply - 1, ply].map(i => known(game, i, level));
    // Scores from a long and a standard look do not compare. Until the other one is checked too, the two standard ones give the mark.
    if (!a.corrected !== !b.corrected) [a, b] = [a, b].map(e => first.get(e) ?? e);
    this.emit('move', { after: m.after, entry: await judgeMove(game, ply - 1, a, b) });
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
