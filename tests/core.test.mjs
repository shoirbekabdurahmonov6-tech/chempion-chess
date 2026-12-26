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
import { gameRating } from '../src/review/rating.js';
import { chances, LEVELS } from '../src/review/skill.js';
import { pickMove, plausible, acceptsDraw, BOTS, botOf } from '../src/engine/bots.js';
import { humanMoves } from '../src/engine/human.js';
import { nameOf } from '../src/i18n/index.js';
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
test('what a move says about its player', () => {
  const at = (curve, rating) => curve[LEVELS.indexOf(rating)], move = (uci, weak, strong, loss) => ({ uci, weak, strong, loss });
  const obvious = chances([move('a', .95, .97, 0), move('b', .04, .02, 30)], 'a', 20);
  const gem = chances([move('a', .9, .9, 9), move('b', .004, .01, 0)], 'b', 20);           // hardly anyone sees it, and it is best
  const slip = chances([move('a', .5, .8, 0), move('b', .4, .1, 25)], 'b', 20);
  assert.ok(Math.max(...obvious) - at(obvious, 900) < .3);
  assert.ok(at(gem, 3300) - at(gem, 1300) > 2);
  assert.ok(at(slip, 500) - at(slip, 2500) > 2);
  assert.ok(Math.abs(chances([move('a', 1, 1, 0)], 'a', 0)[0]) < 1e-9);

  const game = (skill, n = 20, color = 'w') => Array.from({ length: n }, () => ({ color, skill }));
  const me = { type: 'human', elo: 1200 }, flat = LEVELS.map(() => -1);
  assert.ok(Math.abs(gameRating(game(flat), 'w', me) - 1200) <= 50);                        // no evidence: the usual level
  assert.ok(gameRating(game(gem), 'w', me) > 2700);
  assert.ok(gameRating(game(slip), 'w', me) < 900);
  assert.equal(gameRating(game(gem, 20, 'b'), 'b', me), gameRating(game(gem), 'w', me));    // no favourite colour
  assert.equal(gameRating(game(gem, 4), 'w', me), null);
  assert.equal(gameRating(game(null), 'w', me), null);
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
test('bots pick human moves, corrected by the engine', () => {
  const habit = [{ uci: 'e2e4', score: 2 }, { uci: 'd2d4', score: 2 }, { uci: 'f2f3', score: 1 }, { uci: 'a2a3', score: -5 }];
  const lines = [['e2e4', 40], ['d2d4', -300], ['f2f3', 20]].map(([m, cp]) => ({ pv: [m], score: { cp } }));
  const share = (bot, lines, uci) => Array.from({ length: 400 }, () => pickMove(bot, habit, lines, 'w')).filter(m => m === uci).length / 400;
  assert.ok(Math.abs(share({ heat: 1 }, null, 'd2d4') - .42) < .12);                      // by habit alone
  assert.ok(share({ heat: .2 }, null, 'f2f3') < .05);                                      // cooler: only the common moves
  assert.ok(share({ heat: 1, spread: 30 }, lines, 'd2d4') < .02);                          // the check found a refutation
  assert.ok(share({ heat: 1, spread: 30 }, lines, 'f2f3') > .05);                          // a playable second choice stays
  assert.deepEqual(plausible(habit).map(m => m.uci), ['e2e4', 'd2d4', 'f2f3']);
  assert.equal(acceptsDraw({ cp: 300 }, 'b', 40), true);
  assert.equal(acceptsDraw({ cp: 300 }, 'w', 40), false);
});
test('a bot is known by its rating, also in games saved when bots had names', () => {
  assert.ok(BOTS.every((b, i) => !i || b.elo > BOTS[i - 1].elo));
  assert.deepEqual([1500, 1900, 'jasur', undefined].map(x => botOf(x).elo), [1500, 1800, 1000, 1000]);
  const g = game('e2e4 e7e5').toJSON();
  g.players = { w: { type: 'human', name: 'Siz', elo: 1200 }, b: { type: 'bot', name: 'Jasur', elo: 1500 } };
  assert.deepEqual([nameOf(g.players.w), nameOf(g.players.b)], ['Siz', 'Bot 1500']);
  assert.match(gameToPgn(g), /\[White "Siz"\]\s+\[Black "Bot 1500"\]/);
});
test('the networks know how people play', async () => {
  const after = uci => { const g = game(uci); return [g.startFen, ...g.moves.map(m => m.after)]; }, start = after('e2e4').slice(0, 1);
  const best = async (net, fens) => (await humanMoves(net, fens)).sort((a, b) => b.score - a.score)[0].uci;
  for (const net of new Set(BOTS.map(b => b.net).filter(Boolean))) {
    const first = (await humanMoves(net, start)).sort((a, b) => b.score - a.score);
    assert.equal(first.length, 20);
    assert.ok(['e2e4', 'd2d4'].includes(first[0].uci));
    assert.equal(await best(net, after('e2e4 d7d5 e4d5')), 'd8d5');
    assert.equal(await best(net, after('d2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3')), 'e8g8');   // castling, from Black's side
    assert.equal(await best(net, ['8/2P5/8/8/8/k7/8/K7 w - - 0 1']), 'c7c8q');                       // promotion
  }
});
