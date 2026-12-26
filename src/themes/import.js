// Turning files into themes, and themes back into a single file.
import { parseTheme, ThemeError, FORMAT, VERSION, PIECES } from './format.js';
import { getTheme, addTheme, BUILT_IN } from './registry.js';
import { db } from '../storage/db.js';

export async function importThemeFile(file) { return addTheme(parseTheme(await file.text())); }

const COLOR = [[/^(w|white|oq)(?![a-z])|^(white|oq)/, 'w'], [/^(b|black|qora)(?![a-z])|^(black|qora)/, 'b']];
const KIND = [['K', /king|shoh|^k$/], ['Q', /queen|farzin|^q$/], ['R', /rook|rux|ruh|^r$/], ['B', /bishop|fil|^b$/], ['N', /knight|horse|^ot$|^n$/], ['P', /pawn|piyoda|^p$/]];

/** 'wK.png', 'white-king.svg', 'oq_shoh.webp' -> 'wK'; 'board.png' -> 'board' */
export function guessSlot(filename) {
  const n = filename.replace(/\.[^.]+$/, '');
  const short = /^([wb])[ _-]?([KQRBNP])$/i.exec(n);
  if (short) return short[1].toLowerCase() + short[2].toUpperCase();
  const s = n.toLowerCase().replace(/[ _]+/g, '-');
  if (/^(board|taxta)/.test(s)) return 'board';
  if (/^(backdrop|background|fon|bg)/.test(s)) return 'backdrop';
  const c = COLOR.find(([re]) => re.test(s))?.[1];
  if (!c) return null;
  const rest = s.replace(/^(white|black|qora|oq|w|b)-?/, '').replace(/-?\d+$/, '');
  const k = KIND.find(([, re]) => re.test(rest))?.[0];
  return k ? c + k : null;
}

async function toDataUrl(file, max) {
  if (file.type === 'image/svg+xml' && file.size < 300000) return await file.text().then(s => s.slice(Math.max(0, s.indexOf('<svg'))));
  const img = await createImageBitmap(file), k = Math.min(1, max / Math.max(img.width, img.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', .9);
}

/** Builds a theme from loose pictures. Colours are taken from `base`. */
export async function themeFromImages(files, name, base) {
  const found = {};
  for (const f of files) { const slot = guessSlot(f.name); if (slot) found[slot] = f; }
  const have = PIECES.filter(p => found[p]);
  if (!have.length && !found.board) throw new ThemeError('images');
  if (have.length && have.length < 12) throw new ThemeError('pieces', { list: PIECES.filter(p => !found[p]).join(', ') });
  const t = { format: FORMAT, version: VERSION, id: name, name, ui: base.ui, frame: base.frame };
  const read = async (key, max) => { try { return await toDataUrl(found[key], max); } catch { throw new ThemeError('image', { key }); } };
  if (have.length) { t.pieces = {}; for (const p of PIECES) t.pieces[p] = await read(p, 256); }
  if (found.board) t.board = { ...base.board, image: await read('board', 1024) };
  if (found.backdrop && t.board) t.backdrop = await read('backdrop', 1600);
  return addTheme(parseTheme(JSON.stringify(t)));
}

/** One self-contained JSON file for sharing. */
export async function exportTheme(id) {
  if (!BUILT_IN.includes(id)) { const t = await db.get('themes', id); return JSON.stringify({ ...t, id: t.id.replace(/^my-/, '') }); }
  const t = structuredClone(await getTheme(id));
  const embed = async url => {
    const b = await (await fetch(url)).blob();
    return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
  };
  delete t.builtIn;
  for (const p in t.pieces ?? {}) t.pieces[p] = await embed(t.pieces[p]);
  if (t.board?.image) t.board.image = await embed(t.board.image);
  if (t.backdrop) t.backdrop = await embed(t.backdrop);
  return JSON.stringify(t);
}
