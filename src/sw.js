/* HamPrep service worker: precache everything on install, serve cache-first.
   CACHE and ASSETS are filled in by build.py. */
const CACHE = '__CACHE__';
const ASSETS = __ASSETS__;

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('hamprep-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(c => c.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).catch(() => req.mode === 'navigate' ? c.match('./index.html') : Response.error());
    }))
  );
});

self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'status' || !e.ports || !e.ports[0]) return;
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(ASSETS.map(u => c.match(u))))
      .then(found => e.ports[0].postMessage({ version: CACHE, total: ASSETS.length, cached: found.filter(Boolean).length }))
  );
});
