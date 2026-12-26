// Uses the real engine: a known game must get the expected review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, ANALYST, PLAYER } from '../src/engine/uci.js';
import { GameSession } from '../src/game/session.js';
import { pgnToGame } from '../src/game/pgn.js';
import { evaluateGame, buildReport, keyMoments } from '../src/review/analyze.js';
import { explain, lineToSan } from '../src/review/coach.js';
import { LiveReview } from '../src/review/live.js';
import { evaluate, search, mirrorFen, scoreOf } from '../src/engine/evaluate.js';
import { BAD } from '../src/review/classify.js';
import { BOTS, botMove } from '../src/engine/bots.js';
import { nodeWorker } from './helpers.mjs';

test('Opera Game review finds the famous sacrifices', async () => {
  const engines = [new Engine(ANALYST, nodeWorker), new Engine(ANALYST, nodeWorker)];
  const g = GameSession.fromJSON(pgnToGame('1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0'));
  const r = await buildReport(g, await evaluateGame(g, engines, { level: 'fast' }));
  const kind = san => r.moves[g.moves.findIndex(m => m.san === san)].kind;
  assert.equal(kind('Qb8+'), 'brilliant');
  assert.equal(kind('e4'), 'book');
  assert.equal(kind('Nxb8'), 'forced');
  assert.ok(BAD.has(kind('b5')), kind('b5'));
  assert.ok(r.accuracy.w > r.accuracy.b);
  assert.match(r.opening.name, /Philidor/);
  assert.ok(keyMoments(r).length >= 3);
  assert.match(explain(g.moves.at(-1), r.moves.at(-1)), /Mot!/);
});
test('a quick win over a weak bot does not make a master', async () => {
  const g = GameSession.fromJSON(pgnToGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 Nd4 4. Nxd4 exd4 5. O-O Qh4 6. c3 c5 7. cxd4 Qf6 8. d5 g5 9. e5 Qe6 10. dxe6 Rb8 11. exf7+ Kd8 12. fxg8=Q d5 13. Qxd5+ Kc7 14. d4 h6 15. dxc5 Be7 16. Nc3 Rg8 17. e6 Bxe6 18. Qxe6 Rbf8 *'));
  g.players = { w: { type: 'human', name: 'A', elo: 1200 }, b: { type: 'bot', elo: 400 } };
  const { rating, phase } = await buildReport(g, await evaluateGame(g, [new Engine(ANALYST, nodeWorker)], { level: 'fast' }));
  assert.ok(rating.w >= 1100 && rating.w <= 1700, `human ${rating.w}`);
  assert.ok(rating.b >= 100 && rating.b <= 600, `bot ${rating.b}`);
  assert.deepEqual(phase.middle, { w: null, b: null });     // the game was decided long before
});
test('moves that hardly anyone finds make a high game rating', async () => {
  const g = GameSession.fromJSON(pgnToGame('1. e4 e6 2. Nc3 d5 3. d4 Nf6 4. e5 Nfd7 5. f4 c5 6. Nf3 a6 7. Ne2 Be7 8. c3 O-O 9. Ng3 Nc6 10. h4 f6 11. Bd3 cxd4 12. Ng5 fxg5 13. Bxh7+ Kxh7 14. hxg5+ Kg8 15. Rh8+ Kxh8 16. Qh5+ Kg8 17. g6 Nf6 18. exf6 Rxf6 19. Qh7+ Kf8 20. Qh8# 1-0'));
  const steps = [];
  const { rating, moves } = await buildReport(g, await evaluateGame(g, [new Engine(ANALYST, nodeWorker)], { level: 'fast', onProgress: p => steps.push(p) }));
  assert.ok(rating.w >= 2300, `White ${rating.w}`);             // an engine chose these moves
  assert.ok(rating.b <= 1900, `Black ${rating.b}`);
  assert.equal(moves.findIndex(m => m.skill), 11);              // theory says nothing about a player
  assert.ok(steps.every((p, i) => !i || p > steps[i - 1]) && Math.abs(steps.at(-1) - 1) < 1e-9);
});
test('every bot answers with a legal move, even when its network cannot load', async () => {
  const engine = new Engine(PLAYER, nodeWorker);
  const g = GameSession.fromJSON(pgnToGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 *'));
  const legal = g.chess.moves({ verbose: true }).map(m => m.lan);
  for (const bot of [...BOTS, { ...BOTS[0], net: 'missing' }, { ...BOTS[7], net: 'missing' }]) {
    assert.ok(legal.includes(await botMove(engine, bot, g)), `${bot.elo} ${bot.net}`);
  }
});
test('a finished position cannot freeze the engine', async () => {
  const e = new Engine(PLAYER, nodeWorker);
  const mate = await e.analyse({ fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', turn: 'w', depth: 8, movetime: -9000 });
  assert.equal(mate.aborted, true);
  assert.equal((await e.analyse({ fen: '7k/8/8/8/8/8/8/K6R w - - 0 1', turn: 'w', depth: 6 })).aborted, false);
});
test('evaluation is fair: same answer every time, and no favourite colour', async () => {
  const a = new Engine(ANALYST, nodeWorker), b = new Engine(ANALYST, nodeWorker), limits = { nodes: 60e3, multipv: 2, fresh: true };
  const at = startFen => new GameSession({ players: { w: {}, b: {} }, startFen });
  const line = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3'.split(' '), g = at(), m = at(mirrorFen(g.startFen));
  for (const u of line) { g.move({ from: u.slice(0, 2), to: u.slice(2, 4) }); m.move({ from: u[0] + (9 - u[1]), to: u[2] + (9 - u[3]) }); }
  const first = await search(a, g, 8, limits);
  for (const ply of [0, 3, 6, 8]) {
    const x = await search(a, g, ply, limits), y = await search(b, m, ply, limits);
    assert.deepEqual(x.lines.map(l => l.score.cp), y.lines.map(l => -l.score.cp || 0), `ply ${ply}`);
  }
  assert.deepEqual(await search(b, g, 8, limits), first);          // another worker, after other work
  const start = await evaluate(a, g, 0, { level: 'fast' });
  assert.deepEqual(scoreOf(start), { cp: 0 });
  assert.ok(Math.abs(start.lines[0].score.cp) < 60);
});
test('live analysis gives the same verdicts as Game Review', async () => {
  const uci = 'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 f6e4'.split(' ');
  const silent = { stop() {}, quit() {}, analyse: async () => ({}) };          // the engine that looks deeper has its own test below
  const live = new LiveReview(new Engine(ANALYST, nodeWorker), silent), g = new GameSession({ players: { w: {}, b: {} } }), single = [];
  live.on('move', x => single.push(x.entry.kind));
  const next = () => new Promise((ok, no) => { const off = live.on('report', r => { off(); ok(r); }); live.on('fail', no); });
  let report;
  for (const u of uci) {
    g.move({ from: u.slice(0, 2), to: u.slice(2, 4) });
    const wait = next();
    live.follow(g, g.moves.length, 'fast');
    report = await wait;
  }
  live.stop();
  const review = await buildReport(g, await evaluateGame(g, [new Engine(ANALYST, nodeWorker)], { level: 'fast' }));
  assert.deepEqual(report.moves.map(m => m.kind), review.moves.map(m => m.kind));
  assert.deepEqual(report.accuracy, review.accuracy);
  assert.equal(report.moves.at(-1).kind, 'blunder');
  assert.equal(single.at(-1), 'blunder');
  assert.match(lineToSan(g.fen, report.moves.at(-1).reply), /^8\. Bxf7\+ Ke7 9\. /);
});
test('a mark that a far longer look contradicts is corrected, and nobody is blamed for what was so before', async () => {
  const g = new GameSession({ players: { w: {}, b: {} } });
  for (const u of 'a2a4 h7h5 h2h4 a7a5 a1a3 h8h6'.split(' ')) g.move({ from: u.slice(0, 2), to: u.slice(2, 4) });
  const pv = ['b1c3'], look = (cp, depth) => ({ depth, lines: [{ score: { cp }, pv, depth }] }), wait = ms => new Promise(r => setTimeout(r, ms));
  // Made-up engines; scores are White's. Black has just moved. `quick` and `long` say what each kind of search finds before and after that move.
  const kinds = async (level, quick, long, now) => {
    const marker = { stop() {}, analyse: async ({ moves, nodes }) => {
      const cp = moves.length < 5 ? 0 : (nodes > 1e6 ? long : quick)[moves.length - 5];
      return look(moves.length % 2 ? -cp : cp, 14);                          // it always sees the side to move as White
    } };
    const thinker = { stop() {}, quit() {}, analyse: async ({ onInfo }) => {
      await wait(30);
      onInfo({ ...look(now, 9), nodes: 1e4 });                               // not long enough to say anything
      await wait(30);
      onInfo({ ...look(now, 24), nodes: 5e7 });
    } };
    const live = new LiveReview(marker, thinker), seen = [], note = kind => seen.at(-1) !== kind && seen.push(kind);
    live.on('move', x => note(x.entry.kind));
    live.on('report', r => note(r.moves.at(-1).kind));
    live.follow(g, 6, level);
    await wait(250);
    live.stop();
    return seen;
  };
  // Each case has its own level, so that they share no memory.
  assert.deepEqual(await kinds('normal', [0, 180], [0, 170], 170), ['mistake']);                 // much the same: nothing changes
  assert.deepEqual(await kinds('deep', [0, 180], [0, 5], 5), ['mistake', 'excellent']);
  assert.equal(scoreOf(await evaluate(null, g, 6, { level: 'deep' })).cp, 5);                   // Game Review will say the same
  g.undo(1); g.move({ from: 'g7', to: 'g6' });
  assert.deepEqual(await kinds('normal', [0, 0], [180, 180], 180), ['excellent']);              // it was lost already
  g.undo(1); g.move({ from: 'f7', to: 'f6' });
  assert.deepEqual(await kinds('normal', [0, 0], [180, 180], 180), ['excellent']);              // and this time that was known before the move
});
test('the shown move is marked before the deep search takes the cores, and the depth never falls back', async () => {
  const g = new GameSession({ players: { w: {}, b: {} } }), log = [], depths = [], wait = ms => new Promise(r => setTimeout(r, ms));
  for (const u of ['b2b3', 'g7g6']) g.move({ from: u.slice(0, 2), to: u.slice(2, 4) });
  const look = depth => ({ depth, nodes: 1e4, lines: [{ score: { cp: 0 }, pv: ['b1c3'], depth }] });
  const marker = { stop() {}, analyse: async () => { log.push('search'); await wait(20); log.push('found'); return look(14); } };
  const thinker = { stop() {}, quit() {}, analyse: async ({ onInfo }) => { log.push('deep'); for (const d of [1, 9, 14, 20]) onInfo(look(d)); } };
  const live = new LiveReview(marker, thinker);
  live.on('lines', x => depths.push(x.depth));
  live.follow(g, 2, 'fast');
  await wait(200);
  live.stop();
  assert.deepEqual(log.slice(0, 5), ['search', 'found', 'search', 'found', 'deep']);
  assert.equal(log.filter(x => x === 'deep').length, 1);
  assert.deepEqual(depths, [14, 14, 20]);
});
test('a deep search gives a first mark on the way, and its end decides', async () => {
  const g = new GameSession({ players: { w: {}, b: {} } }), seen = [], wait = ms => new Promise(r => setTimeout(r, ms));
  g.move({ from: 'a2', to: 'a3' });
  const look = (cp, depth, nodes) => ({ depth, nodes, lines: [{ score: { cp }, pv: ['b1c3'], depth }] });
  const marker = { stop() {}, analyse: async ({ moves, onInfo }) => {
    if (moves.length < 2) return look(0, 18);
    onInfo(look(400, 9, 1e4));                                             // too early to say
    await wait(10); onInfo(look(180, 15, 25e4));
    await wait(10); onInfo(look(300, 17, 5e5));                            // one early mark is enough
    await wait(10); return look(0, 18);
  } };
  const live = new LiveReview(marker, { stop() {}, quit() {}, analyse: async () => ({}) });
  live.follow(g, 1, 'deep');                                                // as in a game: the position before is known
  await wait(100);
  live.on('move', x => seen.push([x.entry.kind, !!x.entry.draft]));
  g.move({ from: 'g7', to: 'g5' });
  live.follow(g, 2, 'deep');
  await wait(200);
  live.stop();
  assert.deepEqual(seen, [['mistake', true], ['excellent', false]]);
});
test.after(() => setTimeout(() => process.exit(), 100));
