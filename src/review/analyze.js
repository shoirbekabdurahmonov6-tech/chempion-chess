// Runs the engine over a finished game and builds the full review report.
import { Chess } from '../../vendor/chess.js';
import { evaluate, scoreOf, BUDGET } from '../engine/evaluate.js';
import { openHuman } from '../engine/human.js';
import { classify, CLASSES } from './classify.js';
import { gameRating } from './rating.js';
import { weigh, LOOK, WEAK, STRONG } from './skill.js';
import { winPercent, winFor, gameAccuracy, decided } from '../core/eval-math.js';
import { loadOpenings, isBook, openingOf } from '../core/openings.js';

/**
 * Evaluates every position of the game with several engines in parallel, then asks of every move that was a choice
 * how well it fits players of each rating (`skill`, kept with the position before the move).
 */
export async function evaluateGame(game, engines, { level = 'normal', onProgress, signal } = {}) {
  await loadOpenings();
  const { moves } = game, evals = new Array(moves.length + 1);
  const theory = moves.findIndex(m => !isBook(m.after));
  const chosen = moves.map((_, i) => i).filter(i => theory >= 0 && i >= theory && new Chess(moves[i].before).moves().length > 1);
  const total = evals.length * BUDGET[level] + chosen.length * LOOK;
  let done = 0;
  const share = async (jobs, size, run) => {
    let next = 0;
    await Promise.all(engines.map(async engine => {
      while (next < jobs && !signal?.aborted) { await run(engine, next++); onProgress?.((done += size) / total); }
    }));
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  };
  const human = openHuman(), quit = () => human.quit(), fens = [game.startFen, ...moves.map(m => m.after)];
  signal?.addEventListener('abort', quit);
  try {
    // The networks work beside the engines, so most of their answers are there when they are needed.
    let trouble;
    const habits = chosen.map(i => Promise.all([WEAK, STRONG].map(net => human.ask(net, fens.slice(0, i + 1)))).catch(e => { trouble = e; }));
    await share(evals.length, BUDGET[level], async (engine, i) => {
      evals[i] = { ...await evaluate(engine, game, i, { level, queue: true }), skill: undefined };      // a known position may come from another game
    });
    const seen = reconcile(evals, moves);
    await share(chosen.length, LOOK, async (engine, k) => {
      const i = chosen[k], known = await habits[k];
      if (known && !signal?.aborted) evals[i] = { ...evals[i], skill: await weigh(engine, game, i, known, seen[i], seen[i + 1]) };
    });
    if (trouble) console.warn('no game rating, the networks did not load', trouble);
  } finally {
    signal?.removeEventListener('abort', quit);
    quit();
  }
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

/** The verdict on one move, from the evaluations before (`a`) and after (`b`) it. */
function judge(game, i, a, b, inBook, prevLoss) {
  const move = game.moves[i], line = a.lines[0]?.pv ?? [];
  const r = classify({
    move, prev: game.moves[i - 1], before: a.lines, after: b.lines, finalScore: b.final,
    legal: new Chess(move.before).moves().length, inBook, prevLoss,
  });
  return { ...r, ply: move.ply, color: move.color, best: line[0] ?? null, line, reply: b.lines[0]?.pv ?? [], score: scoreOf(b), before: scoreOf(a), skill: a.skill };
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
  // A phase gets a number only from players who made at least three moves in it while the game was still open.
  const part = (a, b) => {
    const acc = b > a ? gameAccuracy(wins.slice(a, b + 1), losses.slice(a, b), (a % 2 === 0) === (first === 'w') ? 'w' : 'b') : { w: null, b: null };
    for (const c of ['w', 'b']) if (moves.filter((m, i) => i >= a && i < b && m.color === c && !decided(wins[i])).length < 3) acc[c] = null;
    return acc;
  };
  const phase = { opening: part(0, middle), middle: part(middle, end), end: part(end, moves.length) };
  const { players } = game;
  return { moves, path: game.moves.map(m => m.after), evals, wins, counts, accuracy, phase,
    rating: { w: gameRating(moves, 'w', players.w), b: gameRating(moves, 'b', players.b) },
    opening: openingOf(game.moves) };
}

/** Plies worth stopping at in the guided walk-through. */
export function keyMoments(report) {
  return report.moves.filter((m, i) =>
    ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.kind) ||
    (m.kind === 'book' && report.moves[i + 1]?.kind !== 'book')).map(m => m.ply);
}
