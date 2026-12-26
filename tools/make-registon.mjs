// Example of a design made entirely in code: writes extra-themes/registon.json.
// Copy this file to make another vector design.
import { writeFileSync } from 'node:fs';

const star = (x, y, r) => { let d = ''; for (let i = 0; i < 16; i++) { const a = Math.PI * i / 8 - Math.PI / 2, q = i % 2 ? r * .62 : r; d += `${i ? 'L' : 'M'}${(x + q * Math.cos(a)).toFixed(1)} ${(y + q * Math.sin(a)).toFixed(1)}`; } return d + 'z'; };
const BASE = 'M22 90h56v-8l-6-5H28l-6 5z';
// [paths filled with the body colour, paths filled with the accent, thin detail lines]
const SHAPES = {
  P: [['M37 77l4-22h18l4 22z', 'M36 50c-2-12 8-17 14-26 6 9 16 14 14 26z', BASE], ['M33 49h34v7H33z', 'M50 24a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z'], 'M50 30v18M43 36c-1 4-1 8 0 12M57 36c1 4 1 8 0 12'],
  R: [['M33 77l4-43h26l4 43z', 'M30 35V16h10v7h6v-7h8v7h6v-7h10v19z', BASE], ['M35.500 47h29l1 8h-31z', 'M30 32h40v5H30z', 'M45 77V67c0-4 3-6 5-8 2 2 5 4 5 8v10z'], 'M38 51h24'],
  N: [['M30 77c-1-15 13-20 15-31l-11 7-9-1-4-9 16-18 1-11 9 6c20 4 28 24 25 57z', BASE], ['M52 22c13 6 18 24 16 55h-6c2-26-1-43-13-51z', 'M36 34a3 3 0 1 0 6 0 3 3 0 0 0-6 0z'], 'M24 45l7-3M45 46c3-2 5-5 5-9'],
  B: [['M36 77l5-19h18l5 19z', 'M50 15c13 13 19 24 12 37H38c-7-13-1-24 12-37z', BASE], ['M34 51h32v7H34z', 'M50 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'], 'M50 24c5 6 8 12 6 20M50 24c-5 6-8 12-6 20M50 24v22'],
  Q: [['M32 77l3-17h30l3 17z', 'M26 50c-5-19 14-22 24-35 10 13 29 16 24 35z', BASE], ['M27 49h46v11H27z', star(50, 11, 6.5)], 'M50 19v30M40 27c-5 7-5 15-3 22M60 27c5 7 5 15 3 22M32 34c-3 5-2 10 0 15M68 34c3 5 2 10 0 15'],
  K: [['M28 77V52h44v25z', 'M34 46c-4-16 9-18 16-27 7 9 20 11 16 27z', 'M22 77V40h8v37zM70 77V40h8v37z', 'M20 41c0-6 4-8 6-12 2 4 6 6 6 12zM68 41c0-6 4-8 6-12 2 4 6 6 6 12z', BASE], ['M30 45h40v8H30z', 'M41 77V66c0-5 5-7 9-11 4 4 9 6 9 11v11z', 'M48 6h4v4h4v4h-4v6h-4v-6h-4v-4h4z'], 'M50 22v23M42 29c-3 5-3 11-2 16M58 29c3 5 3 11 2 16'],
};
const COLORS = { w: { body: '#fbf5e6', accent: '#12a0a6', edge: '#123048', line: '#8fb9b8' }, b: { body: '#17375a', accent: '#e4b34a', edge: '#07162a', line: '#5d87ad' } };
const fix = s => s.replace(/(\d)\.500/g, '$1.5');
const piece = (c, t) => {
  const [body, accent, lines] = SHAPES[t], k = COLORS[c], p = (d, f) => `<path d="${fix(d)}" fill="${f}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g stroke="${k.edge}" stroke-width="3" stroke-linejoin="round">${body.map(d => p(d, k.body)).join('')}${accent.map(d => p(d, k.accent)).join('')}</g><path d="${fix(lines)}" fill="none" stroke="${k.line}" stroke-width="2" stroke-linecap="round"/></svg>`;
};
let squares = '';
for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
  const dark = (r + f) % 2, x = f * 80, y = r * 80;
  squares += `<rect x="${x}" y="${y}" width="80" height="80" fill="${dark ? '#2b8f9b' : '#efe5cd'}"/><path d="${star(x + 40, y + 40, 33)}${star(x + 40, y + 40, 17)}" fill="none" stroke="${dark ? '#7fd0d2' : '#d9c596'}" stroke-width="1.6" opacity="${dark ? .5 : .75}"/>`;
}
const theme = {
  format: 'chempion-theme', version: 1, id: 'registon', name: 'Registon', author: 'Claude',
  ui: { bg: '#0f2a3f', ink: '#fbf5e6', muted: '#9fc3cc', line: '#3f8d99', panel: '#143a54', inset: '#0d2638', btn: '#1a4a67', btnInk: '#fbf5e6', accent: '#e4b34a', accentInk: '#1b2a30', frame: '#155a6b', frameEdge: '#e4b34a', coord: '#f4dda1', clock: '#0d2638', clockInk: '#fbf5e6' },
  frame: 'rivets',
  board: { light: '#efe5cd', dark: '#2b8f9b', last: '#f0c04a', select: '#ffd968', dot: '#d9822b', premove: '#c8452f', image: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640">${squares}</svg>` },
  pieces: Object.fromEntries('wb'.split('').flatMap(c => Object.keys(SHAPES).map(t => [c + t, piece(c, t)]))),
};
writeFileSync(new URL('../extra-themes/registon.json', import.meta.url), JSON.stringify(theme));
console.log('registon.json', JSON.stringify(theme).length, 'bytes');
