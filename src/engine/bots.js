// Bot opponents. Every bot is plain data, so adding one means adding a row.
//  depth/movetime  how far it looks         lines  how many candidate moves it weighs
//  spread          how often it picks a weaker candidate (centipawns; 0 = always the best)
//  slip            chance of a careless random move
// Ratings are estimates, measured by matches against Stockfish skill levels (see ARCHITECTURE.md).
import { Chess } from '../../vendor/chess.js';
import { winFor } from '../core/eval-math.js';
import { loadOpenings, bookWeight } from '../core/openings.js';

export const BOTS = [
  { id: 'umid',   name: 'Umid',     elo: 400,  piece: 'P', depth: 1,  lines: 40, spread: 190, slip: .22 },
  { id: 'laylo',  name: 'Laylo',    elo: 700,  piece: 'P', depth: 2,  lines: 40, spread: 130, slip: .11 },
  { id: 'bekzod', name: 'Bekzod',   elo: 1000, piece: 'N', depth: 2,  lines: 40, spread: 85,  slip: .06 },
  { id: 'nodira', name: 'Nodira',   elo: 1300, piece: 'N', depth: 3,  lines: 24, spread: 95,  slip: .05 },
  { id: 'jasur',  name: 'Jasur',    elo: 1600, piece: 'B', depth: 4,  lines: 20, spread: 74,  slip: .03 },
  { id: 'malika', name: 'Malika',   elo: 1900, piece: 'B', depth: 6,  lines: 14, spread: 46,  slip: .005 },
  { id: 'sardor', name: 'Sardor',   elo: 2200, piece: 'R', depth: 8,  lines: 6,  spread: 30,  slip: 0 },
  { id: 'kamola', name: 'Kamola',   elo: 2500, piece: 'Q', depth: 10, lines: 4,  spread: 14,  slip: 0 },
  { id: 'champ',  name: 'Chempion', elo: 3000, piece: 'K', depth: 22, lines: 1,  spread: 0,   slip: 0, movetime: 1500 },
];
export const botById = id => BOTS.find(b => b.id === id) ?? BOTS[2];

const value = s => ('mate' in s ? Math.sign(s.mate || 1) * (3000 - Math.min(20, Math.abs(s.mate)) * 10) : Math.max(-2000, Math.min(2000, s.cp)));

/** Chooses among engine lines the way this bot would. Pure, so it can be tested. */
export function pickMove(bot, lines, turn, rnd = Math.random) {
  const list = lines.map(l => ({ uci: l.pv[0], v: value(l.score) * (turn === 'w' ? 1 : -1) }));
  if (bot.slip && rnd() < bot.slip) return list[Math.floor(rnd() * list.length)].uci;
  if (!bot.spread) return list[0].uci;
  const top = Math.max(...list.map(m => m.v));
  const weights = list.map(m => Math.exp(-(top - m.v) / bot.spread));
  let r = rnd() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) if ((r -= weights[i]) <= 0) return list[i].uci;
  return list[0].uci;
}

const BOOK_PLIES = 8;
/** Sound opening moves, so that games start naturally and differ from each other. */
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
  const book = await bookMove(engine, session);
  if (book) return book;
  const res = await engine.analyse({
    fen: session.startFen, moves: session.uciMoves(), turn: session.turn,
    depth: bot.depth, movetime: bot.movetime, multipv: bot.lines,
  });
  if (res.aborted || !res.lines.length) return res.aborted ? null : res.best;
  return pickMove(bot, res.lines, session.turn);
}

/** Would this side take a draw now? */
export function acceptsDraw(score, color, ply) {
  if (!score || ply < 20) return false;
  return winFor(score, color) < 47;
}
