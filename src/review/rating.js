// "Game rating": how strong the play in one game looked.
//
// Stockfish measures how much every move gave away; that alone is not a rating. The table says how
// often players of a known rating give away that much, so the moves of a game can be weighed against
// every rating from 100 to 3300. One game is little evidence, so the search starts from what is
// already known about the player and the moves pull it up or down.
//
// Measured with this app's own review (level "normal") on 157 games of rated Lichess players, their
// ratings turned into chess.com rapid ones. Bots choose moves the way people do, so it fits them too.
// Columns: rating, then the share of moves (%) that lost at most 0.15, 0.5, 1, 2, 3.5, 6 pawns, and more than 6.
const STEPS = [15, 50, 100, 200, 350, 600];
const TABLE = [
  [100, 25.9, 15.4, 16.1, 17.5, 10.7, 8.5, 5.9],
  [500, 33.8, 16.9, 15.6, 15.0, 8.3, 6.2, 4.1],
  [900, 42.1, 17.3, 14.3, 12.4, 6.4, 4.6, 2.9],
  [1300, 50.3, 16.8, 12.5, 10.0, 4.9, 3.4, 2.1],
  [1700, 57.8, 15.6, 10.7, 8.0, 3.8, 2.5, 1.6],
  [2100, 64.3, 14.1, 9.0, 6.5, 2.9, 2.0, 1.2],
  [2500, 69.8, 12.5, 7.6, 5.3, 2.3, 1.5, 0.9],
  [2900, 74.3, 11.1, 6.4, 4.3, 1.9, 1.2, 0.8],
  [3300, 77.8, 9.8, 5.5, 3.6, 1.6, 1.0, 0.6],
];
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
function shares(rating) {
  const i = Math.max(1, Math.min(TABLE.length - 1, TABLE.findIndex(([r]) => r >= rating)));
  const [a, ...lo] = TABLE[i - 1], [b, ...hi] = TABLE[i], k = (rating - a) / (b - a);
  return lo.map((x, j) => Math.log(Math.max(0.05, x + (hi[j] - x) * k)));
}

/** @param {{type:'human'|'bot', elo?:number}} player */
export function gameRating(moves, color, player) {
  if (moves.filter(m => m.color === color).length < 5) return null;
  const counts = lossCounts(moves, color);
  const usual = player.elo || TYPICAL, spread = player.elo ? SPREAD[player.type] ?? SPREAD.human : SPREAD.unknown;
  const at = [];
  for (let r = 100; r <= 3300; r += 50) {
    const s = shares(r), seen = counts.reduce((sum, n, j) => sum + n * s[j], 0);
    at.push([r, WEIGHT * seen - ((r - usual) / spread) ** 2 / 2]);
  }
  const top = Math.max(...at.map(([, l]) => l));
  let sum = 0, all = 0;
  for (const [r, l] of at) { const p = Math.exp(l - top); sum += r * p; all += p; }
  return Math.round(sum / all / 50) * 50;
}
