// npm test. Fast checks of everything that has no screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from '../src/game/session.js';
import { pgnToGame, gameToPgn } from '../src/game/pgn.js';
import { premoveTargets, applyPremoves } from '../src/core/premove.js';
import { parsePlacement, materialDiff, lostPieces } from '../src/core/board-map.js';
import { winPercent, gameAccuracy, moveAccuracy, formatScore } from '../src/core/eval-math.js';
import { formatClock } from '../src/core/clock.js';
import { loadOpenings, openingOf } from '../src/core/openings.js';
import { sacrificeValue, exchangeGain } from '../src/review/classify.js';
import { gameRating, lossCounts } from '../src/review/rating.js';
import { pickMove, acceptsDraw, BOTS } from '../src/engine/bots.js';
import { Chess } from '../vendor/chess.js';

const players = { w: { type: 'human', name: 'A' }, b: { type: 'human', name: 'B' } };
const game = (moves, startFen) => { const g = new GameSession({ players, startFen }); for (const u of moves.split(' ')) assert.ok(g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }), u); return g; };

test('checkmate ends the game', () => {
  const g = game('f2f3 e7e5 g2g4 d8h4');
  assert.deepEqual([g.result, g.reason], ['0-1', 'checkmate']);
  assert.equal(g.move({ from: 'a2', to: 'a3' }), null);
});
test('illegal move is refused and changes nothing', () => {
  const g = game('e2e4');
  assert.equal(g.move({ from: 'e7', to: 'e4' }), null);
  assert.equal(g.moves.length, 1);
});
test('threefold repetition and stalemate are draws', () => {
  assert.equal(game('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8').reason, 'repetition');
  assert.equal(game('f7g6', '7k/5Q2/8/8/8/8/8/K7 w - - 0 1').reason, 'stalemate');
});
test('save and load keep the game', () => {
  const g = game('e2e4 d7d5 e4d5 d8d5'), back = GameSession.fromJSON(JSON.parse(JSON.stringify(g)));
  assert.equal(back.fen, g.fen);
  assert.deepEqual(back.uciMoves(), g.uciMoves());
});
test('premove queue plays legal moves and drops impossible ones', () => {
  const g = game('e2e4');
  g.addPremove({ from: 'g1', to: 'f3' });
  g.addPremove({ from: 'f1', to: 'c4' });
  assert.equal(g.virtualBoard.get('c4'), 'wB');
  g.move({ from: 'e7', to: 'e5' });
  assert.equal(g.playPremove().san, 'Nf3');
  g.move({ from: 'g7', to: 'g6' });
  assert.equal(g.playPremove().san, 'Bc4');
  g.addPremove({ from: 'e4', to: 'd5' });          // needs a capture
  g.addPremove({ from: 'd2', to: 'd4' });
  g.move({ from: 'a7', to: 'a6' });
  assert.equal(g.playPremove(), null);
  assert.equal(g.premoves.length, 0);
});
test('premove geometry ignores blockers and allows castling', () => {
  const start = parsePlacement(new Chess().fen());
  assert.ok(premoveTargets(start, 'a1').includes('a8'));
  assert.deepEqual(premoveTargets(start, 'e2').sort(), ['d3', 'e3', 'e4', 'f3']);
  assert.ok(premoveTargets(start, 'e1').includes('g1'));
  assert.equal(applyPremoves(start, [{ from: 'e1', to: 'g1' }]).get('f1'), 'wR');
});
test('lost pieces: a taken promoted queen counts as a pawn', () => {
  const g = game('a7a8q b8a8', '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.deepEqual(lostPieces(g.moves), { w: ['P'], b: [] });
  assert.equal(materialDiff(parsePlacement(g.fen)), -5);
});
test('evaluation maths', () => {
  assert.equal(winPercent({ cp: 0 }), 50);
  assert.equal(winPercent({ mate: -3 }), 0);
  assert.ok(Math.abs(winPercent({ cp: 100 }) - 59.1) < .1);
  assert.equal(moveAccuracy(0), 100);
  assert.ok(moveAccuracy(20) < moveAccuracy(5));
  const a = gameAccuracy([50, 50, 80, 80, 80], [0, 30, 0, 0]);
  assert.equal(a.w, 100);
  assert.ok(a.b < 80);
  assert.equal(formatScore({ cp: -130 }), '-1.3');
  assert.equal(formatScore({ mate: -2 }), '-M2');
});
test('accuracy never passes 100', () => { for (let n = 2; n < 90; n++) assert.ok(gameAccuracy(Array(n + 1).fill(53.37), Array(n).fill(0)).w <= 100); });
test('game rating', () => {
  // Moves of one side, given as pawns lost, from an even position.
  const side = (losses, color = 'w', from = 0) => losses.map(x => { const s = color === 'w' ? 1 : -1; return { color, kind: 'good', before: { cp: s * from }, score: { cp: s * (from - x * 100) } }; });
  const me = { type: 'human', elo: 1200 }, bot = { type: 'bot', elo: 400 };
  const clean = Array(25).fill(0), usual = [...Array(14).fill(0), .3, .3, .3, .3, .8, .8, .8, 1.500, 1.500, 1.500, 3, 3, 5], awful = [...Array(6).fill(0), .8, .8, 1.500, 1.500, 1.500, 3, 3, 3, 3, 5, 5, 5, 9, 9];
  const [a, b, c] = [clean, usual, awful].map(x => gameRating(side(x), 'w', me));
  assert.ok(a > 1500 && a < 2300, `clean ${a}`);
  assert.ok(Math.abs(b - 1200) <= 200, `usual ${b}`);
  assert.ok(c < 900, `awful ${c}`);
  assert.equal(gameRating(side(usual, 'b'), 'b', me), b);                       // no favourite colour
  assert.ok(gameRating(side(Array(8).fill(0)), 'w', me) < 1500);                // a short clean game proves little
  assert.equal(gameRating(side([0, 0, 0]), 'w', me), null);
  assert.ok(gameRating(side(awful), 'w', bot) < 500);
  assert.deepEqual(lossCounts(side([0, 0, 9], 'w', 1300), 'w'), [0, 0, 0, 0, 0, 0, 0]);   // decided positions say nothing
  assert.deepEqual(lossCounts(side([0, .3, 9]), 'w'), [1, 1, 0, 0, 0, 0, 1]);
});
test('clock format', () => { assert.equal(formatClock(600000), '10:00'); assert.equal(formatClock(3725000), '1:02:05'); assert.equal(formatClock(9400), '00:09.4'); });
test('openings are named', async () => {
  await loadOpenings();
  assert.equal(openingOf(game('e2e4 c7c5').moves).name, 'Sicilian Defense');
});
test('PGN in and out', () => {
  const g = pgnToGame('[White "X"]\n[Black "Y"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
  assert.equal(g.uci.length, 7);
  assert.match(gameToPgn(g), /4\. Qxf7# 1-0/);
  assert.throws(() => pgnToGame('salom'));
});
test('sacrifice detection', () => {
  const morphy = game('b3b8 d7b8', '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 1').moves[0];
  assert.ok(sacrificeValue(morphy).value >= 8);
  assert.equal(sacrificeValue(game('e2e4').moves[0]).value, 0);
  assert.equal(exchangeGain(new Chess('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1'), 'd5'), 1);
});
test('bots choose among engine lines', () => {
  const lines = [{ pv: ['e2e4'], score: { cp: 40 } }, { pv: ['a2a3'], score: { cp: -300 } }];
  assert.equal(pickMove(BOTS.at(-1), lines, 'w'), 'e2e4');
  const weak = Array.from({ length: 300 }, () => pickMove(BOTS[0], lines, 'w'));
  assert.ok(weak.includes('a2a3') && weak.filter(m => m === 'e2e4').length > 150);
  assert.equal(acceptsDraw({ cp: 300 }, 'b', 40), true);
  assert.equal(acceptsDraw({ cp: 300 }, 'w', 40), false);
});
