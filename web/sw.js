const scope = new URL(self.registration.scope);
const cachePrefix = 'playlines-shell-' + encodeURIComponent(scope.pathname) + '-';
const cacheName = cachePrefix + '__REVISION__';
const entries = (/* PRECACHE */ []).map(path => new URL(path.slice(1) || './', scope).pathname);
const paths = new Set(entries);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await Promise.all(entries.map(async path => {
      // An updating browser can still hold HTTP responses from the prior shell.
      const url = new URL(path, scope);
      url.searchParams.set('build', cacheName);
      const response = await fetch(url, {cache:'reload'});
      if (!response.ok) throw new Error(`Unable to cache ${path}`);
      await cache.put(path, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((name) => name.startsWith(cachePrefix) && name !== cacheName)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !paths.has(url.pathname)) return;
  event.respondWith((async () => {
    try {
      return await fetch(request);
    } catch {
      const cache = await caches.open(cacheName);
      return await cache.match(url.pathname) || Response.error();
    }
  })());
});
