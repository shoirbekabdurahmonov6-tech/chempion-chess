// Premove geometry. A premove may land anywhere the piece could reach if the
// position changed, so blockers are ignored. Legality is checked when it is played.
import { sq, fileOf, rankOf } from './board-map.js';

const RAYS = {
  B: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  R: [[1, 0], [-1, 0], [0, 1], [0, -1]],
};
RAYS.Q = [...RAYS.B, ...RAYS.R];
const N = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

export function premoveTargets(map, from) {
  const p = map.get(from);
  if (!p) return [];
  const f = fileOf(from), r = rankOf(from), out = [];
  const add = (x, y) => { if (x >= 0 && x < 8 && y >= 0 && y < 8) out.push(sq(x, y)); };
  const [color, type] = p;
  if (type === 'P') {
    const d = color === 'w' ? 1 : -1;
    add(f, r + d); add(f - 1, r + d); add(f + 1, r + d);
    if (r === (color === 'w' ? 1 : 6)) add(f, r + 2 * d);
  } else if (type === 'N') {
    for (const [x, y] of N) add(f + x, r + y);
  } else if (type === 'K') {
    for (const [x, y] of RAYS.Q) add(f + x, r + y);
    const home = color === 'w' ? 0 : 7;
    if (from === sq(4, home)) {
      if (map.get(sq(7, home)) === color + 'R') out.push(sq(6, home));
      if (map.get(sq(0, home)) === color + 'R') out.push(sq(2, home));
    }
  } else {
    for (const [x, y] of RAYS[type]) for (let i = 1; i < 8; i++) add(f + x * i, r + y * i);
  }
  return out;
}

/** The board as it will look after the queued premoves. */
export function applyPremoves(map, queue) {
  const m = new Map(map);
  for (const { from, to, promotion } of queue) {
    const p = m.get(from);
    if (!p) continue;
    m.delete(from);
    const last = rankOf(to) === 0 || rankOf(to) === 7;
    m.set(to, p[1] === 'P' && last ? p[0] + (promotion ?? 'q').toUpperCase() : p);
    if (p[1] === 'K' && Math.abs(fileOf(from) - fileOf(to)) === 2) {
      const r = rankOf(from), k = fileOf(to) === 6;
      const rook = m.get(sq(k ? 7 : 0, r));
      if (rook) { m.delete(sq(k ? 7 : 0, r)); m.set(sq(k ? 5 : 3, r), rook); }
    }
  }
  return m;
}
