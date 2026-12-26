// Which moves would a person play here? A small neural network (Maia, see vendor/maia) learned it from millions
// of amateur games. It looks once and never calculates, so one answer costs a phone a fraction of a second.
import { Chess, DEFAULT_POSITION } from '../../vendor/chess.js';

const C = 64, BLOCKS = 6, PLANES = 112, POLICY = 80, HISTORY = 8;
// Layers in file order: [outputs, inputs, kernel side]. The two small ones after each block weigh its channels.
const SHAPE = [[C, PLANES, 3], ...Array.from({ length: BLOCKS }, () => [[C, C, 3], [C, C, 3], [8, C, 1], [2 * C, 8, 1]]).flat(), [C, C, 3], [POLICY, C, 3]];

const nets = new Map();
export function loadNet(name) {
  if (!nets.has(name)) nets.set(name, read(name).catch(e => { nets.delete(name); throw e; }));
  return nets.get(name);
}
async function read(name) {
  const url = new URL(`../../vendor/maia/${name}.bin`, import.meta.url);
  let data;
  if (url.protocol === 'file:') data = Uint8Array.from((await import('node:fs')).readFileSync(url)).buffer;
  else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    data = await res.arrayBuffer();
  }
  // For every output its step and bias, then all weights as 8-bit multiples of the step.
  const rows = SHAPE.reduce((n, [o]) => n + o, 0), head = new Float32Array(data, 0, rows * 2), bytes = new Int8Array(data, rows * 8);
  let row = 0, at = 0;
  return SHAPE.map(([outs, ins, k]) => {
    const n = ins * k * k, weights = new Float32Array(outs * n), bias = new Float32Array(outs);
    for (let o = 0; o < outs; o++, row++, at += n) {
      bias[o] = head[row * 2 + 1];
      for (let i = 0; i < n; i++) weights[o * n + i] = bytes[at + i] * head[row * 2];
    }
    return { outs, ins, weights, bias };
  });
}

/** 3 x 3 convolution over an 8 x 8 board. */
function conv({ outs, ins, weights: w, bias }, x, relu = true) {
  const padded = new Float32Array(ins * 100), y = new Float32Array(outs * 64);
  for (let i = 0; i < ins; i++) for (let r = 0; r < 8; r++) padded.set(x.subarray(i * 64 + r * 8, i * 64 + r * 8 + 8), i * 100 + r * 10 + 11);
  for (let o = 0, k = 0; o < outs; o++) {
    const at = o * 64;
    y.fill(bias[o], at, at + 64);
    for (let i = 0; i < ins; i++, k += 9) {
      const a = w[k], b = w[k + 1], c = w[k + 2], d = w[k + 3], e = w[k + 4], f = w[k + 5], g = w[k + 6], h = w[k + 7], j = w[k + 8];
      for (let r = 0, s = at, p = i * 100 + 11; r < 8; r++, p += 2) {
        for (let n = 0; n < 8; n++, s++, p++) {
          y[s] += a * padded[p - 11] + b * padded[p - 10] + c * padded[p - 9] + d * padded[p - 1] + e * padded[p] + f * padded[p + 1]
            + g * padded[p + 9] + h * padded[p + 10] + j * padded[p + 11];
        }
      }
    }
    if (relu) for (let s = at; s < at + 64; s++) if (y[s] < 0) y[s] = 0;
  }
  return y;
}
function dense({ outs, ins, weights: w, bias }, x) {
  return Float32Array.from({ length: outs }, (_, o) => { let s = bias[o]; for (let i = 0; i < ins; i++) s += w[o * ins + i] * x[i]; return s; });
}
const breathe = () => (typeof document === 'undefined' ? null : new Promise(r => setTimeout(r)));      // lets the page draw between blocks

async function run(net, input) {
  let x = conv(net[0], input);
  for (let n = 0; n < BLOCKS; n++) {
    const [first, second, squeeze, widen] = net.slice(1 + n * 4, 5 + n * 4);
    await breathe();
    const y = conv(second, conv(first, x), false);
    const mean = Float32Array.from({ length: C }, (_, c) => { let s = 0; for (let i = c * 64; i < c * 64 + 64; i++) s += y[i]; return s / 64; });
    const scale = dense(widen, dense(squeeze, mean).map(v => Math.max(0, v)));
    for (let c = 0; c < C; c++) {
      const gain = 1 / (1 + Math.exp(-scale[c])), shift = scale[C + c];
      for (let i = c * 64; i < c * 64 + 64; i++) x[i] = Math.max(0, x[i] + y[i] * gain + shift);
    }
  }
  await breathe();
  return conv(net.at(-1), conv(net.at(-2), x), false);
}

/** What the network sees: the last positions from the mover's side, castling rights, the fifty-move count. */
export function encode(fens) {
  const x = new Float32Array(PLANES * 64), [, turn, castling, , quiet] = fens.at(-1).split(' ');
  const flip = turn === 'w' ? 0 : 56, keys = fens.map(f => f.split(' ', 4).join(' '));
  // A game that began from a set-up position has no past: the first position stands in for it.
  const known = fens[0] === DEFAULT_POSITION ? fens.length : HISTORY;
  for (let back = 0; back < Math.min(HISTORY, known); back++) {
    const i = Math.max(0, fens.length - 1 - back), base = back * 13;
    let square = 56;                                         // a8, then along each rank
    for (const ch of keys[i].split(' ')[0]) {
      if (ch === '/') square -= 16;
      else if (ch < '9') square += +ch;
      else {
        const type = 'pnbrqk'.indexOf(ch.toLowerCase()), mine = (ch < 'a') === (turn === 'w');
        x[(base + type + (mine ? 0 : 6)) * 64 + (square ^ flip)] = 1;
        square++;
      }
    }
    if (keys.indexOf(keys[i]) < i) x.fill(1, (base + 12) * 64, (base + 13) * 64);
  }
  const [k, q, K, Q] = turn === 'w' ? 'KQkq' : 'kqKQ';
  [q, k, Q, K].forEach((right, i) => { if (castling.includes(right)) x.fill(1, (104 + i) * 64, (105 + i) * 64); });
  if (turn === 'b') x.fill(1, 108 * 64, 109 * 64);
  x.fill(+quiet, 109 * 64, 110 * 64);
  x.fill(1, 111 * 64);
  return x;
}

const RAYS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
const JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
/** Place of a move among the network's answers: a plane for its direction and length, a square for its start. */
export function moveIndex({ from, to, promotion, flags = '' }, turn) {
  const file = s => s.charCodeAt(0) - 97, rank = s => (turn === 'w' ? +s[1] - 1 : 8 - s[1]);
  let dx = file(to) - file(from);
  const dy = rank(to) - rank(from), start = rank(from) * 8 + file(from);
  if (flags.includes('k')) dx = 3; else if (flags.includes('q')) dx = -4;      // castling: the king takes its own rook
  if (promotion && promotion !== 'n') return (64 + (dx + 1) * 3 + 'rbq'.indexOf(promotion)) * 64 + start;
  const jump = JUMPS.findIndex(([x, y]) => x === dx && y === dy);
  if (jump >= 0) return (56 + jump) * 64 + start;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  return (RAYS.findIndex(([x, y]) => x * steps === dx && y * steps === dy) * 7 + steps - 1) * 64 + start;
}

/**
 * Every legal move with a score: e to the power of the score is proportional to how often people of this level play it.
 * @param {string} name  a file in vendor/maia, e.g. 'maia-1100': the network that learned from players rated 1100
 * @param {string[]} fens  the game so far, the current position last
 * @returns {Promise<{uci:string, score:number}[]>}
 */
export async function humanMoves(name, fens) {
  const legal = new Chess(fens.at(-1)).moves({ verbose: true });
  if (legal.length < 2) return legal.map(m => ({ uci: m.lan, score: 0 }));
  const out = await run(await loadNet(name), encode(fens));
  return legal.map(m => ({ uci: m.lan, score: out[moveIndex(m, m.color)] }));
}

/**
 * The same answers from a worker, one after another, so that a long review does not hold up the page.
 * Where such a worker cannot run, the page itself does the work. After `quit` open questions fail.
 */
export function openHuman() {
  const waiting = new Map();
  let worker, closed, count = 0, last = Promise.resolve();
  const here = (name, fens) => (last = last.catch(() => {}).then(() => { if (closed) throw new Error('closed'); return humanMoves(name, fens); }));
  const empty = each => { worker?.terminate(); worker = null; for (const job of waiting.values()) each(job); waiting.clear(); };
  try {
    worker = new Worker(new URL('./human-worker.js', import.meta.url), { type: 'module' });
    worker.onerror = () => empty(job => job.resolve(here(job.name, job.fens)));
    worker.onmessage = ({ data: { id, moves, error } }) => {
      const job = waiting.get(id);
      waiting.delete(id);
      if (error) job.reject(new Error(error)); else job.resolve(moves);
    };
  } catch { worker = null; }
  return {
    ask: (name, fens) => (worker ? new Promise((resolve, reject) => {
      waiting.set(++count, { name, fens, resolve, reject });
      worker.postMessage({ id: count, name, fens });
    }) : here(name, fens)),
    quit() { closed = true; empty(job => job.reject(new Error('closed'))); },
  };
}
