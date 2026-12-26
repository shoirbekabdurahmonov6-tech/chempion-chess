// Packs a theme folder (theme.json + pictures) into one file that the app can import.
// Usage: npm run theme -- themes/camo   ->  extra-themes/camo.json
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
const MIME = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.gif': 'image/gif' };
const dir = process.argv[2], t = JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8'));
const embed = f => `data:${MIME[extname(f).toLowerCase()]};base64,${readFileSync(join(dir, f)).toString('base64')}`;
for (const p in t.pieces ?? {}) t.pieces[p] = embed(t.pieces[p]);
if (t.board?.image) t.board.image = embed(t.board.image);
if (t.backdrop) t.backdrop = embed(t.backdrop);
const out = new URL(`../extra-themes/${basename(dir)}.json`, import.meta.url);
writeFileSync(out, JSON.stringify(t));
console.log('saved', out.pathname);
