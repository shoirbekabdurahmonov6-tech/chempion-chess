// Short stable key for a position (placement + side to move + castling).
// Used by the opening book and by the evaluation cache.
export function positionKey(fen) {
  const s = fen.split(' ').slice(0, 3).join(' ');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  return (a >>> 0).toString(36);
}
