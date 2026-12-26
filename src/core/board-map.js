// Pure helpers for piece placement. A "board map" is Map<square, 'wP'|'bK'|…>.
export const FILES = 'abcdefgh';
export const VALUE = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

export const sq = (f, r) => FILES[f] + (r + 1);          // f,r are 0-based from a1
export const fileOf = s => s.charCodeAt(0) - 97;
export const rankOf = s => s.charCodeAt(1) - 49;
export const other = c => (c === 'w' ? 'b' : 'w');

export function parsePlacement(fen) {
  const map = new Map();
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { f += +ch; continue; }
      const up = ch.toUpperCase();
      map.set(sq(f++, 7 - i), (ch === up ? 'w' : 'b') + up);
    }
  });
  return map;
}

export function materialDiff(map) {            // + means White is ahead
  let d = 0;
  for (const p of map.values()) d += (p[0] === 'w' ? 1 : -1) * VALUE[p[1]];
  return d;
}

export function findKing(map, color) {
  for (const [s, p] of map) if (p === color + 'K') return s;
  return null;
}

/** Pieces that left the board, per colour, strongest first: {w:['Q','P'], b:[]} */
export function lostPieces(moves) {
  const out = { w: [], b: [] };
  for (const m of moves) if (m.captured) out[other(m.color)].push(m.capturedWas);
  const order = 'QRBNP';
  for (const c of 'wb') out[c].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return out;
}
