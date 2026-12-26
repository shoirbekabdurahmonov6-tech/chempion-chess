// All evaluation maths lives here. A score is {cp} or {mate}, always from
// White's point of view. mate > 0: White mates; mate < 0: Black mates.
// Formulas: https://lichess.org/page/accuracy

export const toWhite = (score, turn) =>
  turn === 'w' ? score : 'mate' in score ? { mate: -score.mate } : { cp: -score.cp };

/** White's winning chances, 0…100. */
export function winPercent(score) {
  if (!score) return 50;
  if ('mate' in score) return score.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, score.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export const winFor = (score, color) => (color === 'w' ? winPercent(score) : 100 - winPercent(score));

/** @param {number} loss win% points given away */
export function moveAccuracy(loss) {
  if (loss <= 0) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * loss) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, raw));
}

/** One side is so far ahead (White win%) that further moves say little about how well someone plays. */
export const decided = w => w < 7 || w > 93;

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const stdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };

/**
 * Accuracy per colour for a game.
 * @param {number[]} wins   White win% for every position, starting position first
 * @param {number[]} losses win% points lost by each move
 * @param {'w'|'b'} first side that made the first move
 */
export function gameAccuracy(wins, losses, first = 'w') {
  const n = wins.length - 1;
  if (n < 1) return { w: null, b: null };
  const size = Math.max(2, Math.min(8, Math.floor(n / 10)));
  const windows = [];
  for (let i = 0; i < Math.min(size, wins.length) - 2; i++) windows.push(wins.slice(0, size));
  for (let i = 0; i + size <= wins.length; i++) windows.push(wins.slice(i, i + size));
  const acc = { w: [], b: [] };
  for (let i = 0; i < n; i++) {
    const color = (i % 2 === 0) === (first === 'w') ? 'w' : 'b';
    const weight = Math.max(0.5, Math.min(12, stdev(windows[Math.min(i, windows.length - 1)] ?? wins)));
    const share = decided(wins[i]) ? (losses[i] > 3 ? 1 : 0.15) : 1;
    acc[color].push([moveAccuracy(losses[i]), weight * share, share]);
  }
  const total = list => {
    if (!list.length) return null;
    const sw = list.reduce((s, [, w]) => s + w, 0);
    const weighted = list.reduce((s, [v, w]) => s + v * w, 0) / sw;
    const harmonic = list.reduce((s, [, , k]) => s + k, 0) / list.reduce((s, [v, , k]) => s + k / Math.max(v, 1), 0);
    return Math.min(100, (weighted + harmonic) / 2);      // rounding can end a hair above 100
  };
  return { w: total(acc.w), b: total(acc.b) };
}

export function formatScore(score, signed = true) {
  if (!score) return '';
  if ('mate' in score) return Math.abs(score.mate) < 1 ? '#' : (signed && score.mate < 0 ? '-' : '') + 'M' + Math.abs(score.mate);
  const v = score.cp / 100;
  if (!signed) return Math.abs(v).toFixed(1);
  return (v > 0 ? '+' : '') + v.toFixed(1);
}
