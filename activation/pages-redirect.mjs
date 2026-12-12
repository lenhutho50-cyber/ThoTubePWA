import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const current = dirname(fileURLToPath(import.meta.url));
const root = resolve(current, '..');
const destination = join(root, '.pages-release');
const configured = (await readFile(join(current, 'production-origin.txt'), 'utf8')).trim();
const target = new URL(configured);
if (target.protocol !== 'https:' || target.href !== target.origin + '/' ||
    !/^thotube-activation\.[a-z0-9-]+\.workers\.dev$/.test(target.hostname)) {
  throw new Error('Expected the verified Tho Tube HTTPS Worker origin');
}
await mkdir(join(destination, 'icons'), { recursive: true });
for (const name of ['favicon.png', 'thotube-logo.webp']) {
  await copyFile(join(root, 'icons', name), join(destination, 'icons', name));
}
await writeFile(join(destination, 'index.html'),
  '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<meta name="robots" content="noindex"><title>Tho Tube</title><meta http-equiv="refresh" content="0;url=' + target.href + '">' +
  '<link rel="icon" type="image/png" sizes="48x48" href="./icons/favicon.png?v=2">' +
  '<style>body{margin:0;min-height:100svh;display:grid;place-items:center;text-align:center;color-scheme:dark;background:#0f0f0f;font:16px system-ui}a{color:#fff}img{display:block;margin:auto}</style>' +
  '<body><main><img src="./icons/thotube-logo.webp?v=2" width="150" height="150" alt="Tho Tube">' +
  '<p><a href="' + target.href + '">Mở Tho Tube để kích hoạt</a></p></main></body></html>');
const sw = 'const TARGET = ' + JSON.stringify(target.href) + ';\n' +
  "self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));\n" +
  "self.addEventListener('activate', (event) => event.waitUntil((async () => {\n" +
  "  const old = (await caches.keys()).filter((key) => key.startsWith('thotube-pwa-'));\n" +
  "  await Promise.all(old.map((key) => caches.delete(key)));\n" +
  "  await self.clients.claim();\n" +
  "})()));\n" +
  "self.addEventListener('fetch', (event) => {\n" +
  "  if (event.request.mode === 'navigate' && event.request.url.startsWith(self.registration.scope)) {\n" +
  "    event.respondWith(Response.redirect(TARGET, 302));\n" +
  "  }\n" +
  "});\n";
await writeFile(join(destination, 'sw.js'), sw);
