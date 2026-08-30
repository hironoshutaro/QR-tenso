const CACHE_NAME = 'qr-relay-v1.0.0';
const APP_SHELL = ['./', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );

      const cache = await caches.open(CACHE_NAME);
      const pageResponse = await fetch('./');
      if (pageResponse.ok) {
        const html = await pageResponse.clone().text();
        const assetUrls = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)]
          .map((match) => new URL(match[1], self.registration.scope))
          .filter(
            (url) =>
              url.origin === self.location.origin &&
              url.href.startsWith(self.registration.scope),
          )
          .map((url) => url.href);
        await Promise.all(
          assetUrls.map(async (url) => {
            try {
              const response = await fetch(url);
              if (response.ok) await cache.put(url, response);
            } catch {
              // Individual optional assets must not prevent offline activation.
            }
          }),
        );
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !url.href.startsWith(self.registration.scope)
  )
    return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok)
            (await caches.open(CACHE_NAME)).put('./', response.clone());
          return response;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then(async (response) => {
          if (response.ok)
            (await caches.open(CACHE_NAME)).put(request, response.clone());
          return response;
        }),
    ),
  );
});
