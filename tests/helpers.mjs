// Runs the same Stockfish builds inside Node by faking the Worker API.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isAbsolute } from 'node:path';
import vm from 'node:vm';

export function nodeWorker(url) {
  const file = fileURLToPath(url), dir = file.replace(/[^/]+$/, '');
  const outer = { onmessage: null, onerror: null, terminate() { ctx.closed = true; } };
  const ctx = {
    closed: false, onmessage: null, console, setTimeout, clearTimeout, setInterval, clearInterval, WebAssembly, performance, Date, Math,
    TextDecoder, TextEncoder, URL, ReadableStream, Response, Headers, crypto, WorkerGlobalScope: Object,
    postMessage: d => setImmediate(() => outer.onmessage?.({ data: d })),
    close() {}, importScripts() {}, location: { href: String(url), origin: '', pathname: file, hash: '' },
    fetch: async f => new Response(readFileSync(isAbsolute(f) ? f : dir + f), { headers: { 'content-type': 'application/wasm' } }),
  };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  setImmediate(() => { try { vm.runInContext(readFileSync(file, 'utf8'), ctx); } catch (e) { outer.onerror?.(e); } });
  outer.postMessage = d => { const send = () => (ctx.onmessage ? ctx.onmessage({ data: d }) : setTimeout(send, 5)); setTimeout(send, 0); };
  return outer;
}
