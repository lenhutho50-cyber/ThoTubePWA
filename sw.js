const CACHE_PREFIX = 'thotube-pwa-';
const VERSION = '3.4.0';
const CACHE_NAME = CACHE_PREFIX + 'v' + VERSION + '-s1';
const ROOT = new URL('./', self.registration.scope);
const SHELL = [
  'index.html',
  'fonts/oswald.woff2',
  'styles.css?v=' + VERSION,
  'media-tools.js?v=' + VERSION,
  'mp3-worker.js?v=' + VERSION,
  'app.js?v=' + VERSION,
  'manifest.webmanifest?v=2',
  'icons/apple-touch-icon.png?v=2',
  'icons/favicon.png?v=2',
  'icons/icon-192.png?v=2',
  'icons/icon-512.png?v=2',
  'icons/thotube-logo.webp?v=2',
  'icons/thotube-donate-qr.png'
].map((path) => new URL(path, ROOT).href);
const INDEX = SHELL[0];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const index = await fetch(INDEX, { cache: 'reload' });
    if (!index.ok || !(await index.clone().text()).includes('app.js?v=' + VERSION)) {
      throw new Error('Incomplete Tho Tube release');
    }
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL.slice(1).map((url) => new Request(url, { cache: 'reload' })));
    await cache.put(INDEX, index);
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING'
      && event.source?.type === 'window'
      && event.source.url.startsWith(ROOT.href)) {
    event.waitUntil(self.skipWaiting());
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const releases = (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX));
    // Retain the immediately preceding shell for open documents during a manual update.
    const previous = releases.filter((key) => key !== CACHE_NAME).at(-1);
    await Promise.all(releases.filter((key) => key !== CACHE_NAME && key !== previous).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith(ROOT.href)) return;
  const url = new URL(req.url);
  const relative = url.pathname.slice(ROOT.pathname.length);
  const navigation = req.mode === 'navigate' && ['', 'index.html'].includes(relative);
  const asset = SHELL.includes(url.href);
  const versionedAsset = /^(?:app|media-tools|mp3-worker)\.js$|^styles\.css$|^vendor\/lamejs\.iife\.js$/.test(relative);
  if (!navigation && !asset && !versionedAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const current = await cache.match(navigation ? INDEX : req);
    if (current) return current;
    if (versionedAsset) {
      for (const name of (await caches.keys()).filter((key) => key.startsWith(CACHE_PREFIX))) {
        const archived = await (await caches.open(name)).match(req);
        if (archived) return archived;
      }
    }
    try {
      const network = await fetch(req);
      if (network.ok && relative === 'vendor/lamejs.iife.js') {
        cache.put(req, network.clone()).catch(() => {});
      }
      return network;
    } catch (_) {
      return new Response(null, { status: 503 });
    }
  })());
});
