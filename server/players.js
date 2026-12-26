// Accounts, sessions and ratings (one Durable Object for everybody). Nothing else can change a rating.
import { DurableObject } from 'cloudflare:workers';
import { START, exchange } from '../src/core/ladder.js';

const DAY = 86400000, IDLE = 180 * DAY, DEVICES = 10, ROOMS_PER_HOUR = 40;
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => x.toString(16).padStart(2, '0')).join('');

export class Players extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.opened = new Map();
    // Only what the game needs: Google's number for the person and the name they play under. No e-mail address.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, google TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
        elo INTEGER NOT NULL, won INTEGER NOT NULL DEFAULT 0, lost INTEGER NOT NULL DEFAULT 0, drawn INTEGER NOT NULL DEFAULT 0, made INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, player TEXT NOT NULL, used INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, at INTEGER NOT NULL, white TEXT NOT NULL, black TEXT NOT NULL,
        result TEXT NOT NULL, reason TEXT NOT NULL, dw INTEGER NOT NULL, db INTEGER NOT NULL, data TEXT NOT NULL) WITHOUT ROWID;`);
  }
  #one(query, ...args) { return this.sql.exec(query, ...args).toArray()[0] ?? null; }
  #player(id) { return this.#one('SELECT id, name, elo, won, lost, drawn FROM players WHERE id = ?', id); }

  /** Signs a person in; the account is opened the first time. `hash` stands for the secret their device keeps. */
  login(google, name, hash) {
    const now = Date.now();
    let id = this.#one('SELECT id FROM players WHERE google = ?', google)?.id;
    if (!id) {
      id = hex(8);
      this.sql.exec('INSERT INTO players (id, google, name, elo, made) VALUES (?, ?, ?, ?, ?)', id, google, name, START, now);
    }
    const old = this.sql.exec('SELECT hash, used FROM sessions WHERE player = ? ORDER BY used DESC', id).toArray();
    for (const s of old.filter((s, i) => i >= DEVICES - 1 || now - s.used > IDLE)) this.sql.exec('DELETE FROM sessions WHERE hash = ?', s.hash);
    this.sql.exec('INSERT INTO sessions (hash, player, used) VALUES (?, ?, ?)', hash, id, now);
    return this.#player(id);
  }
  /** Who holds this session? Null when nobody does (any more). */
  auth(hash) {
    const s = this.#one('SELECT player, used FROM sessions WHERE hash = ?', hash), now = Date.now();
    if (!s || now - s.used > IDLE) return null;
    if (now - s.used > DAY) this.sql.exec('UPDATE sessions SET used = ? WHERE hash = ?', now, hash);
    return this.#player(s.player);
  }
  logout(hash) { this.sql.exec('DELETE FROM sessions WHERE hash = ?', hash); }
  rename(hash, name) {
    const me = this.auth(hash);
    if (me && name && name !== me.name) this.sql.exec('UPDATE players SET name = ? WHERE id = ?', name, me.id);
    return me && this.#player(me.id);
  }
  /** Opening rooms without end is stopped here. */
  mayOpen(id) {
    const now = Date.now(), times = (this.opened.get(id) ?? []).filter(x => now - x < 3600000);
    if (times.length >= ROOMS_PER_HOUR) return false;
    this.opened.set(id, [...times, now]);
    return true;
  }

  /** Books a rated game: points go from one player to the other in a single step, and only once per game. */
  settle({ id, at, w, b, result, reason, data }) {
    const known = this.#one('SELECT dw, db FROM games WHERE id = ?', id);
    const d = known ? { w: known.dw, b: known.db } : exchange(w.elo, b.elo, result);
    if (!known) this.ctx.storage.transactionSync(() => {
      this.sql.exec('INSERT INTO games VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', id, at, w.id, b.id, result, reason, d.w, d.b, JSON.stringify(data));
      const tally = (p, delta, won, lost, drawn) => this.sql.exec('UPDATE players SET elo = elo + ?, won = won + ?, lost = lost + ?, drawn = drawn + ? WHERE id = ?', delta, won, lost, drawn, p.id);
      const white = +(result === '1-0'), black = +(result === '0-1'), even = +(result === '1/2-1/2');
      tally(w, d.w, white, black, even);
      tally(b, d.b, black, white, even);
    });
    return { w: { delta: d.w, elo: this.#player(w.id).elo }, b: { delta: d.b, elo: this.#player(b.id).elo } };
  }
}
