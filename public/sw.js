const CACHE_NAME = 'lesscad-shell-v3';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/manifest.webmanifest', '/icons/icon.svg']).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept large WASM, workers, or DWG binary streams on mobile browsers
  if (
    url.pathname.startsWith('/workers/') ||
    url.pathname.startsWith('/wasm/') ||
    url.pathname.startsWith('/dwg/') ||
    url.pathname.startsWith('/pdf/') ||
    url.pathname.startsWith('/sheets/') ||
    url.pathname.endsWith('.wasm')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
