// Rating points that change hands after a rated game between two people.
// The winner gets exactly what the loser gives; a draw moves points to the lower rated player.
export const START = 1200;
const EVEN = 10, MOST = 15, WIDE = 80, LEAST = 1, DRAW_MOST = 5, FLOOR = 100;

/** Points that move, always from `loser` to `winner`, for ratings `d` apart. */
const upset = d => (d >= WIDE ? MOST : Math.round(EVEN + d / 20));       // the lower rated player won
const expected = d => Math.max(LEAST, Math.round(EVEN - d / 20));        // the higher rated player won
const drawn = d => Math.min(DRAW_MOST, Math.round(d / 20));

/** @returns {{w:number, b:number}} what each side's rating changes by; the two always add up to 0 */
export function exchange(w, b, result) {
  const d = Math.abs(w - b);
  let up;                                                                // the side that gains
  let points;
  if (result === '1/2-1/2') { up = w < b ? 'w' : 'b'; points = drawn(d); }
  else if (result === '1-0' || result === '0-1') {
    up = result === '1-0' ? 'w' : 'b';
    points = (up === 'w' ? w < b : b < w) ? upset(d) : expected(d);
  } else return { w: 0, b: 0 };
  points = Math.max(0, Math.min(points, (up === 'w' ? b : w) - FLOOR));  // nobody falls below the floor
  return up === 'w' ? { w: points, b: 0 - points } : { w: 0 - points, b: points };
}
