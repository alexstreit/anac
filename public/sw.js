/* Offline support: cache the app and the scenario files after the first visit. */
const CACHE = 'anacreon-v1';
const SCENARIOS = ['INTRO', 'IMPERIUM', 'TRINITY', 'AFTERMAT', 'ARRONAX', 'EASTWEST', 'FENCES', 'JAKARTA', 'PERIPHER', 'GAUNTLET', 'AWAKEN', 'Nebula'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(['./', ...SCENARIOS.map((s) => `./scenarios/${s}.SCN`)]))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  // Network first, so a new version is picked up when online; the cache is the offline fallback.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((hit) => hit || caches.match('./'))),
  );
});
