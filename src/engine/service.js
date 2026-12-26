// Hands out engine workers. One plays, one gives the scores, one looks deep into the position that is
// being analysed live, and Game Review borrows a few more for speed and gives them back.
import { Engine, PLAYER, thinker as deepest } from './uci.js';

const cores = navigator.hardwareConcurrency || 2, memory = navigator.deviceMemory ?? 8, low = memory <= 2;
/** Computers think with all cores but one. Phones with half of them: the others are slow, and the phone should stay cool. */
function power() {
  const phone = !!globalThis.matchMedia?.('(pointer: coarse)').matches, small = phone || memory < 8;
  return { threads: Math.max(1, Math.min(phone ? Math.floor(cores / 2) : cores - 1, low ? 2 : small ? 4 : 16)), hash: low ? 16 : small ? 64 : 256 };      // hash: MB
}
/** How many engines share the review of a whole game. Each needs memory of its own, so only roomy devices get more than four. */
function helpers() {
  if (low) return 1;
  const phone = !!globalThis.matchMedia?.('(pointer: coarse)').matches;
  return Math.max(1, memory < 8 ? Math.min(4, Math.floor(cores / 2)) : Math.min(phone ? 6 : 8, cores - (phone ? 2 : 1)));
}

let player, analyst, thinker;
export const engines = {
  get player() { return player ??= new Engine(PLAYER); },
  get analyst() { return analyst ??= new Engine(); },
  get thinker() { return thinker ??= new Engine(deepest(power())); },
  /** With how many cores it works. */
  get cores() { return globalThis.crossOriginIsolated ? power().threads : 1; },
  async borrow() {
    const n = helpers();
    analyst?.stop();
    const list = [this.analyst, ...Array.from({ length: n - 1 }, () => new Engine())];
    await list[0].ready();
    return { list, release: () => list.slice(1).forEach(e => e.quit()) };
  },
};
