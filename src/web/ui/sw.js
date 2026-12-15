/* ==================================================================
   ANIMATRIXX-MD · service worker
   ==================================================================
   Deliberately tiny. The panel is a single-page app talking to a live
   local process, so caching the *data* is wrong — you would stare at a
   stale dashboard. What we cache is the shell (HTML/CSS/JS/icons) so the
   panel still opens instantly when the phone is on a bad connection.

   Strategy:
     · shell assets  → stale-while-revalidate
     · /api/*        → never cached, straight to the network
     · navigation    → network first, fall back to the cached shell
   ================================================================== */

const VERSION = 'amx-v3.1';
const SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only ever handle our own origin, GET only.
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Live data and streams: never cached.
  if (url.pathname.startsWith('/api/') || url.pathname === '/health') return;

  // Navigations: network first so a deploy is picked up immediately.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html').then((r) => r ?? Response.error()))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached ?? Response.error());
      return cached ?? network;
    })
  );
});
