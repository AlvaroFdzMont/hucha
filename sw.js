/* Red primero (3 s) y, si no hay, la copia guardada. Subir el número al cambiar archivos. */
const CACHE = 'hucha-v1';
const FILES = ['./', 'app.css', 'app.js', 'coins.js', 'config.js', 'inter.woff2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('hucha-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = e.request.mode === 'navigate' ? './' : e.request;
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
    net.catch(() => {});
    const old = await c.match(key, { ignoreSearch: true });
    if (!old) return net;
    return Promise.race([net.catch(() => old), new Promise(r => setTimeout(() => r(old), 3000))]);
  })());
});
