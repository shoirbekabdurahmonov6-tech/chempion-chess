// Deadline-based chess clock: accurate even when timers are throttled.
import { Emitter } from './emitter.js';

export class Clock extends Emitter {
  /** @param {{base:number, inc:number}} tc milliseconds */
  constructor(tc, left = { w: tc.base, b: tc.base }) {
    super();
    this.inc = tc.inc;
    this.left = { ...left };
    this.running = null;
    this.since = 0;
  }
  remaining(color) {
    const used = this.running === color ? performance.now() - this.since : 0;
    return Math.max(0, this.left[color] - used);
  }
  start(color) {
    this.stop();
    this.running = color;
    this.since = performance.now();
    this.timer = setInterval(() => {
      this.emit('tick');
      if (this.remaining(color) <= 0) { this.stop(); this.emit('flag', color); }
    }, 100);
  }
  /** Called when `color` has just moved. */
  press(color) {
    if (this.running === color) { this.stop(); this.left[color] += this.inc; }
    this.start(color === 'w' ? 'b' : 'w');
  }
  /** Takes over the time as the server has measured it. */
  sync(color, ms) {
    this.left[color] = ms;
    if (this.running === color) this.since = performance.now();
  }
  stop() {
    if (this.running) this.left[this.running] = this.remaining(this.running);
    this.running = null;
    clearInterval(this.timer);
  }
}

export function formatClock(ms) {
  if (ms < 20000) {
    const t = Math.ceil(ms / 100) / 10;
    return `00:${t < 10 ? '0' : ''}${t.toFixed(1)}`;
  }
  const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600);
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
