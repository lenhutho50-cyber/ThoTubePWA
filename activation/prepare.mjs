import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startupImages, startupLinks } from './startup-images.mjs';

const current = dirname(fileURLToPath(import.meta.url));
const root = resolve(current, '..');
const stage = join(current, '.app');
await mkdir(join(stage, 'icons'), { recursive: true });
await mkdir(join(stage, 'fonts'), { recursive: true });
await mkdir(join(stage, 'vendor'), { recursive: true });

for (const file of ['app.js', 'media-tools.js', 'mp3-worker.js', 'styles.css', 'fonts/oswald.woff2', 'fonts/OFL-Oswald.txt',
  'vendor/lamejs.iife.js', 'vendor/LICENSE-lamejs.txt',
  'manifest.webmanifest', 'icons/apple-touch-icon.png',
  'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/thotube-logo.webp', 'icons/thotube-donate-qr.png',
  ...startupImages.map(({ path }) => path)]) {
  await copyFile(join(root, file), join(stage, file));
}

const html = await readFile(join(root, 'index.html'), 'utf8');
await writeFile(join(stage, 'index.html'), html.replace('</head>', startupLinks + '\n  <script defer src="/session-guard.js"></script>\n</head>'));
await copyFile(join(current, 'session-guard.js'), join(stage, 'session-guard.js'));
const offlinePage = (await readFile(join(current, 'offline.html'), 'utf8')).replaceAll('\r\n', '\n');
const script = offlinePage.split('<script>')[1].split('</script>')[0];
const hash = createHash('sha256').update(script).digest('base64');
const worker = await readFile(join(current, 'private-sw.js'), 'utf8');
await writeFile(join(stage, 'sw.js'), 'const offlinePage = ' + JSON.stringify(offlinePage) + ';\n' + worker.replace('__HASH__', hash));
