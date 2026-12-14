'use strict';
const CACHE = 'orange-dango-tree-v2';
const FILES = [
  './', 'index.html', 'assets/scene-schema.js', 'assets/cloud-config.js', 'assets/scene-cloud.js', 'assets/scene-store.js', 'assets/scene-store.css',
  'data/latest.json', 'assets/characters/orange/front.webp', 'assets/characters/orange/side.webp',
  'assets/characters/orange/back.webp', 'assets/characters/orange/top.webp',
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
  'https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/dist/confetti.browser.min.js',
  'https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/hands.js'
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map(url => new Request(new URL(url, self.registration.scope), { mode: 'cors', cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('orange-dango-tree-') && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const own = url.origin === self.location.origin && url.href.startsWith(self.registration.scope);
  const dependency = FILES.some(file => file.startsWith('https:') && file === url.href);
  if (!own && !dependency) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    } catch (error) {
      const cached = await cache.match(event.request, { ignoreSearch: true });
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const home = await cache.match(new URL('index.html', self.registration.scope).href);
        if (home) return home;
      }
      throw error;
    }
  })());
});
