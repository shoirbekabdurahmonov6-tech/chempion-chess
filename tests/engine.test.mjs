// Uses the real engine: a known game must get the expected review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine/uci.js';
import { GameSession } from '../src/game/session.js';
import { pgnToGame } from '../src/game/pgn.js';
import { evaluateGame, buildReport, keyMoments } from '../src/review/analyze.js';
import { explain } from '../src/review/coach.js';
import { BAD } from '../src/review/classify.js';
import { nodeWorker } from './helpers.mjs';

test('Opera Game review finds the famous sacrifices', async () => {
  const engines = [new Engine(nodeWorker), new Engine(nodeWorker)];
  const g = GameSession.fromJSON(pgnToGame('1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8# 1-0'));
  const r = await buildReport(g, await evaluateGame(g, engines, { level: 'fast' }));
  const kind = san => r.moves[g.moves.findIndex(m => m.san === san)].kind;
  assert.equal(kind('Qb8+'), 'brilliant');
  assert.equal(kind('e4'), 'book');
  assert.equal(kind('Nxb8'), 'forced');
  assert.ok(BAD.has(kind('cxb5')), kind('cxb5'));
  assert.ok(r.accuracy.w > r.accuracy.b);
  assert.match(r.opening.name, /Philidor/);
  assert.ok(keyMoments(r).length >= 3);
  assert.match(explain(g.moves.at(-1), r.moves.at(-1)), /Mot!/);
});
test('a finished position cannot freeze the engine', async () => {
  const e = new Engine(nodeWorker);
  const mate = await e.analyse({ fen: 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3', turn: 'w', depth: 8, movetime: -9000 });
  assert.equal(mate.aborted, true);
  assert.equal((await e.analyse({ fen: '7k/8/8/8/8/8/8/K6R w - - 0 1', turn: 'w', depth: 6 })).aborted, false);
});
test.after(() => setTimeout(() => process.exit(), 100));
