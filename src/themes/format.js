// The theme file format: one JSON object. See docs in THEMES.md.
// A theme may hold pieces, a board, or both.
export const FORMAT = 'chempion-theme', VERSION = 1;
export const PIECES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
export const UI_COLORS = ['bg', 'ink', 'muted', 'line', 'panel', 'inset', 'btn', 'btnInk', 'accent', 'accentInk', 'frame', 'frameEdge', 'coord', 'clock', 'clockInk'];
export const BOARD_COLORS = ['light', 'dark', 'grid', 'last', 'select', 'dot', 'premove'];
export const FRAMES = ['plain', 'rivets', 'corners', 'wood'];
const MAX = 12 * 1024 * 1024;

export class ThemeError extends Error { constructor(code, vars) { super(code); this.code = code; this.vars = vars; } }

const isColor = v => typeof v === 'string' && v.length < 60 && CSS.supports('color', v);
const isImage = v => typeof v === 'string' && (/^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/.test(v) || /^\s*<svg[\s>]/.test(v));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
const pick = (obj, keys) => Object.fromEntries(keys.filter(k => isColor(obj?.[k])).map(k => [k, obj[k]]));

/** Parses and cleans an imported theme file. Unknown or unsafe fields are dropped. */
export function parseTheme(text) {
  if (text.length > MAX) throw new ThemeError('big');
  let t;
  try { t = JSON.parse(text); } catch { throw new ThemeError('json'); }
  if (t?.format !== FORMAT) throw new ThemeError('format');
  if (!(t.version <= VERSION)) throw new ThemeError('version');
  const name = String(t.name || 'Dizayn').slice(0, 60);
  const out = { format: FORMAT, version: VERSION, id: 'my-' + (slug(t.id || name) || 'theme'), name, author: String(t.author ?? '').slice(0, 60) };
  if (t.pieces) {
    const missing = PIECES.filter(p => !t.pieces[p]);
    if (missing.length) throw new ThemeError('pieces', { list: missing.join(', ') });
    out.pieces = {};
    for (const p of PIECES) { if (!isImage(t.pieces[p])) throw new ThemeError('image', { key: p }); out.pieces[p] = t.pieces[p]; }
  }
  if (t.board) {
    out.board = pick(t.board, BOARD_COLORS);
    if (t.board.image) { if (!isImage(t.board.image)) throw new ThemeError('image', { key: 'board' }); out.board.image = t.board.image; }
    if (!out.board.image && !(out.board.light && out.board.dark)) delete out.board;
  }
  if (out.board) {
    out.ui = pick(t.ui, UI_COLORS);
    if (FRAMES.includes(t.frame)) out.frame = t.frame;
    if (t.backdrop) { if (!isImage(t.backdrop)) throw new ThemeError('image', { key: 'backdrop' }); out.backdrop = t.backdrop; }
  }
  if (!out.pieces && !out.board) throw new ThemeError('empty');
  return out;
}
