'use strict';

const CACHE_PREFIX = 'school-air-action-planner-';
const CACHE_NAME = 'school-air-action-planner-v2026-12-30-v11';
const ASSETS = [
  './',
  'index.html',
  'styles.css',
  'js/core.js',
  'js/budget-curve.js',
  'js/stress-test.js',
  'js/smoke-day.js',
  'js/memo-builder.js',
  'js/tco-panel.js',
  'js/equity-sensitivity.js',
  'js/funding-explorer.js',
  'js/i18n.js',
  'js/app.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(ASSETS.map((asset) => new Request(asset, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/* Navigation-only offline fallback. Only page navigations (event.request.mode ===
   'navigate') are served network-first with a cache fallback, using ignoreSearch so a
   navigation with any query string still resolves to the precached shell. All other
   same-origin GETs (scripts, styles) are served from the precache when present and
   otherwise fetched from the network without being written to the cache, so arbitrary
   same-origin responses are never cached forever. */
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(event.request);
      } catch (error) {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match('index.html', { ignoreSearch: true });
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request, { ignoreSearch: false });
    if (cached) return cached;
    return fetch(event.request);
  })());
});
