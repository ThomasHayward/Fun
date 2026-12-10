// Offline support. Network first, so a new version shows up on the next load;
// the cached copy is used only when the network is unavailable.
// Loaded as a classic script (not a module), so no imports/exports here.
const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE = 'bugs-and-drugs-v6';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.json',
  'app.js', 'store.js', 'rewards.js', 'drugs.js', 'abx.js', 'util.js', 'trainer.js', 'trainer-data.js', 'study.js', 'course-data.js', 'sim.js', 'sim-data.js',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

sw.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  sw.skipWaiting();
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  sw.clients.claim();
});

sw.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const res = await fetch(e.request, { cache: 'no-cache' });
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      } catch {
        return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
      }
    })
  );
});
