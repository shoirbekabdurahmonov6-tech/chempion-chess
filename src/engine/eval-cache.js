// Remembers finished analyses, so Game Review can reuse what the eval bar
// already worked out during the game.
import { positionKey } from '../core/hash.js';

const MAX = 600;
const map = new Map();

export const evalCache = {
  get(fen, minDepth = 0, minLines = 1) {
    const e = map.get(positionKey(fen));
    return e && (e.depth >= minDepth || e.final) && (e.lines.length >= minLines || e.final) ? e : null;
  },
  put(fen, res) {
    if (!res.lines.length) return;
    const k = positionKey(fen), old = map.get(k);
    if (old && old.lines.length >= res.lines.length && old.depth >= res.depth) return;
    map.delete(k);
    map.set(k, { lines: res.lines, depth: res.depth, final: res.final });
    if (map.size > MAX) map.delete(map.keys().next().value);
  },
  clear() { map.clear(); },
};
