// The server's rules for games between people: turns, clocks, results, rating points.
import test from 'node:test';
import assert from 'node:assert/strict';
import { exchange } from '../src/core/ladder.js';
import { cleanName } from '../src/core/names.js';
import { Referee, readTerms, CLAIM } from '../server/referee.js';

const A = { id: 'a', name: 'Ali', elo: 1200 }, B = { id: 'b', name: 'Vali', elo: 1290 };
/** A room with a game in it; `a` plays white. */
function game({ time = { base: 60000, inc: 2000 }, rated = false } = {}, now = 0) {
  const r = Referee.open('123456', A, { time, rated, color: 'w' }, now);
  r.join(A, now);
  r.join(B, now);
  r.begin(now);
  return r;
}
/** Plays moves one second apart, starting at `t`; returns the time of the last one. */
function play(r, moves, t = 0) {
  for (const u of moves.split(' ')) { t += 1000; assert.ok(r.move(r.chess.turn(), r.game.uci.length, u, 1000, t), u); }
  return t;
}

test('rating points: the rule and its examples', () => {
  assert.deepEqual(exchange(1280, 1190, '0-1'), { w: -15, b: 15 });          // the lower rated wins, 90 apart
  assert.deepEqual(exchange(1278, 1200, '0-1'), { w: -14, b: 14 });          // 78 apart
  assert.deepEqual(exchange(1280, 1200, '0-1'), { w: -15, b: 15 });          // from 80 on the most there is
  assert.deepEqual(exchange(1200, 1200, '1-0'), { w: 10, b: -10 });
  assert.deepEqual(exchange(1240, 1200, '1-0'), { w: 8, b: -8 });
  assert.deepEqual(exchange(1200, 1240, '1/2-1/2'), { w: 2, b: -2 });        // a draw helps the lower rated
  assert.deepEqual(exchange(1200, 1200, '1/2-1/2'), { w: 0, b: 0 });
  assert.deepEqual(exchange(1200, 1290, '*'), { w: 0, b: 0 });
  for (const result of ['1-0', '0-1', '1/2-1/2']) for (let d = 0; d <= 2000; d++) {
    const x = exchange(1000 + d, 1000, result), swapped = exchange(1000, 1000 + d, result === '1-0' ? '0-1' : result === '0-1' ? '1-0' : result);
    assert.equal(x.w + x.b, 0);
    assert.ok(Math.abs(x.w) <= 15 && (d === 0 || result !== '1/2-1/2' || x.w <= 0));
    assert.deepEqual([x.w, x.b], [swapped.b, swapped.w]);                     // no favourite colour
  }
  assert.deepEqual(exchange(105, 100, '0-1'), { w: -5, b: 5 });              // nobody falls below 100
});
test('names are one short clean line', () => {
  assert.equal(cleanName('  Ali \n\u202e Vali\u0000 '), 'Ali Vali');
  assert.equal(cleanName('x'.repeat(50)).length, 20);
  assert.equal(cleanName(null), '');
});
test('a rated game needs a clock and draws the colours', () => {
  assert.equal(readTerms({ rated: true, time: null }), null);
  assert.equal(readTerms({ rated: true, time: { base: 1, inc: 0 } }), null);
  assert.deepEqual(readTerms({ rated: true, color: 'w', time: { base: 6e5, inc: 0 } }), { time: { base: 6e5, inc: 0 }, rated: true, color: 'random' });
  assert.deepEqual(readTerms({ color: 'b' }), { time: null, rated: false, color: 'b' });
});
test('only the player to move can move, and only legally', () => {
  const r = game();
  assert.equal(r.move('b', 0, 'e7e5', 0, 1), false);
  assert.equal(r.move('w', 0, 'e2e5', 0, 1), false);
  assert.equal(r.move('w', 1, 'e2e4', 0, 1), false);              // has not seen the latest position
  assert.equal(r.move('w', 0, '<script>', 0, 1), false);
  assert.equal(r.move(null, 0, 'e2e4', 0, 1), false);             // a stranger
  assert.equal(r.move('w', 0, 'e2e4', 0, 1), true);
  assert.equal(r.move('w', 1, 'd2d4', 0, 2), false);
  assert.deepEqual(r.game.uci, ['e2e4']);
});
test('third person is refused, players may come back', () => {
  const r = game();
  assert.equal(r.join({ id: 'c', name: 'C', elo: 1 }, 5), 'taken');
  r.lost('b', 5);
  assert.equal(r.d.gone.b, 5);
  assert.equal(r.join({ ...B, elo: 9999 }, 9), null);
  assert.equal(r.d.gone.b, undefined);
  assert.equal(r.game.seats.b.elo, 1290);                         // ratings of a running game stay as they were
});
test('two players with the same name can be told apart, in a rematch too', () => {
  const r = Referee.open('123456', A, { time: null, rated: false, color: 'w' }, 0), names = () => [r.game.seats.w.name, r.game.seats.b.name];
  r.join({ ...B, name: 'ali' }, 0);
  r.begin(0);
  assert.deepEqual(names(), ['Ali', 'ali (2)']);
  r.resign('w', 1000);
  r.begin(2000);
  assert.deepEqual(names(), ['ali (2)', 'Ali']);
});
test('spectators see every move at once, but nothing that is only between the players', () => {
  const r = Referee.open('123456', A, { time: { base: 60000, inc: 2000 }, rated: true, color: 'w' }, 0);
  assert.deepEqual(r.watch(5), { t: 'watch', code: '123456', terms: r.d.terms, closed: false, game: null });       // before it begins
  r.join(B, 0);
  r.begin(0);
  const t = play(r, 'e2e4 e7e5 g1f3', 0);
  r.offer('w', t);
  r.out('b', true, t + 500);
  const { game: g } = r.watch(t + 1500);
  assert.equal(g.uci, 'e2e4 e7e5 g1f3');
  assert.deepEqual(g.left, { w: 61000, b: 58500 });
  assert.deepEqual([g.seats.b, g.out.b, g.end], [{ name: 'Vali', elo: 1290 }, [1, 1, true], null]);
  assert.deepEqual(Object.keys(g).filter(k => ['you', 'draw', 'mayOffer', 'again', 'away'].includes(k)), []);
  assert.ok(!JSON.stringify(r.watch(t)).includes('"id"'));                      // no account numbers
  r.resign('b', t + 2000);
  assert.deepEqual(r.watch(t + 3000).game.end, ['1-0', 'resign']);
});
test('nobody plays against themselves; a tired guest frees the seat, a host closes the room', () => {
  const r = Referee.open('123456', A, { time: null, rated: false, color: 'w' }, 0);
  assert.equal(r.join(A, 1, true), 'own');                        // the host followed the invitation on another device
  assert.equal(r.join(A, 1), null);
  assert.equal(r.join(B, 2, true), null);
  r.leave('b', 3);
  assert.deepEqual([r.full, r.d.closed], [false, false]);
  assert.equal(r.join({ id: 'c', name: 'C', elo: 1 }, 4, true), null);
  r.leave('a', 5);
  assert.ok(r.d.closed && r.expires <= 5);                        // nothing worth keeping
  assert.equal(game().join(A, 9, true), null);                    // back into a running game by the same link
});
test('clock: first moves are free, then time and increment count', () => {
  const r = game();
  play(r, 'e2e4 e7e5');
  assert.deepEqual(r.game.left, { w: 60000, b: 60000 });
  r.move('w', 2, 'g1f3', 5000, 7000);
  assert.equal(r.game.left.w, 57000);                             // 5 s spent, 2 s added
  r.move('b', 3, 'b8c6', 1700, 9000);
  assert.equal(r.game.left.b, 60300);                             // 2 s passed, 0.3 s of it was the network
  r.move('w', 4, 'f1c4', 0, 14000);
  assert.equal(r.game.left.w, 54500);                             // at most half a second is given back
});
test('clock: running out loses, a lone king cannot win on time', () => {
  const r = game();
  play(r, 'e2e4 e7e5');
  r.tick(62000);
  assert.ok(r.live);                                              // the last move may still be on its way
  r.tick(62500);
  assert.deepEqual(r.game.end, ['0-1', 'timeout']);
  assert.equal(r.game.left.w, 0);
  const late = game();
  play(late, 'e2e4 e7e5');
  assert.equal(late.move('w', 2, 'g1f3', 61000, 63000), false);
  assert.deepEqual(late.game.end, ['0-1', 'timeout']);
  const bare = game();
  play(bare, 'e2e4 e7e5');
  bare.chess.load('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1');
  bare.game.since = 0;
  bare.tick(1e6);
  assert.deepEqual(bare.game.end, ['1-0', 'timeout']);
  const lone = game();
  play(lone, 'e2e4 e7e5');
  lone.chess.load('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
  lone.tick(1e6);
  assert.deepEqual(lone.game.end, ['1/2-1/2', 'timeoutDraw']);
});
test('results that follow from the moves', () => {
  const mate = game();
  play(mate, 'f2f3 e7e5 g2g4 d8h4');
  assert.deepEqual(mate.game.end, ['0-1', 'checkmate']);
  assert.equal(mate.move('w', 4, 'a2a3', 0, 9e3), false);
  const again = game();
  play(again, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
  assert.deepEqual(again.game.end, ['1/2-1/2', 'repetition']);
});
test('a stored room goes on exactly where it was', () => {
  const r = game();
  play(r, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
  const back = new Referee(JSON.parse(JSON.stringify(r.d)));
  assert.equal(back.chess.fen(), r.chess.fen());
  play(back, 'f6g8', 9000);
  assert.deepEqual(back.game.end, ['1/2-1/2', 'repetition']);     // positions before the break count
});
test('draw offers', () => {
  const r = game();
  r.offer('w', 1);
  assert.equal(r.game.draw, null);                                // too early
  let t = play(r, 'e2e4 e7e5');
  r.offer('w', t);
  assert.equal(r.game.draw, 'w');
  r.refuse('w', t);
  assert.equal(r.game.draw, 'w');                                 // one's own offer cannot be refused
  t = play(r, 'g1f3', t);
  assert.equal(r.game.draw, 'w');                                 // still on the table
  t = play(r, 'b8c6', t);
  assert.equal(r.game.draw, null);                                // answered with a move
  r.offer('w', t);
  assert.equal(r.game.draw, null);                                // not again so soon
  r.offer('b', t);
  r.offer('w', t);
  assert.deepEqual(r.game.end, ['1/2-1/2', 'agreed']);
});
test('giving up, leaving, and an opponent who is gone', () => {
  const off = game();
  off.resign('w', 5);
  assert.deepEqual(off.game.end, ['*', 'aborted']);               // nobody had to move yet
  const r = game({ time: { base: 600000, inc: 0 } });
  let t = play(r, 'e2e4 e7e5');
  r.claim('w', t, t + CLAIM);
  assert.ok(r.live);                                              // White is to move: nobody waits for Black
  t = play(r, 'g1f3', t);
  r.claim('w', null, t);
  r.claim('w', t, t + CLAIM - 1);
  assert.ok(r.live);
  r.claim('w', t, t + CLAIM);
  assert.deepEqual(r.game.end, ['1-0', 'left']);
  const q = game();
  play(q, 'e2e4 e7e5');
  q.leave('a', 9000);
  assert.deepEqual(q.game.end, ['0-1', 'resign']);
  q.again('a', 9001);
  assert.equal(q.game.again.w, false);                            // the room is closed
});
test('rematch swaps the colours and uses the new ratings', () => {
  const r = game();
  play(r, 'e2e4 e7e5');
  r.resign('b', 9000);
  r.d.people[0].elo = 1215;
  r.again('w', 9001);
  assert.deepEqual(r.game.end, ['1-0', 'resign']);
  r.again('b', 9002);
  assert.equal(r.game.end, null);
  assert.deepEqual([r.game.seats.w.id, r.game.seats.b.id, r.game.seats.b.elo], ['b', 'a', 1215]);
  assert.equal(r.chess.turn(), 'w');
});
test('leaving the app is counted and shown', () => {
  const r = game();
  const t = play(r, 'e2e4 e7e5');
  r.out('b', true, t);
  r.out('b', true, t + 500);
  assert.equal(r.outSince('b'), t);
  let v = r.view('a', t + 4000, c => r.outSince(c));
  assert.deepEqual(v.game.out, { w: [0, 0, false], b: [1, 4, true] });
  assert.deepEqual(v.game.away, { w: null, b: 4 });
  r.out('b', false, t + 6000);
  r.out('b', true, t + 7000);
  r.resign('w', t + 9000);
  const e = game();
  e.out(null, true, 1);                                                       // somebody who does not play
  e.out('w', true, 1, true);                                                  // was still sending the invitation
  assert.deepEqual([e.game.out.w.n, e.outSince('w')], [0, 1]);
  e.out('w', false, 5000);
  assert.deepEqual(e.game.out.w, { n: 0, ms: 0, since: 0 });
  v = r.view('b', t + 60000, c => r.outSince(c));
  assert.deepEqual([v.game.you, v.game.out.b], ['b', [2, 8, false]]);         // stops with the game
  assert.ok(!JSON.stringify(v).includes('"id"'));                             // ids are nobody else's business
});
test('rooms are forgotten in time', () => {
  const r = Referee.open('123456', A, { time: null, rated: false, color: 'random' }, 0);
  assert.equal(r.expires, 3600000);
  assert.equal(r.deadline, null);
  assert.equal(game().expires, 24 * 3600000);
});
