// Offline copy of the hosted app. `npm run release` fills in VERSION and FILES.
// A new version is downloaded whole in the background and takes over when the
// player agrees (or on the next start), so old and new files never mix.
const VERSION = 'ccuz-40a4f43b6e';
const FILES = [
  './',
  'manifest.webmanifest',
  'assets/apple-touch-icon.png',
  'assets/fonts/dseg7.woff2',
  'assets/fonts/roboto-condensed.woff2',
  'assets/google-g.svg',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable-512.png',
  'assets/icon.svg',
  'data/openings.txt',
  'src/app/branch.js',
  'src/app/designs.js',
  'src/app/dialogs.js',
  'src/app/live.js',
  'src/app/online.js',
  'src/app/play.js',
  'src/app/review.js',
  'src/app/watch.js',
  'src/core/board-map.js',
  'src/core/clock.js',
  'src/core/emitter.js',
  'src/core/eval-math.js',
  'src/core/hash.js',
  'src/core/ladder.js',
  'src/core/names.js',
  'src/core/openings.js',
  'src/core/premove.js',
  'src/engine/bots.js',
  'src/engine/evaluate.js',
  'src/engine/human-worker.js',
  'src/engine/human.js',
  'src/engine/service.js',
  'src/engine/uci.js',
  'src/game/pgn.js',
  'src/game/session.js',
  'src/i18n/index.js',
  'src/i18n/uz.js',
  'src/main.js',
  'src/net/account.js',
  'src/net/config.js',
  'src/net/line.js',
  'src/net/room.js',
  'src/net/watch.js',
  'src/platform.js',
  'src/review/analyze.js',
  'src/review/classify.js',
  'src/review/coach.js',
  'src/review/live.js',
  'src/review/rating.js',
  'src/review/skill.js',
  'src/storage/db.js',
  'src/storage/settings.js',
  'src/themes/format.js',
  'src/themes/import.js',
  'src/themes/registry.js',
  'src/ui/board.js',
  'src/ui/dom.js',
  'src/ui/evalbar.js',
  'src/ui/graph.js',
  'src/ui/movelist.js',
  'src/ui/playerbar.js',
  'src/ui/sound.js',
  'styles/base.css',
  'styles/board.css',
  'styles/dialogs.css',
  'styles/panel.css',
  'themes/camo/bB.webp',
  'themes/camo/bK.webp',
  'themes/camo/bN.webp',
  'themes/camo/bP.webp',
  'themes/camo/bQ.webp',
  'themes/camo/bR.webp',
  'themes/camo/backdrop.webp',
  'themes/camo/board.webp',
  'themes/camo/theme.json',
  'themes/camo/wB.webp',
  'themes/camo/wK.webp',
  'themes/camo/wN.webp',
  'themes/camo/wP.webp',
  'themes/camo/wQ.webp',
  'themes/camo/wR.webp',
  'themes/classic/bB.webp',
  'themes/classic/bK.webp',
  'themes/classic/bN.webp',
  'themes/classic/bP.webp',
  'themes/classic/bQ.webp',
  'themes/classic/bR.webp',
  'themes/classic/board.webp',
  'themes/classic/theme.json',
  'themes/classic/wB.webp',
  'themes/classic/wK.webp',
  'themes/classic/wN.webp',
  'themes/classic/wP.webp',
  'themes/classic/wQ.webp',
  'themes/classic/wR.webp',
  'themes/slate/bB.webp',
  'themes/slate/bK.webp',
  'themes/slate/bN.webp',
  'themes/slate/bP.webp',
  'themes/slate/bQ.webp',
  'themes/slate/bR.webp',
  'themes/slate/theme.json',
  'themes/slate/wB.webp',
  'themes/slate/wK.webp',
  'themes/slate/wN.webp',
  'themes/slate/wP.webp',
  'themes/slate/wQ.webp',
  'themes/slate/wR.webp',
  'vendor/chess.js',
  'vendor/maia/maia-1100.bin',
  'vendor/maia/maia-1900.bin',
  'vendor/stockfish/stockfish.wasm',
  'vendor/stockfish/stockfish.wasm.js',
  'vendor/stockfish-19/stockfish-19-lite-single.js',
  'vendor/stockfish-19/stockfish-19-lite-single.wasm',
  'vendor/stockfish-19/stockfish-19-lite.js',
  'vendor/stockfish-19/stockfish-19-lite.wasm',
  'vendor/uqr.js',
];

// GitHub Pages cannot send these two headers itself. With them the page is cut off from other sites,
// and only then does the browser let the engine use several cores (the page can ask `crossOriginIsolated`).
// Only for Chrome, Edge and their relatives, where this has been tried; the others go on with one core.
const APART = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
const TRIED = /Chrome\//.test(navigator.userAgent) && !/; wv\)/.test(navigator.userAgent);
function apart(r) {
  if (!TRIED) return r;
  const headers = new Headers(r.headers);
  for (const k in APART) headers.set(k, APART[k]);
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}

self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' }))))));
self.addEventListener('message', e => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('ccuz-') && k !== VERSION).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname) ? './' : e.request, { ignoreSearch: true });
    if (hit) return apart(hit);
    const r = await fetch(e.request);
    if (r.ok && url.pathname.includes('/vendor/')) cache.put(e.request, r.clone());        // the rarely needed fallback engine
    return apart(r);
  })());
});
