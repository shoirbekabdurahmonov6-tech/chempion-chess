// npm run release: lists the app's files in sw.js and stamps a version made from their contents.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), SW = join(root, 'sw.js');
const PARTS = ['assets', 'data', 'src', 'styles', 'themes', 'vendor'];
const SKIP = /(\.md|\.txt|vendor\/stockfish\/stockfish\.js)$/, KEEP = /^data\//;

const walk = dir => readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  .flatMap(e => (e.isDirectory() ? walk(`${dir}/${e.name}`) : `${dir}/${e.name}`));

/** The text sw.js should have right now. */
export function stamped() {
  const files = ['index.html', 'manifest.webmanifest', ...PARTS.flatMap(walk).filter(f => KEEP.test(f) || !SKIP.test(f))];
  const now = readFileSync(SW, 'utf8'), hash = createHash('sha256');
  const text = now.replace(/^const VERSION = .*$/m, "const VERSION = '';").replace(/^const FILES = \[[^\]]*\];$/m, 'const FILES = [];');
  hash.update(text);
  for (const f of files) hash.update(f).update(readFileSync(join(root, f)));
  return text.replace("const VERSION = '';", `const VERSION = 'ccuz-${hash.digest('hex').slice(0, 10)}';`)
    .replace('const FILES = [];', `const FILES = [\n  './',\n${files.filter(f => f !== 'index.html').map(f => `  '${f}',`).join('\n')}\n];`);
}
export const current = () => readFileSync(SW, 'utf8');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = stamped(), changed = text !== current();
  if (changed) writeFileSync(SW, text);
  console.log(changed ? 'sw.js yangilandi:' : 'sw.js allaqachon yangi:', /VERSION = '(.*)'/.exec(text)[1]);
}
