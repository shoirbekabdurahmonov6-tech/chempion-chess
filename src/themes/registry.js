// Knows every theme (built-in and imported) and puts one on screen.
import { db } from '../storage/db.js';
import { PIECES, UI_COLORS, BOARD_COLORS } from './format.js';

export const BUILT_IN = ['camo', 'classic', 'slate'];
const root = new URL('../../themes/', import.meta.url);
const cache = new Map();          // id -> theme with ready-to-use image URLs

const kebab = s => s.replace(/[A-Z]/g, c => '-' + c.toLowerCase());

function blobUrl(img) {
  let blob;
  if (img.startsWith('data:')) {
    const i = img.indexOf(','), head = img.slice(5, i), type = head.split(';')[0], raw = img.slice(i + 1);
    blob = new Blob([head.includes('base64') ? Uint8Array.from(atob(raw), c => c.charCodeAt(0)) : decodeURIComponent(raw)], { type });
  } else blob = new Blob([img], { type: 'image/svg+xml' });
  return URL.createObjectURL(blob);
}
function resolve(theme, url, builtIn) {
  const t = { ...theme, builtIn };
  if (t.pieces) t.pieces = Object.fromEntries(PIECES.map(p => [p, url(t.pieces[p])]));
  if (t.board?.image) t.board = { ...t.board, image: url(t.board.image) };
  if (t.backdrop) t.backdrop = url(t.backdrop);
  cache.set(t.id, t);
  return t;
}

export async function getTheme(id) {
  if (cache.has(id)) return cache.get(id);
  if (BUILT_IN.includes(id)) {
    const dir = new URL(id + '/', root);
    const t = await (await fetch(new URL('theme.json', dir))).json();
    return resolve(t, f => new URL(f, dir).href, true);
  }
  const saved = await db.get('themes', id);
  return saved ? resolve(saved, blobUrl, false) : null;
}
export async function listThemes() {
  const mine = await db.all('themes');
  return (await Promise.all([...BUILT_IN, ...mine.map(t => t.id)].map(getTheme))).filter(Boolean);
}
export async function addTheme(theme) {
  dropCache(theme.id);
  const kept = await db.put('themes', theme);
  return { theme: resolve(theme, blobUrl, false), kept };
}
export async function removeTheme(id) { dropCache(id); await db.remove('themes', id); }
function dropCache(id) {
  const t = cache.get(id);
  if (!t) return;
  for (const u of [...Object.values(t.pieces ?? {}), t.board?.image, t.backdrop]) if (u?.startsWith('blob:')) URL.revokeObjectURL(u);
  cache.delete(id);
}

/** Applies a board+interface theme and a piece set (they may come from different themes). */
export async function applyTheme(themeId, piecesId) {
  let look = await getTheme(themeId).catch(() => null);
  if (!look?.board) look = await getTheme(BUILT_IN[0]);
  let set = (piecesId && await getTheme(piecesId).catch(() => null)) || look;
  if (!set.pieces) set = await getTheme(BUILT_IN[0]);

  const st = document.documentElement.style;
  for (const k of UI_COLORS) look.ui?.[k] ? st.setProperty('--' + kebab(k), look.ui[k]) : st.removeProperty('--' + kebab(k));
  for (const k of BOARD_COLORS) look.board[k] ? st.setProperty('--b-' + k, look.board[k]) : st.removeProperty('--b-' + k);
  look.board.image ? st.setProperty('--b-image', `url("${look.board.image}")`) : st.removeProperty('--b-image');
  look.backdrop ? st.setProperty('--backdrop', `url("${look.backdrop}")`) : st.removeProperty('--backdrop');
  document.documentElement.dataset.frame = look.frame ?? 'plain';
  if (look.ui?.bg) document.querySelector('meta[name=theme-color]')?.setAttribute('content', look.ui.bg);

  let sheet = document.getElementById('piece-css');
  if (!sheet) document.head.append(sheet = Object.assign(document.createElement('style'), { id: 'piece-css' }));
  sheet.textContent = PIECES.map(p => `.pc.${p}{background-image:url("${set.pieces[p]}")}`).join('\n');
  return { look, set };
}
