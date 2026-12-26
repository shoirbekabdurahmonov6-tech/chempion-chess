// Runs the same Stockfish build inside Node by faking the Worker API.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export function nodeWorker(url) {
  const file = fileURLToPath(url), dir = file.replace(/[^/]+$/, '');
  const outer = { onmessage: null, onerror: null, terminate() { ctx.closed = true; } };
  const ctx = {
    closed: false, console, setTimeout, clearTimeout, setInterval, clearInterval, WebAssembly, performance, Date, Math,
    TextDecoder, TextEncoder, URL,
    postMessage: d => setImmediate(() => outer.onmessage?.({ data: d })),
    close() {}, importScripts() {}, location: { href: dir },
    fetch: async f => ({ ok: true, arrayBuffer: async () => { const b = readFileSync(dir + f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); } }),
  };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  setImmediate(() => { try { vm.runInContext(readFileSync(file, 'utf8'), ctx); } catch (e) { outer.onerror?.(e); } });
  outer.postMessage = d => { const send = () => (ctx.onmessage ? ctx.onmessage({ data: d }) : setTimeout(send, 5)); setTimeout(send, 0); };
  return outer;
}
