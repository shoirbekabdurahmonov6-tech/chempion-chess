// Talks UCI to an engine running in a Web Worker.
// To use another engine (e.g. a newer Stockfish), change ENGINE_URLS only.
import { toWhite } from '../core/eval-math.js';

const base = new URL('../../vendor/stockfish/', import.meta.url);
export const ENGINE_URLS = {
  wasm: new URL('stockfish.wasm.js', base).href,
  js: new URL('stockfish.js', base).href,      // slower fallback, no WebAssembly needed
};

const spawnWorker = url => new Worker(url);
/** False in very old browsers and where the site's security policy forbids WebAssembly. */
function wasmAllowed() {
  try { return !!new WebAssembly.Module(Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0)); } catch { return false; }
}

export class Engine {
  #busy = Promise.resolve();
  #job = null;
  #opts = {};
  /** Contempt 0 keeps scores neutral; by default Stockfish 10 leans towards the side to move. */
  constructor(spawn = spawnWorker, options = { Contempt: 0 }) { this.spawn = spawn; this.options = options; }

  ready() {
    return this.starting ??= this.#boot(wasmAllowed() ? ENGINE_URLS.wasm : ENGINE_URLS.js)
      .catch(() => this.#boot(ENGINE_URLS.js))
      .catch(e => { this.starting = undefined; throw e; });
  }
  #boot(url) {
    return new Promise((resolve, reject) => {
      const w = this.spawn(url);
      const fail = e => { clearTimeout(timer); w.terminate(); reject(e instanceof Error ? e : new Error('engine failed')); };
      const timer = setTimeout(() => fail(new Error('engine timeout')), 25000);
      w.onerror = fail;
      w.onmessage = ({ data }) => {
        if (data !== 'uciok') return;
        clearTimeout(timer);
        this.worker = w;
        w.onmessage = e => this.#line(String(e.data));
        w.onerror = e => console.error('engine', e.message);
        for (const [k, v] of Object.entries(this.options)) this.#option(k, v);
        resolve(this);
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
   * @param {{fen:string, moves?:string[], turn:'w'|'b', depth?:number, movetime?:number, multipv?:number,
   *          onInfo?:(r:object)=>void, queue?:boolean}} req  fen+moves lets the engine see repetitions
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
        this.#send(`position fen ${req.fen}${req.moves?.length ? ' moves ' + req.moves.join(' ') : ''}`);
        this.#send(`go${req.depth ? ' depth ' + req.depth : ''}${req.movetime ? ' movetime ' + req.movetime : ''}`);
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
    job?.resolve({ lines: job.lines.filter(Boolean), depth: job.depth, best: null, aborted: true });
  }
  newGame() { this.ready().then(() => this.#send('ucinewgame')).catch(() => {}); }
  quit() { clearTimeout(this.#job?.timer); this.#restart(); }

  #line(s) {
    const job = this.#job;
    if (!job) return;
    if (s.startsWith('info ') && s.includes(' pv ')) {
      if (s.includes('bound ')) return;
      const m = /depth (\d+).*? multipv (\d+) score (cp|mate) (-?\d+).*? pv (.+)$/.exec(s);
      if (!m) return;
      const score = toWhite(m[3] === 'cp' ? { cp: +m[4] } : { mate: +m[4] }, job.req.turn);
      job.lines[+m[2] - 1] = { score, pv: m[5].trim().split(' '), depth: +m[1] };
      if (+m[2] === 1) job.depth = +m[1];
      if (!job.aborted) job.req.onInfo?.({ lines: job.lines.filter(Boolean), depth: job.depth });
    } else if (s.startsWith('bestmove')) {
      const best = s.split(' ')[1];
      this.#job = null;
      clearTimeout(job.timer);
      job.resolve({ lines: job.lines.filter(Boolean), depth: job.depth, best: best === '(none)' ? null : best, aborted: !!job.aborted });
    }
  }
}
