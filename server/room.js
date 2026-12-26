// A room on the server (Durable Object): holds the connections of the two players and of those who
// watch, and lets the referee decide. Between messages it sleeps and costs nothing; connections stay open meanwhile.
import { DurableObject } from 'cloudflare:workers';
import { Referee } from './referee.js';
import { HERE } from '../src/net/config.js';

const SILENT = 25000;            // devices report every 10 seconds; no word for this long means the line is dead
const FLOOD = 60;                // messages in 10 seconds that nobody needs
const RETRY = 5000;
const WATCHERS = 100;            // spectators in one room
const WATCH = 'watch';           // their mark; players' connections are marked with their id

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.woke = Date.now();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HERE, HERE));
    ctx.blockConcurrencyWhile(async () => {
      const d = await ctx.storage.get('room');
      if (d) this.ref = new Referee(d);
      this.alarmAt = await ctx.storage.getAlarm();
    });
  }

  /** The host opens the room. Returns false when this code is in use. */
  async open(code, host, terms) {
    const now = Date.now();
    if (this.ref && now < this.ref.expires) return false;
    this.ref = Referee.open(code, host, terms, now);
    this.ref.changed = true;
    await this.#done(now);
    return true;
  }

  /** Somebody connects. The front door (index.js) has already checked who they are; a spectator may be nobody in particular. */
  async fetch(request) {
    const { searchParams: ask } = new URL(request.url), who = request.headers.get('x-player'), now = Date.now();
    const player = who && JSON.parse(decodeURIComponent(who)), watch = ask.has('watch');
    const [client, server] = Object.values(new WebSocketPair());
    const why = !this.ref || now >= this.ref.expires ? 'none' : !watch ? this.ref.join(player, now, ask.has('guest'))
      : player && this.ref.d.people.some(p => p?.id === player.id) ? 'player' : this.#watchers(now).length >= WATCHERS ? 'crowded' : null;
    if (why) {
      server.accept();
      server.send(JSON.stringify({ t: 'no', why }));
      server.close(4000, why);
    } else if (watch) {
      this.ctx.acceptWebSocket(server, [WATCH]);
      server.serializeAttachment({ watch, seen: now, from: now, n: 0 });
      this.#tell(now);
    } else {
      for (const ws of this.ctx.getWebSockets(player.id)) { ws.serializeAttachment(null); ws.close(4001, 'elsewhere'); }
      this.ctx.acceptWebSocket(server, [player.id]);
      server.serializeAttachment({ id: player.id, seen: now, from: now, n: 0 });
      if (this.ref.full && !this.ref.game && this.ref.d.people.every(p => this.#line(p.id))) this.ref.begin(now);
      this.ref.tick(now);
      await this.#done(now);
    }
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': 'chess' } });
  }

  async webSocketMessage(ws, text) {
    const who = ws.deserializeAttachment(), now = Date.now(), { ref } = this;
    if (!who) return;
    if (now - who.from > 10000) Object.assign(who, { from: now, n: 0 });
    if (++who.n > FLOOD || typeof text !== 'string' || text.length > 300) { ws.close(4008, 'flood'); return; }
    who.seen = now;
    ws.serializeAttachment(who);
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (!ref || !m) return;
    if (who.watch) { this.#send(ws, this.#outside(now)); return; }
    ref.tick(now);
    const c = ref.color(who.id);
    switch (m.t) {
      case 'move': if (!ref.move(c, m.n, String(m.uci), m.ms, now)) this.#send(ws, { t: 'bad', n: m.n }); break;
      case 'draw': ref.offer(c, now); break;
      case 'refuse': ref.refuse(c, now); break;
      case 'resign': ref.resign(c, now); break;
      case 'claim': ref.claim(c, c && this.#away(c === 'w' ? 'b' : 'w', now), now); break;
      case 'again': ref.again(c, now); break;
      case 'out': ref.out(c, !!m.on, now, !!m.early); break;
      case 'leave': ref.leave(who.id, now); break;
    }
    if (ref.changed) await this.#done(now);
    else this.#send(ws, this.#view(who.id, now));
  }
  async webSocketClose(ws, code) {
    const who = ws.deserializeAttachment(), now = Date.now();
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ }
    if (!who || !this.ref) return;
    if (who.watch) { this.#tell(now); return; }
    if (this.ctx.getWebSockets(who.id).some(x => x !== ws && x.readyState === 1)) return;
    this.ref.lost(who.id, now);
    await this.#done(now);
  }
  webSocketError(ws) { return this.webSocketClose(ws, 1006); }

  async alarm() {
    const now = Date.now();
    this.alarmAt = null;
    if (!this.ref || now >= this.ref.expires) {
      for (const ws of this.ctx.getWebSockets()) { this.#send(ws, { t: 'no', why: 'none' }); ws.close(4000, 'none'); }
      this.ref = null;
      await this.ctx.storage.deleteAll();
      return;
    }
    this.ref.tick(now);
    await this.#done(now);
  }

  // --- who is there -----------------------------------------------------------
  #line(id) { return this.ctx.getWebSockets(id).find(ws => ws.readyState === 1 && ws.deserializeAttachment()); }
  /** Since when a side has been away: no connection, a dead one, or in another app. Null: they are here. */
  #away(c, now) {
    const { id } = this.ref.game.seats[c], ws = this.#line(id), seen = ws?.deserializeAttachment().seen;
    const lost = !ws ? this.ref.d.gone[id] ?? this.woke : now - seen > SILENT ? seen : null, out = this.ref.outSince(c);
    return lost == null ? out : out == null ? lost : Math.min(lost, out);
  }

  /** The connections of those who watch and have given a sign of life lately. */
  #watchers(now) {
    return this.ctx.getWebSockets(WATCH).filter(ws => ws.readyState === 1
      && now - Math.max(ws.deserializeAttachment()?.seen ?? 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) < SILENT);
  }

  // --- what everybody is told ------------------------------------------------------
  #view(id, now) { return { ...this.ref.view(id, now, x => this.#away(x, now)), watchers: this.#watchers(now).length }; }
  /** What the spectators see. */
  #outside(now) { return { ...this.ref.watch(now), watchers: this.#watchers(now).length }; }
  #tell(now) {
    for (const p of this.ref.d.people) {
      const ws = p && this.#line(p.id);
      if (ws) this.#send(ws, this.#view(p.id, now));
    }
    const out = this.#outside(now);
    for (const ws of this.ctx.getWebSockets(WATCH)) this.#send(ws, out);
  }

  // --- after every change --------------------------------------------------------
  async #done(now) {
    const { ref } = this;
    if (ref.changed) {
      ref.changed = false;
      await this.ctx.storage.put('room', ref.d);
      if (ref.game?.end && !ref.game.settled) await this.#settle(ref);
    }
    const due = Math.min(ref.deadline ?? Infinity, ref.expires, ref.game?.end && !ref.game.settled ? Date.now() + RETRY : Infinity);
    // An alarm that rings too early does no harm: it finds nothing to do and is set again. That saves most of the writes.
    if (this.alarmAt == null || due < this.alarmAt) { this.alarmAt = due; await this.ctx.storage.setAlarm(due); }
    this.#tell(Date.now());
  }
  /** Hands a finished rated game to the accounts. Repeating this is harmless: a game is booked once. */
  async #settle(ref) {
    const g = ref.game, { code, terms } = ref.d;
    try {
      const done = await this.env.PLAYERS.getByName('all').settle({
        id: `${code}-${g.at}`, at: g.at, w: g.seats.w, b: g.seats.b, result: g.end[0], reason: g.end[1],
        data: { time: terms.time, uci: g.uci.join(' '), clocks: g.clocks, out: { w: [g.out.w.n, g.out.w.ms], b: [g.out.b.n, g.out.b.ms] } },
      });
      g.delta = { w: done.w.delta, b: done.b.delta };
      g.settled = true;
      for (const c of ['w', 'b']) for (const p of ref.d.people) if (p?.id === g.seats[c].id) p.elo = done[c].elo;
      await this.ctx.storage.put('room', ref.d);
    } catch (e) { console.error('settle', e); }
  }
  #send(ws, m) { try { ws.send(JSON.stringify(m)); } catch { /* the line has just closed */ } }
}
