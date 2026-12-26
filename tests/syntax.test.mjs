// Every source file must at least parse, and every text key used in code must exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import uz from '../src/i18n/uz.js';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const files = readdirSync(src, { recursive: true }).filter(f => f.endsWith('.js'));
test('source files parse', () => { for (const f of files) execFileSync(process.execPath, ['--check', src + f]); });
test('texts exist', () => {
  for (const f of files) for (const [, key] of readFileSync(src + f, 'utf8').matchAll(/\bt\('([\w.]+)'[,)]/g))
    assert.equal(typeof key.split('.').reduce((o, k) => o?.[k], uz), 'string', `${f}: ${key}`);
});

test('sw.js lists the current files (fix: npm run release)', async () => {
  const { stamped, current } = await import('../tools/release.mjs');
  assert.equal(current(), stamped());
});
