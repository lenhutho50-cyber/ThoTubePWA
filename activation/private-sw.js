// ThoTube branding release 2. Authenticated content stays network-only.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = (await caches.keys()).filter((key) => key.startsWith('thotube-pwa-'));
    await Promise.all(keys.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// No app assets, session responses or remote media are cached. Only failed
// document navigations can show the isolated, read-only on-device player.
self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || req.mode !== 'navigate' || url.origin !== self.location.origin ||
      !['/', '/index.html'].includes(url.pathname)) return;
  event.respondWith(fetch(req).catch(() => new Response(offlinePage, {
    headers: {
      'Content-Type': 'text/html;charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'sha256-__HASH__'; media-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    }
  })));
});
