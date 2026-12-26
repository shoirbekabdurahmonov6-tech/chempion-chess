// User preferences, kept in this browser. Works without storage too.
import { Emitter } from '../core/emitter.js';

const KEY = 'ccuz.settings';
const DEFAULTS = {
  lang: 'uz', theme: 'camo', pieces: null, evalBar: true, premove: true, dots: true, autoQueen: false,
  sound: true, coords: true, anim: true, tray: 'lost', level: 'normal',
  myElo: 1200, mode: 'bot', bot: 'bekzod', color: 'w', time: '10+0',
  netRated: true, netTime: '10+0', netColor: 'random',
};
export function read(key, fallback = null) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function write(key, value) {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

class Settings extends Emitter {
  #v = { ...DEFAULTS, ...read(KEY, {}) };
  get(k) { return this.#v[k]; }
  set(k, v) {
    if (this.#v[k] === v) return;
    this.#v[k] = v;
    write(KEY, this.#v);
    this.emit(k, v);
    this.emit('change', k);
  }
}
export const settings = new Settings();
