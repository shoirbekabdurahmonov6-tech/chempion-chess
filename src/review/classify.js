// Move classification in the spirit of chess.com's Game Review.
// Input: evaluations of the position before and after a move. No engine, no DOM.
// Thresholds (expected points lost): support.chess.com article 8572705.
import { Chess } from '../../vendor/chess.js';
import { winFor } from '../core/eval-math.js';
import { VALUE } from '../core/board-map.js';

export const LIMITS = { excellent: 2, good: 5, inaccuracy: 10, mistake: 20 };   // win% points lost
/** Display order, icon and colour of every class. */
export const CLASSES = {
  brilliant:  { icon: '!!', color: '#1baca6' },
  great:      { icon: '!',  color: '#5b8bb0' },
  best:       { icon: '★',  color: '#7fa650' },
  excellent:  { icon: '✓',  color: '#8fb35c' },
  good:       { icon: '●',  color: '#8aa584' },
  book:       { icon: '▤',  color: '#b08a66' },
  forced:     { icon: '→',  color: '#8f9aa3' },
  inaccuracy: { icon: '?!', color: '#e8b431' },
  mistake:    { icon: '?',  color: '#e6912c' },
  miss:       { icon: '✕',  color: '#e0705f' },
  blunder:    { icon: '??', color: '#ca3431' },
};
export const BAD = new Set(['inaccuracy', 'mistake', 'miss', 'blunder']);

const val = p => VALUE[p.toUpperCase()] || (p.toUpperCase() === 'K' ? 100 : 0);

/** Net material the side to move can win on `square` by capturing there (legal captures only). */
export function exchangeGain(chess, square, depth = 0) {
  if (depth > 10) return 0;
  const target = chess.get(square);
  if (!target) return 0;
  const caps = chess.moves({ verbose: true }).filter(m => m.to === square && m.captured);
  if (!caps.length) return 0;
  caps.sort((a, b) => val(a.piece) - val(b.piece));
  const m = caps[0];
  chess.move({ from: m.from, to: m.to, promotion: 'q' });
  const gain = val(target.type) - exchangeGain(chess, square, depth + 1);
  chess.undo();
  return Math.max(0, gain);
}

/** Largest piece loss the move allows, minus what it captured: >= 2 means a real sacrifice. */
export function sacrificeValue(move) {
  const c = new Chess(move.after);
  const targets = new Set(c.moves({ verbose: true }).filter(m => m.captured && m.captured !== 'p').map(m => m.to));
  let worst = 0, square = null;
  for (const s of targets) {
    const g = exchangeGain(c, s);
    if (g > worst) { worst = g; square = s; }
  }
  if (!square) return { value: 0, square };
  const value = worst - (move.captured ? val(move.captured) : 0);
  // A piece that was already under attack is usually just lost, not offered,
  // so leaving it there has to be a big decision to count.
  if (square !== move.to && value < 5 && threatOn(move.before, square) >= worst) return { value: 0, square };
  return { value, square };
}
/** What the opponent could win on `square` if we passed. */
function threatOn(fen, square) {
  const f = fen.split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  try { return exchangeGain(new Chess(f.join(' ')), square); } catch { return 0; }
}

/**
 * @param {object} a
 * @param {object} a.move       move record from GameSession
 * @param {object} a.prev       previous move record (or undefined)
 * @param {{score,pv}[]} a.before  engine lines for the position before the move, best first
 * @param {{score,pv}[]} a.after   engine lines after the move ([] when the game ended)
 * @param {object} a.finalScore score to use when the game ended on this move
 * @param {number} a.legal      number of legal moves
 * @param {boolean} a.inBook    theory so far
 * @param {number} a.prevLoss   win% the opponent lost on the move before
 */
export function classify({ move, prev, before, after, finalScore, legal, inBook, prevLoss = 0 }) {
  const me = move.color;
  const best = before[0], second = before[1];
  const isBest = best?.pv[0] === move.uci;
  const wBest = winFor(best?.score, me);
  // When the best move was played, both searches describe the same line: no loss.
  const wAfter = finalScore ? winFor(finalScore, me) : isBest ? wBest : winFor(after[0]?.score, me);
  const loss = isBest ? 0 : Math.max(0, wBest - wAfter);
  const out = kind => ({ kind, loss, isBest, wBefore: wBest, wAfter });

  if (move.san.includes('#')) return out(legal > 1 && sacrificeValue(move).value >= 2 ? 'brilliant' : 'best');
  if (inBook) return out('book');
  if (legal === 1) return out('forced');

  const wSecond = second ? winFor(second.score, me) : wBest;
  if (loss <= LIMITS.excellent && wAfter >= 45 && wSecond < 95) {
    const sac = sacrificeValue(move);
    if (sac.value >= 2) return out('brilliant');
  }
  if (isBest) {
    const recapture = prev?.captured && prev.to === move.to;
    if (second && !recapture && wBest - wSecond >= 12 && wAfter >= 35 && wSecond < 90) return out('great');
    return out('best');
  }
  if (loss <= LIMITS.excellent) return out('excellent');
  if (loss <= LIMITS.good) return out('good');
  if (loss <= LIMITS.inaccuracy) return out('inaccuracy');
  // The opponent slipped, the chance was there, and it was not taken.
  if (prevLoss >= LIMITS.inaccuracy && wBest >= 65 && wAfter >= 35) return out('miss');
  return out(loss <= LIMITS.mistake ? 'mistake' : 'blunder');
}
