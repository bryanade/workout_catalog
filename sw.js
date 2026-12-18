// Offline support. Bump VERSION on every release so phones pick up the new files together.
const VERSION = '0.4.0';
const CACHE = `workout-catalog-${VERSION}`;
const ASSETS = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/db.js', './js/model.js', './js/store.js', './js/ui.js', './js/transfer.js', './js/chart.js', './js/merge.js', './js/sync.js',
  './js/views/catalog.js', './js/views/program.js', './js/views/editor.js', './js/views/log.js',
  './js/views/history.js', './js/views/exercises.js', './js/views/settings.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 'reload' skips the HTTP cache so a release is fetched fresh and whole.
    await cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('./index.html') : null);
    if (hit) return hit;
    try { return await fetch(req); }
    catch { return new Response('Offline', { status: 503, statusText: 'Offline' }); }
  })());
});
