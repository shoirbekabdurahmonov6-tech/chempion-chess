// Bot opponents. Every bot is plain data, so adding one means adding a row.
//  net     whose habits it has: a network that learned from players of that level (human.js)
//  heat    how freely it picks among the moves such players make: 1 = as often as they do, lower = the common ones more often
//  depth   how far it checks those moves with the engine; without it the bot trusts its first impression
//  spread  how closely it follows that check: a move that loses this many centipawns is 2.7 times less likely
// Without a net the bot is the engine itself. How the ratings were measured: ARCHITECTURE.md.
import { Chess } from '../../vendor/chess.js';
import { winFor } from '../core/eval-math.js';
import { loadOpenings, bookWeight } from '../core/openings.js';
import { humanMoves } from './human.js';

export const BOTS = [
  { id: 'umid',   name: 'Umid',     elo: 400,  piece: 'P', net: 'maia-1100', heat: 1.55 },
  { id: 'laylo',  name: 'Laylo',    elo: 700,  piece: 'P', net: 'maia-1100', heat: 1.08 },
  { id: 'bekzod', name: 'Bekzod',   elo: 1000, piece: 'N', net: 'maia-1100', heat: .73 },
  { id: 'nodira', name: 'Nodira',   elo: 1200, piece: 'N', net: 'maia-1900', heat: .78 },
  { id: 'jasur',  name: 'Jasur',    elo: 1500, piece: 'B', net: 'maia-1900', heat: .8, depth: 4, spread: 600 },
  { id: 'malika', name: 'Malika',   elo: 1800, piece: 'B', net: 'maia-1900', heat: .8, depth: 4, spread: 130 },
  { id: 'sardor', name: 'Sardor',   elo: 2100, piece: 'R', net: 'maia-1900', heat: .8, depth: 6, spread: 52 },
  { id: 'kamola', name: 'Kamola',   elo: 2400, piece: 'Q', net: 'maia-1900', heat: .8, depth: 11, spread: 40 },
  { id: 'champ',  name: 'Chempion', elo: 3000, piece: 'K', depth: 22, movetime: 1500 },
];
export const botById = id => BOTS.find(b => b.id === id) ?? BOTS[2];

const value = s => ('mate' in s ? Math.sign(s.mate || 1) * (3000 - Math.min(20, Math.abs(s.mate)) * 10) : Math.max(-2000, Math.min(2000, s.cp)));

/** The moves worth checking: those a player like this makes at least once in 200 times. */
export function plausible(moves, heat = 1, most = 12) {
  const sorted = [...moves].sort((a, b) => b.score - a.score), top = sorted[0].score;
  const weight = m => Math.exp((m.score - top) / Math.max(1, heat)), sum = sorted.reduce((n, m) => n + weight(m), 0);
  return sorted.slice(0, most).filter(m => m === sorted[0] || weight(m) / sum >= .005);
}
/** Chooses the way this bot would: by habit, corrected by what the check says. Pure, so it can be tested. */
export function pickMove(bot, moves, lines, turn, rnd = Math.random) {
  let list = moves.map(m => ({ uci: m.uci, w: m.score / bot.heat }));
  if (lines?.length) {
    const seen = new Map(lines.map(l => [l.pv[0], value(l.score) * (turn === 'w' ? 1 : -1)])), best = Math.max(...seen.values());
    list = list.filter(m => seen.has(m.uci)).map(m => ({ uci: m.uci, w: m.w - (best - seen.get(m.uci)) / bot.spread }));
  }
  const top = Math.max(...list.map(m => m.w));
  for (const m of list) m.w = Math.exp(m.w - top);
  let r = rnd() * list.reduce((n, m) => n + m.w, 0);
  return (list.find(m => (r -= m.w) <= 0) ?? list[0]).uci;
}

const BOOK_PLIES = 8;
/** Sound opening moves, so that the engine's games start naturally and differ from each other. */
async function bookMove(engine, session) {
  if (session.moves.length >= BOOK_PLIES) return null;
  await loadOpenings();
  const book = new Map(new Chess(session.fen).moves({ verbose: true }).map(m => [m.lan, bookWeight(m.after)]).filter(([, w]) => w));
  if (!book.size) return null;
  const { lines } = await engine.analyse({ fen: session.fen, turn: session.turn, depth: 8, multipv: 12 });
  const good = lines.filter(l => book.has(l.pv[0]) && Math.abs(value(l.score) - value(lines[0].score)) <= 40).map(l => [l.pv[0], book.get(l.pv[0])]);
  let r = Math.random() * good.reduce((n, [, w]) => n + w, 0);
  return good.find(([, w]) => (r -= w) <= 0)?.[0] ?? null;
}

export async function botMove(engine, bot, session) {
  const position = { fen: session.startFen, moves: session.uciMoves(), turn: session.turn, depth: bot.depth, movetime: bot.movetime };
  if (!bot.net) return await bookMove(engine, session) ?? (await engine.analyse(position)).best;
  const fens = Array.from({ length: session.moves.length + 1 }, (_, ply) => session.fenAt(ply));
  let moves;
  try { moves = await humanMoves(bot.net, fens); } catch (e) {
    console.warn('no network, playing on without habits', e);
    const { lines, aborted } = await engine.analyse({ ...position, depth: bot.depth ?? 2, multipv: 12 });
    return aborted ? null : pickMove({ heat: 1, spread: bot.spread ?? 200 }, lines.map(l => ({ uci: l.pv[0], score: 0 })), lines, session.turn);
  }
  const checked = plausible(moves, bot.heat);
  if (!bot.depth || checked.length === 1) return pickMove(bot, moves, null, session.turn);
  const { lines, aborted } = await engine.analyse({ ...position, only: checked.map(m => m.uci), multipv: checked.length });
  return aborted ? null : pickMove(bot, moves, lines, session.turn);
}

/** Would this side take a draw now? */
export function acceptsDraw(score, color, ply) {
  if (!score || ply < 20) return false;
  return winFor(score, color) < 47;
}
