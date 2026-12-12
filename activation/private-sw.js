// ThoTube branding release 2. Authenticated content stays network-only.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = (await caches.keys()).filter((key) => key.startsWith('thotube-pwa-'));
    await Promise.all(keys.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});
