// Runs the engine over a finished game and builds the full review report.
import { Chess } from '../../vendor/chess.js';
import { evaluate, scoreOf } from '../engine/evaluate.js';
import { classify, CLASSES } from './classify.js';
import { winPercent, winFor, gameAccuracy } from '../core/eval-math.js';
import { loadOpenings, isBook, openingOf } from '../core/openings.js';

/** Evaluates every position of the game with several engines in parallel. */
export async function evaluateGame(game, engines, { level = 'normal', onProgress, signal } = {}) {
  const n = game.moves.length, evals = new Array(n + 1);
  let next = 0, done = 0;
  const work = async engine => {
    while (next <= n && !signal?.aborted) {
      const i = next++;
      evals[i] = await evaluate(engine, game, i, { level, queue: true });
      onProgress?.(++done / (n + 1));
    }
  };
  await Promise.all(engines.map(work));
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  return evals;
}

/**
 * The search after a move sees one step further than the search before it.
 * Where the two clearly disagree about the played move, trust the later one.
 * Works from the end of the game backwards, so a late discovery travels up.
 */
export function reconcile(evals, moves) {
  const out = evals.slice();
  for (let i = moves.length - 1; i >= 0; i--) {
    const { uci, color } = moves[i], score = scoreOf(out[i + 1]), lines = out[i].lines;
    const known = lines.find(l => l.pv[0] === uci);
    const old = known ? winFor(known.score, color) : -1, now = winFor(score, color);
    if (known ? Math.abs(old - now) <= 8 : now <= winFor(lines[0]?.score, color) + 8) continue;
    const played = { score, pv: [uci, ...(out[i + 1].lines[0]?.pv ?? [])], depth: out[i].depth };
    out[i] = { ...out[i], lines: [played, ...lines.filter(l => l !== known)].sort((a, b) => winFor(b.score, color) - winFor(a.score, color)) };
  }
  return out;
}

/** Where the middlegame and the endgame begin (ply numbers). */
export function phases(moves) {
  let middle = moves.length, end = moves.length;
  for (const m of moves) {
    const p = m.after.split(' ')[0], big = p.replace(/[^qrbnQRBN]/g, '').length;
    const back = (p.split('/')[0].match(/[qrbn]/g) ?? []).length + (p.split('/')[7].match(/[QRBN]/g) ?? []).length;
    if (middle === moves.length && (big <= 10 || back <= 6 || m.ply > 30)) middle = m.ply;
    if (big <= 6) { end = m.ply; break; }
  }
  return { middle: Math.min(middle, end), end };
}

/** Rough strength of play in this one game, from accuracy. An estimate, not a real rating. */
export function performance(accuracy, moveCount) {
  if (accuracy == null || moveCount < 5) return null;
  // Median accuracy of our own bots at each level, from 36 games they played against themselves.
  const pts = [[35, 200], [49, 400], [59, 700], [67, 1000], [72, 1300], [76, 1600], [81, 1900], [87, 2200], [92, 2500], [97, 3000], [100, 3200]];
  let i = pts.findIndex(([a]) => accuracy <= a);
  if (i === 0) return 200;
  const [a0, r0] = pts[i - 1], [a1, r1] = pts[i];
  return Math.round((r0 + (r1 - r0) * (accuracy - a0) / (a1 - a0)) / 50) * 50;
}

/** The verdict on one move, from the evaluations before (`a`) and after (`b`) it. */
function judge(game, i, a, b, inBook, prevLoss) {
  const move = game.moves[i], line = a.lines[0]?.pv ?? [];
  const r = classify({
    move, prev: game.moves[i - 1], before: a.lines, after: b.lines, finalScore: b.final,
    legal: new Chess(move.before).moves().length, inBook, prevLoss,
  });
  return { ...r, ply: move.ply, color: move.color, best: line[0] ?? null, line, reply: b.lines[0]?.pv ?? [], score: scoreOf(b), before: scoreOf(a) };
}
/** One move judged by itself, before the rest of the game has been worked out. */
export async function judgeMove(game, i, a, b) {
  await loadOpenings();
  const [x, y] = reconcile([a, b], [game.moves[i]]);
  return judge(game, i, x, y, game.moves.slice(0, i + 1).every(m => isBook(m.after)), 0);
}

export async function buildReport(game, raw) {
  await loadOpenings();
  const evals = reconcile(raw, game.moves);
  const wins = evals.map(e => winPercent(scoreOf(e)));
  let book = true, prevLoss = 0;
  const moves = game.moves.map((move, i) => {
    book = book && isBook(move.after);
    const r = judge(game, i, evals[i], evals[i + 1], book, prevLoss);
    prevLoss = r.loss;
    return r;
  });
  const counts = { w: {}, b: {} };
  for (const k of Object.keys(CLASSES)) counts.w[k] = counts.b[k] = 0;
  for (const m of moves) counts[m.color][m.kind]++;

  const losses = moves.map(m => (['book', 'forced'].includes(m.kind) ? 0 : m.loss));
  const first = game.startTurn, accuracy = gameAccuracy(wins, losses, first);
  const { middle, end } = phases(game.moves);
  const part = (a, b) => (b > a ? gameAccuracy(wins.slice(a, b + 1), losses.slice(a, b), (a % 2 === 0) === (first === 'w') ? 'w' : 'b') : { w: null, b: null });
  const phase = { opening: part(0, middle), middle: part(middle, end), end: part(end, moves.length) };
  const per = c => moves.filter(m => m.color === c).length;
  return { moves, path: game.moves.map(m => m.after), evals, wins, counts, accuracy, phase,
    rating: { w: performance(accuracy.w, per('w')), b: performance(accuracy.b, per('b')) },
    opening: openingOf(game.moves) };
}

/** Plies worth stopping at in the guided walk-through. */
export function keyMoments(report) {
  return report.moves.filter((m, i) =>
    ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.kind) ||
    (m.kind === 'book' && report.moves[i + 1]?.kind !== 'book')).map(m => m.ply);
}
