// The one place where a position gets its score. The advantage column, live
// analysis and Game Review all ask here, so the same game gets the same review
// on every device, and swapping the colours changes nothing.
import { Chess, DEFAULT_POSITION } from '../../vendor/chess.js';
import { toWhite } from '../core/eval-math.js';

/** Search size in nodes. Counting nodes, not seconds, keeps results equal on slow and fast devices.
 *  With a plus: a far longer look, which settles doubts about the standard one in live analysis. */
export const BUDGET = { fast: 80e3, normal: 200e3, deep: 800e3, 'fast+': 640e3, 'normal+': 1.6e6, 'deep+': 6.4e6 };
/** Raise this when scores or `skill` (review/skill.js) change, so that saved reviews are worked out again. */
export const EVAL_VERSION = 3;
const PATIENCE = 15000;              // ms; only a very slow device ever reaches it

const MAX = 800;
const cache = new Map();             // same moves + same level -> same result
const running = new WeakMap();       // engine -> {key, promise}

const isStart = (game, ply) => ply <= 0 && game.startFen === DEFAULT_POSITION;
const keyOf = (game, ply, level) => `${level}|${game.startFen}|${game.uciMoves(ply).join(' ')}`;

/** Mate, stalemate and other finished positions: the rules give the score, no engine needed. */
function finished(game, ply) {
  const c = new Chess(game.fenAt(ply));
  if (c.isCheckmate()) return { lines: [], depth: 0, final: { mate: c.turn() === 'w' ? -0.5 : 0.5 } };
  const drawn = c.isStalemate() || c.isInsufficientMaterial() ||
    (ply > 0 && ply === game.moves.length && ['repetition', 'fifty'].includes(game.reason));
  return drawn ? { lines: [], depth: 0, final: { cp: 0 } } : null;
}

/** The score to show for a position that needs no search yet: known, finished, or not started. */
export function known(game, ply, level) {
  return recall(game, ply, level) ?? finished(game, ply);
}
/** What is known about a position from an earlier look at it, and what a look made elsewhere has found out. */
export const recall = (game, ply, level) => cache.get(keyOf(game, ply, level));
export function remember(game, ply, level, e) {
  cache.set(keyOf(game, ply, level), e);
  if (cache.size > MAX) cache.delete(cache.keys().next().value);
}
/** Before the first move nobody is ahead, whatever the engine thinks of moving first. */
export const scoreNow = (game, ply, e) => (isStart(game, ply) ? { cp: 0 } : scoreOf(e));
export const scoreOf = e => e?.final ?? e?.lines[0]?.score ?? { cp: 0 };

// Colour-blind search: the engine always sees the side to move as White, so a
// position and its mirror image with swapped colours get exactly the same score.
const swapCase = s => s.replace(/[a-z]/gi, x => (x < 'a' ? x.toLowerCase() : x.toUpperCase()));
const mirrorMove = u => u[0] + (9 - u[1]) + u[2] + (9 - u[3]) + u.slice(4);
export function mirrorFen(fen) {
  const [board, turn, castling, ep, ...rest] = fen.split(' ');
  return [swapCase(board.split('/').reverse().join('/')), turn === 'w' ? 'b' : 'w', swapCase(castling), ep.replace(/\d/, r => 9 - r), ...rest].join(' ');
}
const mirrorLine = l => ({ ...l, score: toWhite(l.score, 'b'), pv: l.pv.map(mirrorMove) });

/** Searches a position of the game. `limits` and the result are those of Engine.analyse. */
export async function search(engine, game, ply, { onInfo, only, ...limits }) {
  const black = game.fenAt(ply).split(' ')[1] === 'b', moves = game.uciMoves(ply);
  const back = r => (black ? { ...r, lines: r.lines.map(mirrorLine) } : r);
  return back(await engine.analyse({
    fen: black ? mirrorFen(game.startFen) : game.startFen, moves: black ? moves.map(mirrorMove) : moves, turn: 'w',
    only: black ? only?.map(mirrorMove) : only, onInfo: onInfo && (r => onInfo(back(r))), ...limits,
  }));
}

/** Looks at a position for as long as it is on the screen, using what the engine still remembers of the moves before.
 *  How deep that gets depends on the device, so it is for looking at; marks and accuracy come from evaluate(). */
export const explore = (engine, game, ply, o) => engine.analyse({ fen: game.startFen, moves: game.uciMoves(ply), turn: game.fenAt(ply).split(' ')[1], ...o });

/**
 * @returns {Promise<{lines:{score,pv,depth}[], depth, final?, aborted?}>} best line first, scores from White's side.
 *          `final` replaces the line's score when the position is over or has not started.
 */
export function evaluate(engine, game, ply, { level = 'normal', onInfo, queue } = {}) {
  const key = keyOf(game, ply, level), hit = known(game, ply, level);
  if (hit) return Promise.resolve(hit);
  const now = running.get(engine);
  if (now?.key === key) return now.promise;
  const promise = search(engine, game, ply, { nodes: BUDGET[level], movetime: PATIENCE, multipv: 2, fresh: true, onInfo, queue }).finally(() => {
    if (running.get(engine)?.key === key) running.delete(engine);
  }).then(({ lines, depth, aborted }) => {
    const e = { lines, depth };
    if (isStart(game, ply)) e.final = { cp: 0 };
    if (aborted || !lines.length) return { ...e, aborted: true };
    remember(game, ply, level, e);
    return e;
  });
  running.set(engine, { key, promise });
  return promise;
}
