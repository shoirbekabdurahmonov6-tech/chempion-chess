// Opening book: names and "is this still theory?" checks. Loaded only when needed.
import { positionKey } from './hash.js';

let loading;
const named = new Map(), book = new Map();      // position key -> {eco,name} / how many openings pass through

export function loadOpenings(url = new URL('../../data/openings.txt', import.meta.url)) {
  return loading ??= (async () => {
    try {
      const text = url.protocol === 'file:'
        ? (await import('node:fs')).readFileSync(url, 'utf8')
        : await (await fetch(url)).text();
      const lines = text.trimEnd().split('\n');
      for (const e of lines[0].split(' ')) { const [k, n] = e.split(':'); book.set(k, +(n ?? 1)); }
      for (let i = 1; i < lines.length; i++) {
        const [k, eco, name, n] = lines[i].split('\t');
        named.set(k, { eco, name });
        book.set(k, +n);
      }
    } catch (e) { console.warn('openings unavailable', e); loading = undefined; }
  })();
}
/** 0 when the position is out of theory, otherwise how well-trodden it is. */
export const bookWeight = fen => book.get(positionKey(fen)) ?? 0;
export const isBook = fen => bookWeight(fen) > 0;
export const openingAt = fen => named.get(positionKey(fen)) ?? null;

/** Last known opening name along a list of moves (each with .after FEN). */
export function openingOf(moves) {
  for (let i = Math.min(moves.length, 40) - 1; i >= 0; i--) {
    const o = openingAt(moves[i].after);
    if (o) return o;
  }
  return null;
}
