import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const current = dirname(fileURLToPath(import.meta.url));
const root = resolve(current, '..');
const stage = join(current, '.app');
await mkdir(join(stage, 'icons'), { recursive: true });

for (const file of ['app.js', 'styles.css', 'manifest.webmanifest', 'icons/apple-touch-icon.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/thotube-logo.png', 'icons/thotube-donate-qr.png']) {
  await copyFile(join(root, file), join(stage, file));
}

const html = await readFile(join(root, 'index.html'), 'utf8');
await writeFile(join(stage, 'index.html'), html.replace('</head>', '  <script defer src="/session-guard.js"></script>\n</head>'));
await copyFile(join(current, 'session-guard.js'), join(stage, 'session-guard.js'));
await copyFile(join(current, 'private-sw.js'), join(stage, 'sw.js'));
