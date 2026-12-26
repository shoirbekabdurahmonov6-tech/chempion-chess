// The devices' ends of an online game (net/room.js, net/watch.js) against the real referee, with a made-up network between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/net/room.js';
import { Watch } from '../src/net/watch.js';
import { GameSession } from '../src/game/session.js';
import { Referee } from '../server/referee.js';
import { HERE } from '../src/net/config.js';

const PEOPLE = { a: { id: 'a', name: 'Ali', elo: 1200 }, b: { id: 'b', name: 'Vali', elo: 1290 } };
const until = async (f, what) => { for (let i = 0; i < 400; i++) { if (f()) return; await new Promise(r => setTimeout(r, 5)); } assert.fail('timeout: ' + (what ?? f)); };

/** What server/room.js does, in memory. The token is the player's id; `net.down` cuts the lines. */
function network(terms = { time: { base: 60000, inc: 0 }, rated: true, color: 'w' }) {
  const ref = Referee.open('123456', PEOPLE.a, terms, Date.now()), net = { ref, lines: new Map(), down: false, deaf: false, log: [] };
  const watchers = new Set(), outside = () => ({ ...ref.watch(Date.now()), watchers: watchers.size });
  const tell = () => { for (const [id, ws] of net.lines) ws.say({ ...ref.view(id, Date.now(), () => null), watchers: watchers.size }); for (const ws of watchers) ws.say(outside()); };
  net.watchers = watchers;
  net.tell = tell;
  net.cut = id => { const ws = net.lines.get(id); net.lines.delete(id); ws.readyState = 3; ws.onclose?.({ code: 1006 }); };
  net.Socket = class {
    readyState = 0;
    constructor(url, [, id]) {
      this.id = id;
      setTimeout(() => {
        if (net.down) { this.onclose?.({ code: 1006 }); return; }
        if (url.includes('&watch')) { this.readyState = 1; watchers.add(this); tell(); return; }
        const why = ref.join(PEOPLE[id], Date.now(), url.includes('guest'));
        this.readyState = 1;
        if (why) { this.say({ t: 'no', why }); return; }
        net.lines.set(id, this);
        if (ref.full && !ref.game && net.lines.size === 2) ref.begin(Date.now());
        tell();
      });
    }
    say(m) { const data = JSON.stringify(m); setTimeout(() => this.onmessage?.({ data })); }
    send(text) {
      if (text === HERE) { net.log.push(['watch', 'here']); this.say(JSON.parse(HERE)); return; }
      const m = JSON.parse(text), c = ref.color(this.id), now = Date.now();
      net.log.push([this.id, m.t]);
      if (m.t === 'move' && (net.deaf || !ref.move(c, m.n, m.uci, m.ms, now))) this.say({ t: 'bad', n: m.n });
      if (m.t === 'resign') ref.resign(c, now);
      if (m.t === 'again') ref.again(c, now);
      if (m.t === 'out') ref.out(c, m.on, now, m.early);
      tell();
    }
    close() { this.readyState = 3; if (watchers.delete(this)) tell(); if (net.lines.get(this.id) === this) net.lines.delete(this.id); }
  };
  return net;
}
const enter = (net, token, more) => new Room({ code: '123456', token, Socket: net.Socket, server: 'https://example.test', ...more });
const end = room => { room.close(); room.session.clock.stop(); };                       // a running clock would keep the test alive
/** Ali (white) and Vali in the room, the game has begun. */
async function begin(t, net) {
  const a = enter(net, 'a'), b = enter(net, 'b', { guest: true });
  t.after(() => [a, b].forEach(end));
  await until(() => a.session && b.session, 'game begins');
  return [a, b];
}
const go = (room, u) => room.session.move({ from: u.slice(0, 2), to: u.slice(2, 4) });
const both = (a, b, f) => until(() => f(a.session) && f(b.session), f);

test('moves travel both ways, the referee ends the game, points become known', async t => {
  const net = network(), [a, b] = await begin(t, net), told = [];
  a.on('delta', () => told.push(a.session.players.w.delta));
  assert.deepEqual([a.color, b.color, a.rival.name, b.rival.elo, a.session.online, a.session.rated], ['w', 'b', 'Vali', 1200, true, true]);
  for (const [i, u] of ['f2f3', 'e7e5', 'g2g4', 'd8h4'].entries()) { go(i % 2 ? b : a, u); await both(a, b, s => s.moves.length === i + 1); }
  await both(a, b, s => s.over);
  assert.deepEqual([a.session.result, b.session.reason], ['0-1', 'checkmate']);
  net.ref.game.delta = { w: -6, b: 6 };
  net.tell();
  await until(() => told.length);
  net.tell();
  await until(() => b.session.players.b.delta === 6);
  assert.deepEqual(told, [-6]);                                   // told once
});
test('a move that the server refuses is taken back', async t => {
  const net = network(), [a, b] = await begin(t, net);
  net.deaf = true;
  go(a, 'e2e4');
  assert.equal(a.session.moves.length, 1);                        // seen at once
  await until(() => a.session.moves.length === 0);
  net.deaf = false;
  go(a, 'd2d4');
  await both(a, b, s => s.uciMoves().join() === 'd2d4');
});
test('a lost line: the move made meanwhile arrives later, the clock is the server’s', async t => {
  const net = network(), [a, b] = await begin(t, net);
  go(a, 'e2e4');
  await both(a, b, s => s.moves.length === 1);
  net.down = true;
  net.cut('b');
  assert.equal(b.online, false);
  go(b, 'e7e5');
  assert.equal(b.resign(), false);                                // says that it did not get there
  await new Promise(r => setTimeout(r, 50));
  assert.equal(a.session.moves.length, 1);
  net.down = false;
  await both(a, b, s => s.moves.length === 2);
  assert.equal(a.session.clock.running, 'w');
  net.ref.game.left.w = 5000;
  net.tell();
  await until(() => b.session.clock.remaining('w') <= 5000);
});
test('a remembered game goes on where the server is', async t => {
  const net = network(), [a, b] = await begin(t, net);
  go(a, 'e2e4');
  await both(a, b, s => s.moves.length === 1);
  const saved = JSON.parse(JSON.stringify(a.session));
  a.close();
  go(b, 'c7c5');
  const session = GameSession.fromJSON(saved), back = enter(net, 'a', { session });
  t.after(() => end(back));
  assert.ok(back.waiting);
  await until(() => session.moves.length === 2);
  assert.deepEqual([back.waiting, back.session === session, session.turn], [false, true, 'w']);
});
test('another game in the same room has the colours swapped', async t => {
  const net = network(), [a, b] = await begin(t, net), first = a.session;
  a.resign();
  await both(a, b, s => s.over);
  assert.equal(first.reason, 'aborted');
  assert.equal(a.live, false);
  a.rematch();
  await until(() => b.again.theirs && a.again.mine);
  b.rematch();
  await until(() => a.session !== first && !b.session.over);
  assert.deepEqual([a.color, b.color], ['b', 'w']);
  a.setOut(true);
  await until(() => b.rivalOut && b.session.players.b.out?.n === 1);
});
test('a spectator without an account follows the game, also after a lost line', async t => {
  const net = network(), early = new Watch({ code: '123456', Socket: net.Socket, server: 'https://example.test' }), seen = [];
  t.after(() => early.close());
  await until(() => early.online);
  assert.equal(early.game, null);                                 // nobody plays yet
  const [a, b] = await begin(t, net);
  early.on('change', () => seen.push(early.game.uci));
  go(a, 'e2e4');
  await until(() => early.game.uci === 'e2e4');
  assert.deepEqual([early.game.seats.w.name, early.watchers], ['Ali', 1]);
  await until(() => a.watchers === 1 && b.watchers === 1);         // the players know
  const [ws] = net.watchers;
  net.watchers.delete(ws);
  ws.readyState = 3;
  ws.onclose({ code: 1006 });
  assert.equal(early.online, false);
  go(b, 'e7e5');
  await until(() => early.online && early.game.uci === 'e2e4 e7e5');
  assert.ok(early.look());
  await until(() => net.log.some(([, m]) => m === 'here'));
  assert.equal(net.log.filter(([who]) => who === undefined).length, 0);        // a spectator says nothing else
  early.close();
  await until(() => a.watchers === 0);
});
test('one account cannot be both players', async () => {
  const net = network(), a = enter(net, 'a', { guest: true });
  const why = await new Promise(r => a.on('refused', r));
  assert.deepEqual([why, a.closed], ['own', true]);
});
