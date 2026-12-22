'use strict';
const CACHE = 'cardiozen-v1.0.3';
const RESOURCES = [
  './',
  './index.html',
  './styles.css',
  './catalog.js',
  './audio.js',
  './app.js',
  './manifest.webmanifest',
  './credits.html',
  './assets/icon-192.png',
  './assets/icon-512.png',
  ...['ocean', 'forest', 'rain', 'night', 'zen', 'mountain', 'clouds'].map(
    (n) => `./assets/images/${n}.jpg`,
  ),
  ...[
    'ocean',
    'birds',
    'wind',
    'rain',
    'water',
    'brook',
    'piano',
    'ambient',
    'cloud',
    'aerial',
  ].map((n) => `./assets/audio/${n}.mp3`),
];
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(RESOURCES))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('cardiozen-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (event) => {
  if (
    event.request.method !== 'GET' ||
    new URL(event.request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE),
        cached = await cache.match(event.request, { ignoreSearch: true });
      if (cached) {
        const range = event.request.headers.get('range');
        if (range) {
          const blob = await cached.blob();
          const match = /^bytes=(\d*)-(\d*)$/.exec(range);
          if (!match)
            return new Response(null, {
              status: 416,
              headers: { 'Content-Range': `bytes */${blob.size}` },
            });
          const start = match[1]
              ? Number(match[1])
              : Math.max(0, blob.size - Number(match[2])),
            end =
              match[1] && match[2] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1;
          if (start >= blob.size || start > end)
            return new Response(null, {
              status: 416,
              headers: { 'Content-Range': `bytes */${blob.size}` },
            });
          return new Response(blob.slice(start, end + 1), {
            status: 206,
            headers: {
              'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
              'Content-Range': `bytes ${start}-${end}/${blob.size}`,
              'Content-Length': String(end - start + 1),
              'Accept-Ranges': 'bytes',
            },
          });
        }
        return cached;
      }
      try {
        return await fetch(event.request);
      } catch {
        if (event.request.mode === 'navigate') return cache.match('./index.html');
        return new Response('Ressource indisponible hors connexion', { status: 503 });
      }
    })(),
  );
});
