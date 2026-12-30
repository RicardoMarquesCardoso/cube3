// Keeps the app's own files at hand. The page is always fetched from the network first, so a new version is
// picked up at once; files whose name or query carries a content hash never change and come from the cache.
// Nothing from other origins (the server, the database, the CDN) is touched.
const CACHE = 'cube3-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

async function keep(req, res) {
  if (res.status === 200) { const c = await caches.open(CACHE); await c.put(req, res.clone()); await prune(c, req.url); }
  return res;
}
// an older version of the same file (app.js?v=…) is dropped when the new one is stored
async function prune(c, url) {
  const u = new URL(url);
  for (const k of await c.keys()) { const o = new URL(k.url); if (o.pathname === u.pathname && o.search !== u.search && u.search.startsWith('?v=')) await c.delete(k); }
}

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => keep(req, r)).catch(async () => (await caches.match(req, { ignoreSearch: true })) ?? Response.error()));
  } else if (url.search.startsWith('?v=') || url.pathname.includes('/portraits/')) {
    e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req).then((r) => keep(req, r))));
  }
});

// tapping the "your table is free" notification brings the app back
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs.length ? cs[0].focus() : self.clients.openWindow('./'))));
});
