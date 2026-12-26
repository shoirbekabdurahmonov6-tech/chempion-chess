// IndexedDB wrapper: stores "games" and "themes". Falls back to memory.
const NAME = 'ccuz', VERSION = 1, STORES = ['games', 'themes'];
const memory = { games: new Map(), themes: new Map() };
let opening;

function open() {
  return opening ??= new Promise(resolve => {
    try {
      const r = indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}
async function run(store, mode, fn) {
  const db = await open();
  if (!db) throw new Error('no-idb');
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const db = {
  /** Resolves true when saved for good, false when kept only in memory. */
  async put(store, item) {
    memory[store].set(item.id, item);
    try { await run(store, 'readwrite', s => s.put(item)); return true; } catch { return false; }
  },
  async all(store) {
    try { return await run(store, 'readonly', s => s.getAll()); } catch { return [...memory[store].values()]; }
  },
  async get(store, id) {
    try { return await run(store, 'readonly', s => s.get(id)); } catch { return memory[store].get(id); }
  },
  async remove(store, id) {
    memory[store].delete(id);
    try { await run(store, 'readwrite', s => s.delete(id)); } catch { /* memory only */ }
  },
};
