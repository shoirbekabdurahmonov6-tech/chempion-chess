// "Game rating": how strong the play in one game looked.
//
// Stockfish measures how much every move gave away; that alone is not a rating. The tables say how
// often players of a known rating give away that much, so the moves of a game can be weighed against
// every rating from 100 to 3300. One game is little evidence, so the search starts from what is
// already known about the player and the moves pull it up or down.
//
// Measured with this app's own review (level "normal"):
//   human  157 games of rated Lichess players, ratings turned into the chess.com scale
//   bot    170 games between our own bots, equal and unequal pairs from 400 to 3000
// Columns: share of moves (%) that lost at most 0.15, 0.5, 1, 2, 3.5, 6 pawns, and more than 6.
const STEPS = [15, 50, 100, 200, 350, 600];
const TABLES = {
  human: [
    [100, 30.4, 16.4, 15.9, 16.1, 9.3, 7.1, 4.8],
    [500, 37.8, 17.2, 15.1, 13.7, 7.3, 5.4, 3.5],
    [900, 45.0, 17.2, 13.7, 11.5, 5.8, 4.1, 2.6],
    [1300, 51.7, 16.6, 12.2, 9.6, 4.6, 3.2, 2.0],
    [1700, 57.6, 15.6, 10.7, 8.1, 3.8, 2.6, 1.6],
    [2100, 62.6, 14.5, 9.5, 6.9, 3.1, 2.1, 1.3],
    [2500, 66.7, 13.4, 8.4, 5.9, 2.7, 1.8, 1.1],
    [2900, 69.9, 12.5, 7.6, 5.2, 2.3, 1.5, 0.9],
    [3300, 72.3, 11.7, 6.9, 4.7, 2.1, 1.4, 0.8],
  ],
  bot: [
    [100, 13.5, 9.7, 15.7, 24.7, 18.5, 12.7, 5.1],
    [500, 15.6, 10.8, 16.6, 24.5, 17.0, 11.2, 4.4],
    [900, 19.2, 12.3, 17.7, 23.5, 14.8, 9.1, 3.5],
    [1300, 24.8, 14.2, 18.4, 21.3, 11.9, 6.8, 2.5],
    [1700, 33.4, 15.9, 17.9, 17.7, 8.8, 4.7, 1.7],
    [2100, 45.2, 16.3, 15.6, 13.1, 5.8, 2.9, 1.0],
    [2500, 59.6, 14.5, 11.7, 8.5, 3.5, 1.7, 0.6],
    [2900, 74.1, 10.6, 7.4, 4.9, 1.8, 0.9, 0.3],
    [3300, 85.8, 6.3, 4.0, 2.4, 0.9, 0.4, 0.1],
  ],
};
const DECIDED = 1200;                                // beyond 12 pawns any move will do, so it says nothing
const WEIGHT = 0.6;                                  // moves of one game resemble each other: less evidence than their number suggests
const SPREAD = { human: 400, bot: 250, unknown: 600 }; // how far one game may lie from the player's usual level
const TYPICAL = 1200;                                // starting point when a player's rating is not known

/** Centipawns from the point of view of `color`, within ±15 pawns. */
function pawns(score, color) {
  const cp = 'mate' in score ? (score.mate > 0 ? 1500 : -1500) : Math.max(-1500, Math.min(1500, score.cp));
  return color === 'w' ? cp : -cp;
}

/** How many of a player's moves fall into each column. Book, forced and already decided moves do not count. */
export function lossCounts(moves, color) {
  const n = Array(STEPS.length + 1).fill(0);
  for (const m of moves) {
    if (m.color !== color || m.kind === 'book' || m.kind === 'forced') continue;
    const before = pawns(m.before, color);
    if (Math.abs(before) >= DECIDED) continue;
    const loss = before - pawns(m.score, color);
    n[STEPS.filter(s => loss > s).length]++;
  }
  return n;
}

/** Log of the table's shares at any rating, read between its rows. */
function shares(table, rating) {
  const i = Math.max(1, Math.min(table.length - 1, table.findIndex(([r]) => r >= rating)));
  const [a, ...lo] = table[i - 1], [b, ...hi] = table[i], k = (rating - a) / (b - a);
  return lo.map((x, j) => Math.log(Math.max(0.05, x + (hi[j] - x) * k)));
}

/** @param {{type:'human'|'bot', elo?:number}} player */
export function gameRating(moves, color, player) {
  if (moves.filter(m => m.color === color).length < 5) return null;
  const counts = lossCounts(moves, color), table = TABLES[player.type] ?? TABLES.human;
  const usual = player.elo || TYPICAL, spread = player.elo ? SPREAD[player.type] ?? SPREAD.human : SPREAD.unknown;
  const at = [];
  for (let r = 100; r <= 3300; r += 50) {
    const s = shares(table, r), seen = counts.reduce((sum, n, j) => sum + n * s[j], 0);
    at.push([r, WEIGHT * seen - ((r - usual) / spread) ** 2 / 2]);
  }
  const top = Math.max(...at.map(([, l]) => l));
  let sum = 0, all = 0;
  for (const [r, l] of at) { const p = Math.exp(l - top); sum += r * p; all += p; }
  return Math.round(sum / all / 50) * 50;
}
