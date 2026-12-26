// A connection to a room on the server that looks after itself: it reports that this device is
// there and connects anew after a break. What is said over it: room.js (players), watch.js (spectators).
import { Emitter } from '../core/emitter.js';
import { SERVER, PROTOCOL } from './config.js';

const BEAT = 10000;              // how often this device reports that it is there
const SILENT = 25000;            // no word from the server for this long: connect anew
const WAITS = [300, 1000, 2000, 4000, 8000, 15000];

/** Events: change, refused{why}, closed. A subclass has `hear(message)` and calls `connect()` when it is ready for it. */
export class Line extends Emitter {
  /** `as`: in what capacity this device comes, see server/index.js. Without a `token` it is nobody in particular. */
  constructor({ code, token, as = '', Socket = globalThis.WebSocket, server = SERVER }) {
    super();
    Object.assign(this, { code, token, Socket, state: null, online: false, tries: 0, heard: 0, url: `${server.replace(/^http/, 'ws')}/room/${code}?v=${PROTOCOL}${as}` });
  }
  connect() {
    this.wake = () => {
      if (globalThis.document?.hidden) return;
      performance.now() - this.heard > SILENT || !this.online ? this.#open() : this.look();
    };
    globalThis.addEventListener?.('online', this.wake);
    globalThis.document?.addEventListener('visibilitychange', this.wake);
    this.timer = setInterval(() => this.beat(), BEAT);
    this.#open();
  }
  beat() { performance.now() - this.heard > SILENT ? this.#open() : this.look(); }       // also when connecting takes for ever
  look() { return this.send({ t: 'look' }); }

  /** Returns false when there is no connection. */
  send(m) {
    if (!this.online || this.ws?.readyState !== 1) return false;
    this.ws.send(JSON.stringify(m));
    return true;
  }
  #open() {
    clearTimeout(this.retry);
    this.#drop();
    const ws = this.ws = new this.Socket(this.url, this.token ? ['chess', this.token] : ['chess']);
    ws.onmessage = e => { if (ws === this.ws) this.#receive(JSON.parse(e.data)); };
    ws.onclose = e => { if (ws === this.ws) this.#lost(e.code); };
    this.heard = performance.now();
  }
  #drop() {
    const { ws } = this;
    this.ws = null;
    this.online = false;
    try { ws?.close(); } catch { /* already gone */ }
  }
  #receive(m) {
    this.heard = performance.now();
    if (m.t === 'no') this.#refused(m.why); else this.hear(m);
  }
  /** The server has said how things stand, so the line is good. Returns true when it is the first word after a break. */
  took(state) {
    const fresh = !this.online;
    Object.assign(this, { state, online: true, tries: 0 });
    return fresh;
  }
  #lost(code) {
    this.#drop();
    if (code === 4001) { this.#refused('elsewhere'); return; }
    this.retry = setTimeout(() => this.#open(), WAITS[Math.min(this.tries++, WAITS.length - 1)]);
    this.emit('change');
  }
  #refused(why) { this.close(); this.emit('refused', why); this.clear(); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('closed');
    clearTimeout(this.retry);
    clearInterval(this.timer);
    globalThis.removeEventListener?.('online', this.wake);
    globalThis.document?.removeEventListener('visibilitychange', this.wake);
    this.#drop();
  }
}
