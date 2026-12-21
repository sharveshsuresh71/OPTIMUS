/* OPTIMUS service worker: caches the app shell so it opens offline. Bump VERSION when files change. */
const VERSION = 'optimus-v10-0';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'icon.svg',
  'src/styles.css', 'src/core.js', 'src/features.js', 'src/v3.js', 'src/wiki.js', 'src/plugins.js',
  'src/zip.js', 'src/publish.js', 'src/vault-fs.js', 'src/ui.js', 'src/auth.js', 'src/assistant.js', 'src/cloud.js', 'src/app.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache API calls: the cloud copy must always be fresh.
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(VERSION).then((c) => c.put(e.request, copy)).catch(() => {});
    return res;
  }).catch(() => caches.match('index.html'))));
});
