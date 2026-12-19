// The driver link works without signal (#391). This worker serves only the proof-of-delivery page (scope /pod.html):
// it keeps a copy of the page and its icon, fetches a fresh page when there is signal, and falls back to the copy
// when there is none. It never touches requests to the team's server: the page itself keeps the capture on the
// phone and sends it when the connection returns.
const CACHE = 'pod-page-v1';
const FILES = ['/pod.html', '/favicon.svg', '/pod.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('pod-page-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !FILES.includes(url.pathname)) return;
  // the page: fresh when online, the kept copy when not; the token is after the #, so it never reaches the cache key
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(url.pathname, copy));
        }
        return r;
      })
      .catch(() => caches.match(url.pathname).then((r) => r || new Response('Offline, and this page was never opened here.', { status: 503, headers: { 'content-type': 'text/plain' } }))),
  );
});
