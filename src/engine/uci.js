// Talks UCI to an engine running in a Web Worker.
// To use another engine build, change the tables below only.
import { toWhite } from '../core/eval-math.js';

const vendor = path => new URL('../../vendor/' + path, import.meta.url).href;
const sf19 = { url: vendor('stockfish-19/stockfish-19-lite-single.js'), needs: 'simd' };
const sf19many = { url: vendor('stockfish-19/stockfish-19-lite.js'), needs: 'threads', patience: 10000 };       // the same engine for several cores
const sf10 = { url: vendor('stockfish/stockfish.wasm.js'), needs: 'wasm' };
const sf10js = { url: vendor('stockfish/stockfish.js') };                    // slow, no WebAssembly needed
const neutral = { options: { Contempt: 0 } };       // Stockfish 10 otherwise leans towards the side to move

/** Builds in order of preference: the first one this browser can run is used. */
export const ANALYST = [sf19, { ...sf10, ...neutral }, { ...sf10js, ...neutral }];
export const PLAYER = [sf10, sf10js];                                       // bot ratings were measured on this engine
/** Looks at one position as deeply as the device can: several cores work together where the page is allowed to use them (see sw.js). */
export const thinker = ({ threads, hash }) => [{ ...sf19many, options: { Threads: threads, Hash: hash } }, { ...sf19, options: { Hash: hash } }, ...ANALYST.slice(1)];

const PROBE = {
  wasm: [0, 97, 115, 109, 1, 0, 0, 0],
  simd: [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11],
};
/** False in old browsers and where the site's security policy forbids WebAssembly. */
function supported(need) {
  if (!need) return true;
  if (need === 'threads') return !!globalThis.crossOriginIsolated && supported('simd');
  try { return !!new WebAssembly.Module(Uint8Array.from(PROBE[need])); } catch { return false; }
}
const spawnWorker = url => new Worker(url);

export class Engine {
  #busy = Promise.resolve();
  #job = null;
  #opts = {};
  #cancel = null;                 // ends a start that is still going on
  constructor(builds = ANALYST, spawn = spawnWorker) { this.builds = builds; this.spawn = spawn; }

  ready() { return this.starting ??= this.#start().catch(e => { this.starting = undefined; throw e; }); }
  async #start() {
    const able = this.builds.filter(b => supported(b.needs));
    let error;
    for (const [i, build] of able.entries()) {
      try { await this.#boot(build); this.builds = able.slice(i); return this; } catch (e) { error = e; }        // next time, start with the one that works
      if (error.message === 'quit') break;
    }
    throw error;
  }
  #boot({ url, options = {}, patience = 25000 }) {
    return new Promise((resolve, reject) => {
      const w = this.spawn(url);
      const fail = e => { clearTimeout(timer); w.terminate(); reject(e instanceof Error ? e : new Error('engine failed')); };
      const timer = setTimeout(() => fail(new Error('engine timeout')), patience);
      this.#cancel = () => fail(new Error('quit'));
      w.onerror = fail;
      w.onmessage = ({ data }) => {
        if (data === 'uciok') { for (const [k, v] of Object.entries(options)) w.postMessage(`setoption name ${k} value ${v}`); w.postMessage('isready'); }
        if (data !== 'readyok') return;               // the memory and the helpers that the options ask for are there
        clearTimeout(timer);
        this.#cancel = null;
        this.worker = w;
        w.onmessage = e => this.#line(String(e.data));
        w.onerror = e => console.error('engine', e.message);
        resolve();
      };
      w.postMessage('uci');
    });
  }
  #send(cmd) { this.worker.postMessage(cmd); }
  #option(name, value) {
    if (this.#opts[name] === value) return;
    this.#opts[name] = value;
    this.#send(`setoption name ${name} value ${value}`);
  }

  /**
   * Analyse a position. A newer call interrupts the running one.
   * @param {{fen:string, moves?:string[], turn:'w'|'b', depth?:number, nodes?:number, movetime?:number, multipv?:number,
   *          only?:string[], fresh?:boolean, onInfo?:(r:object)=>void, queue?:boolean}} req  fen+moves lets the engine see repetitions.
   *          fresh + nodes gives the same answer every time, on every device; only = look at these moves and no others
   * @returns {Promise<{lines:{score,pv:string[],depth}[], depth, best, aborted}>} scores are from White's side
   */
  analyse(req) {
    if (!req.queue) this.stop();
    const token = {};
    if (!req.queue) this.latest = token;
    const run = async () => {
      await this.ready();
      if (!req.queue && this.latest !== token) return { lines: [], depth: 0, best: null, aborted: true };
      this.#option('MultiPV', req.multipv ?? 1);
      return new Promise(resolve => {
        const limit = (req.movetime ?? 25000) + 10000;
        this.#job = { req, lines: [], depth: 0, resolve, timer: setTimeout(() => this.#restart(), limit) };
        if (req.fresh) this.#send('ucinewgame');
        this.#send(`position fen ${req.fen}${req.moves?.length ? ' moves ' + req.moves.join(' ') : ''}`);
        this.#send('go' + ['depth', 'nodes', 'movetime'].map(k => (req[k] ? ` ${k} ${req[k]}` : '')).join('')
          + (req.only ? ` searchmoves ${req.only.join(' ')}` : ''));
      });
    };
    const p = this.#busy.then(run, run);
    this.#busy = p.catch(() => {});
    return p;
  }
  stop() {
    if (this.#job) { this.#job.aborted = true; this.#send('stop'); }
  }
  /** The engine went silent (e.g. it was given a finished position): start a fresh one. */
  #restart() {
    const job = this.#job;
    this.#job = null;
    this.#opts = {};
    this.worker?.terminate();
    this.worker = null;
    this.starting = undefined;
    job?.resolve({ lines: job.lines, depth: job.depth, best: null, aborted: true });
  }
  quit() { clearTimeout(this.#job?.timer); this.#cancel?.(); this.#cancel = null; this.#restart(); }

  /** Lines arrive in groups, best first. Only whole, exact groups count, so two lines never mix different searches. */
  #commit(job) {
    const g = job.group;
    if (!g?.length || g.rough) return;
    job.lines = g;
    job.depth = g[0].depth;
    job.group = null;
    if (!job.aborted) job.req.onInfo?.({ lines: job.lines, depth: job.depth, nodes: g.nodes });
  }
  #line(s) {
    const job = this.#job;
    if (!job) return;
    if (s.startsWith('info ') && s.includes(' pv ')) {
      const m = /depth (\d+).*? multipv (\d+) score (cp|mate) (-?\d+)(.*?) pv (.+)$/.exec(s);
      if (!m) return;
      const n = +m[2];
      if (n === 1) { this.#commit(job); job.group = []; }
      if (!job.group) return;
      if (m[5].includes('bound')) job.group.rough = true;
      job.group.nodes = +/ nodes (\d+)/.exec(m[5])?.[1] || 0;
      const score = toWhite(m[3] === 'cp' ? { cp: +m[4] } : { mate: +m[4] }, job.req.turn);
      job.group.push({ score, pv: m[6].trim().split(' '), depth: +m[1] });
      if (n === (job.req.multipv ?? 1)) this.#commit(job);
    } else if (s.startsWith('bestmove')) {
      const best = s.split(' ')[1];
      this.#commit(job);
      this.#job = null;
      clearTimeout(job.timer);
      job.resolve({ lines: job.lines, depth: job.depth, best: best === '(none)' ? null : best, aborted: !!job.aborted });
    }
  }
}
