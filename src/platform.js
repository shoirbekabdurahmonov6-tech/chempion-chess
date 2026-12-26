// Everything that differs between hosts (website, installed app, Claude preview).
export async function saveFile(filename, text, type = 'application/json') {
  if (window.claude?.use) {
    const d = await window.claude.use('downloads').catch(() => null);
    if (d) { await d.save({ filename, data: new Blob([text], { type }) }); return true; }
    return false;
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** Offline support when the app is hosted on its own site. `onUpdate(apply)` runs when a newer version has been downloaded. */
export async function registerOffline(onUpdate) {
  const sw = navigator.serviceWorker;
  if (!sw || location.protocol !== 'https:' || window.claude) return;
  const installed = !!sw.controller;          // false on the very first visit
  let reloading = false;
  sw.addEventListener('controllerchange', () => { if (installed && !reloading) { reloading = true; location.reload(); } });
  try {
    const reg = await sw.register('sw.js');
    const offer = w => { if (w && installed) onUpdate(() => w.postMessage('update')); };
    offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  } catch (e) { console.warn('offline copy unavailable', e); }
}

/** A browser inside another app (Telegram, Instagram): Google lets nobody sign in there. Only a hint, these names change. */
export const insideApp = () => /; wv\)|FBA[NV]|Instagram|Telegram/.test(navigator.userAgent);

/** Full screen, where the browser allows it (not on iPhone). */
export const canFullscreen = () => !!document.fullscreenEnabled;
export const toggleFullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});

let promptEvent = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEvent = e; });
addEventListener('appinstalled', () => { promptEvent = null; });
const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** How this browser can put the app on the home screen: 'prompt', 'manual' (iPhone, by hand) or null. */
export function installWay() {
  if (window.claude || matchMedia('(display-mode: standalone)').matches || navigator.standalone) return null;
  return promptEvent ? 'prompt' : isApple() && location.protocol === 'https:' ? 'manual' : null;
}
export function install() { const e = promptEvent; promptEvent = null; return e?.prompt(); }

/**
 * Tells `fn` when the player turns to another tab, window or app (true) and when they are back (false).
 * A page cannot see more than that: no screenshots, and no windows that never take the focus.
 * In doubt the player is here. Returns a function that ends the watch.
 */
export function watchPresence(fn) {
  let out = false, timer;
  const tell = v => { clearTimeout(timer); if (v !== out) fn(out = v); }, look = () => tell(document.hidden), here = () => tell(false);
  const watch = {
    visibilitychange: look, pageshow: look, focus: look, pointerdown: here, keydown: here, pagehide: () => tell(true),
    // Another window beside this one. A message that pops up for a moment is not leaving.
    blur() { clearTimeout(timer); timer = setTimeout(() => document.hasFocus() || tell(true), 1000); },
  };
  for (const [e, f] of Object.entries(watch)) addEventListener(e, f, true);
  look();
  return () => { clearTimeout(timer); for (const [e, f] of Object.entries(watch)) removeEventListener(e, f, true); };
}

let lock = null, awake = false;
/** Keeps the screen of a phone on while somebody waits for an opponent's move. */
export function keepAwake(on) {
  awake = on;
  if (on) hold(); else { lock?.release().catch(() => {}); lock = null; }
}
async function hold() {
  if (!awake || lock || document.hidden) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { /* not allowed, or an old browser */ }
}
document.addEventListener('visibilitychange', hold);
