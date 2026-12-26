// Hands out engine workers. One plays, one feeds the eval bar, and Game Review
// borrows a few more for speed and gives them back.
import { Engine } from './uci.js';

let player, analyst;
export const engines = {
  get player() { return player ??= new Engine(undefined, {}); },      // bot ratings were measured with default options
  get analyst() { return analyst ??= new Engine(); },
  async borrow() {
    const cores = navigator.hardwareConcurrency || 2, low = (navigator.deviceMemory ?? 8) <= 2;
    const n = low ? 1 : Math.max(1, Math.min(4, Math.floor(cores / 2)));
    analyst?.stop();
    const list = [this.analyst, ...Array.from({ length: n - 1 }, () => new Engine())];
    await list[0].ready();
    return { list, release: () => list.slice(1).forEach(e => e.quit()) };
  },
};
