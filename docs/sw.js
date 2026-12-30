/* Réseau d'abord (pour recevoir les mises à jour), copie locale si pas d'Internet. */
const FILES = ['./', 'index.html', 'app.js', 'dash.js', 'proto.js', 'extras.js', 'lang.js', 'manifest.webmanifest', 'icon180.png', 'icon512.png', 'fonts/r400.woff', 'fonts/r700.woff', 'fonts/c700.woff', 'fonts/c700i.woff'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open('kk').then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open('kk').then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
