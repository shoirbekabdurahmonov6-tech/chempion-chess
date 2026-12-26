// What does a move say about the player who made it? For players of every rating: how likely are they to find a move
// as good as this one here?
//
// A beginner follows habit, a strong player more and more the worth of the move, an engine nothing else. Two networks
// know the habits of amateurs (engine/human.js) and the engine knows what every likely move costs. So taking back a
// piece says little, while a sacrifice that one amateur in 200 would play, and that wins, says a lot. Only how good a
// move is counts, not how it looks: a plain move that keeps the win never speaks against the player.
import { Chess } from '../../vendor/chess.js';
import { scoreOf, search } from '../engine/evaluate.js';
import { winFor } from '../core/eval-math.js';
import { LIMITS } from './classify.js';

/** The answers are given for these ratings (chess.com, rapid). */
export const LEVELS = Array.from({ length: 17 }, (_, i) => 100 + i * 200);
export const WEAK = 'maia-1100', STRONG = 'maia-1900';
/** Size of the quick look at the likely moves, in nodes. */
export const LOOK = 30e3;
const BORDERS = Object.values(LIMITS);  // the qualities are those of the marks: excellent, good, inaccuracy, mistake, blunder
const RARE = .003, MOST = 14;           // moves that fewer players choose are taken together, as bad ones

// Fitted to 8798 moves of rated people and to games of Stockfish, which stands for the top (how: ARCHITECTURE.md).
// Each is a curve through the ratings, x = (rating - 1400) / 500.
const curve = (a, b, c = 0) => LEVELS.map(r => { const x = (r - 1400) / 500; return a + b * x + c * x * x; });
const HABIT = curve(-0.068, -0.033, -0.094).map(Math.exp);                // how strictly habit is followed
const SKILLED = curve(0.001, 2.289).map(v => 1 / (1 + Math.exp(-v)));     // whose habit: 0 = the weak network's, 1 = the strong one's
const WORTH = curve(-0.872, 0.902, 0.01).map(Math.exp);                   // how much 10% of the winning chances matter

/**
 * Pure part: the log of the chance that a player of each level makes a move of the same quality as the one played.
 * @param {{uci:string, weak:number, strong:number, loss:number}[]} moves  how often players at the two networks' levels
 *        choose the move, and the winning chances (%) it gives away
 * @param {string} played
 * @param {number} rest  how many more legal moves there are
 */
export function chances(moves, played, rest) {
  const all = moves.map(m => ({ ...m, times: 1 }));
  if (rest > 0) {
    const left = key => (1 - moves.reduce((n, m) => n + m[key], 0)) / rest;
    all.push({ weak: left('weak'), strong: left('strong'), loss: Math.max(...moves.map(m => m.loss)), times: rest });
  }
  const quality = m => BORDERS.filter(b => m.loss > b).length, mine = quality(moves.find(m => m.uci === played));
  const log = p => Math.log(Math.max(1e-7, p));
  return LEVELS.map((_, i) => {
    const pull = m => m.times * Math.exp(HABIT[i] * ((1 - SKILLED[i]) * log(m.weak) + SKILLED[i] * log(m.strong)) - WORTH[i] * m.loss / 10);
    const sum = list => list.reduce((n, m) => n + pull(m), 0);
    return Math.log(Math.max(1e-9, sum(all.filter(m => quality(m) === mine)) / sum(all)));
  });
}

const shares = list => {
  const top = Math.max(...list.map(m => m.score)), all = list.reduce((n, m) => n + Math.exp(m.score - top), 0);
  return new Map(list.map(m => [m.uci, Math.exp(m.score - top) / all]));
};
// Beyond 15 pawns a mate is worth no more than any other win.
const winning = (score, color) => winFor('mate' in score ? { cp: score.mate > 0 ? 1500 : -1500 } : score, color);

/**
 * What the move with number `i` says about its player.
 * @param habits  answers of the weak and the strong network for the position before it
 * @param a, b    the evaluations before and after it
 * @returns {Promise<number[]>} one number per level, see `chances`
 */
export async function weigh(engine, game, i, habits, a, b) {
  const { uci, color, before } = game.moves[i], [weak, strong] = habits.map(shares), both = m => weak.get(m) + strong.get(m);
  const likely = [...weak.keys()].filter(m => Math.max(weak.get(m), strong.get(m)) >= RARE).sort((x, y) => both(y) - both(x)).slice(0, MOST);
  const only = [...new Set([...likely, uci, ...a.lines.map(l => l.pv[0])])];
  const { lines, aborted } = await search(engine, game, i, { only, multipv: only.length, nodes: LOOK, fresh: true, queue: true });
  if (aborted) return null;
  const worth = new Map(lines.map(l => [l.pv[0], winning(l.score, color)])).set(uci, winning(scoreOf(b), color));
  const best = Math.max(winning(scoreOf(a), color), worth.get(uci));
  const moves = only.filter(m => worth.has(m)).map(m => ({ uci: m, weak: weak.get(m), strong: strong.get(m), loss: Math.max(0, best - worth.get(m)) }));
  return chances(moves, uci, new Chess(before).moves().length - moves.length).map(v => Math.round(v * 100) / 100);
}
