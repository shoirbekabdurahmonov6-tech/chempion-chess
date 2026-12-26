// Tiny event bus. Modules talk through events, so new features can listen in
// without touching the code that fires them.
export class Emitter {
  #map = new Map();
  on(type, fn) {
    if (!this.#map.has(type)) this.#map.set(type, new Set());
    this.#map.get(type).add(fn);
    return () => this.#map.get(type)?.delete(fn);
  }
  emit(type, data) {
    for (const fn of [...(this.#map.get(type) ?? [])]) fn(data);
  }
  clear() { this.#map.clear(); }
}
