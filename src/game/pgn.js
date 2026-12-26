// PGN in and out.
import { Chess, DEFAULT_POSITION } from '../../vendor/chess.js';
import { nameOf } from '../i18n/index.js';

/** @returns a saved-game object (same shape as GameSession.toJSON) */
export function pgnToGame(text) {
  const c = new Chess();
  c.loadPgn(text.trim());
  const h = c.getHeaders(), hist = c.history({ verbose: true });
  if (!hist.length) throw new Error('empty');
  const player = side => ({ type: 'human', name: h[side] && h[side] !== '?' ? h[side] : side === 'White' ? 'Oqlar' : 'Qoralar', elo: +h[side + 'Elo'] || undefined });
  const iso = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(h.Date ?? '');
  return {
    id: Date.now(), date: (iso ? new Date(+iso[1], iso[2] - 1, +iso[3], 12) : new Date()).toISOString(), imported: true,
    players: { w: player('White'), b: player('Black') }, timeControl: null,
    startFen: h.FEN ?? DEFAULT_POSITION, uci: hist.map(m => m.lan),
    result: ['1-0', '0-1', '1/2-1/2'].includes(h.Result) ? h.Result : '*', reason: 'imported', clocks: [],
  };
}

export function gameToPgn(g) {
  const c = new Chess(g.startFen);
  const d = new Date(g.date), p2 = n => String(n).padStart(2, '0');
  c.setHeader('Event', 'Chempion Chess Uz');
  c.setHeader('Date', `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())}`);
  c.setHeader('White', nameOf(g.players.w));
  c.setHeader('Black', nameOf(g.players.b));
  c.setHeader('Result', g.result ?? '*');
  if (g.startFen !== DEFAULT_POSITION) { c.setHeader('SetUp', '1'); c.setHeader('FEN', g.startFen); }
  for (const u of g.uci) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return c.pgn({ maxWidth: 80 });
}
