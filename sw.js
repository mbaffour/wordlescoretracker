/* Keeps the app working offline. Fresh files win when there is a connection; scores are never stored here. */
const CACHE = 'duel-app', FILES = ['./', 'index.html', 'style.css', 'logic.js', 'app.js', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url), font = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (e.request.method !== 'GET' || (url.origin !== location.origin && !font)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), saved = await cache.match(e.request, { ignoreSearch: !font });
    const fresh = fetch(e.request).then(res => { if (res.ok || res.type === 'opaque') e.waitUntil(cache.put(e.request, res.clone())); return res; });
    if (!saved) return fresh;
    fresh.catch(() => {});
    if (font) return saved;
    // On a slow or dead connection, open with the saved copy after three seconds
    return Promise.race([fresh.catch(() => saved), new Promise(r => setTimeout(r, 3000, saved))]);
  })());
});
