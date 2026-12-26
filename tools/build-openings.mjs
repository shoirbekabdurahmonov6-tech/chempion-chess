// Builds data/openings.txt from lichess-org/chess-openings (CC0) TSV files.
// Usage: node tools/build-openings.mjs <folder with a.tsv … e.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../vendor/chess.js';
import { positionKey } from '../src/core/hash.js';

const dir = process.argv[2];
const named = new Map(), path = new Map();       // path: position -> how many openings pass through it
for (const f of 'abcde') {
  for (const line of readFileSync(`${dir}/${f}.tsv`, 'utf8').trim().split('\n').slice(1)) {
    const [eco, name, pgn] = line.split('\t');
    const c = new Chess();
    for (const san of pgn.replace(/\d+\.+/g, ' ').trim().split(/\s+/)) {
      c.move(san);
      const k = positionKey(c.fen());
      path.set(k, (path.get(k) ?? 0) + 1);
    }
    named.set(positionKey(c.fen()), `${eco}\t${name}`);
  }
}
const rest = [...path].filter(([k]) => !named.has(k));
// line 1: "key:count" of unnamed book positions (count omitted when 1);
// then one "key<TAB>eco<TAB>name<TAB>count" per line
writeFileSync(new URL('../data/openings.txt', import.meta.url),
  rest.map(([k, n]) => (n > 1 ? `${k}:${n}` : k)).join(' ') + '\n' + [...named].map(([k, v]) => `${k}\t${v}\t${path.get(k)}`).join('\n') + '\n');
console.log(`${named.size} named, ${rest.length} other book positions`);
