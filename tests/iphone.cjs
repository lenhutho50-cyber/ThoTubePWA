// Run node activation/prepare.mjs first. No production accounts or third-party requests.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');
const root = path.resolve(__dirname, '../activation/.app');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
let offline = false;
const server = http.createServer(async (req, res) => {
  if (offline) return req.socket.destroy();
  let file = new URL(req.url, 'http://localhost').pathname;
  if (file === '/session') return res.writeHead(204, { 'X-ThoTube-Version': '3.4.0' }).end();
  if (file === '/') file = '/index.html';
  if (!/^\/[.\w/-]+$/.test(file) || file.includes('..')) return res.writeHead(404).end();
  try {
    const body = await fs.readFile(path.join(root, file));
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] || 'application/octet-stream',
      'Cache-Control': 'private, no-store', Connection: 'close' }).end(body);
  } catch { res.writeHead(404).end(); }
});
async function run(engine) {
  const browser = await engine.launch(engine === chromium && process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const ctx = await browser.newContext({ ...devices['iPhone 15'] });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on('pageerror', err => errors.push(err.message));
    p.on('console', msg => { if (/Content Security Policy/.test(msg.text())) errors.push(msg.text()); });
    await ctx.route('https://**/*', r => r.abort());
    await p.goto('http://127.0.0.1:' + server.address().port + '/');
    await p.waitForFunction(() => navigator.serviceWorker.controller);
    assert.equal(await p.locator('#donateModal img').getAttribute('src'), null);
    await p.evaluate(async () => {
      const bytes = new ArrayBuffer(44 + 44100 * 4 * 2);
      const view = new DataView(bytes);
      const write = (offset, text) => new Uint8Array(bytes, offset, text.length).set(new TextEncoder().encode(text));
      write(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); write(8, 'WAVEfmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
      view.setUint32(24, 44100, true); view.setUint32(28, 176400, true); view.setUint16(32, 4, true);
      view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, bytes.byteLength - 44, true);
      await new Promise((resolve, reject) => {
        const open = indexedDB.open('ThoTubeOfflineDB', 1);
        open.onupgradeneeded = () => {
          open.result.createObjectStore('media', { keyPath: 'id' }).put({
            id: 'legacy', title: 'V3.3', size: bytes.byteLength, bytes, format: 'wav', mimeType: 'audio/wav', createdAt: 1
          });
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => { open.result.close(); resolve(); };
      });
    });
    const result = await p.evaluate(async () => {
      const { offlineStore: store, convertBlobToMp3 } = window.ThoTubeMedia;
      const old = await store.get('legacy');
      const mp3 = await convertBlobToMp3(old.blob, { title: 'Thử MP3' });
      await store.save({ id: 'new', title: 'Mới', blob: mp3.blob });
      const list = await store.list();
      const size = (await store.get('new')).blob.size;
      await store.remove('new');
      window.reads = 0;
      const read = store.list.bind(store);
      store.list = () => { ++window.reads; return read(); };
      return [old.blob.size, mp3.engine, size > 1000, list.length, list.every(x => !x.blob && !x.bytes), (await read()).length, await store.get('new')];
    });
    assert.deepEqual(result, [352844, 'worker', true, 2, true, 1, null]);
    await p.locator('#floatingMenuBtn').click();
    await p.locator('[data-fn="localfile"]').click();
    await p.locator('#offListWrap .dc-job-title').waitFor();
    const input = p.locator('#offSearchInput');
    await input.pressSequentially('other');
    await p.locator('#offListWrap .dc-job-title').waitFor({ state:'detached' });
    await input.fill('V3.3');
    await p.locator('#offListWrap .dc-job-title').waitFor();
    assert.equal(await p.evaluate(() => window.reads), 1);
    await p.locator('#offListWrap').getByText('Phát', { exact: true }).click();
    await p.waitForFunction(() => document.getElementById('nativeVideoPlayer').readyState >= 1);
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('thotube:version', { detail: '3.4.1' })));
    await p.locator('#updateBanner').waitFor();
    await p.locator('#applyUpdateBtn').click();
    await p.locator('#watchSection[data-mode=native]').waitFor();
    console.log(engine.name(), 'migration, MP3 worker, catalog-only search, playback and update guard passed');
    offline = true;
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.locator('#list button').click();
    await p.waitForFunction(() => document.querySelector('video').readyState >= 1);
    offline = false;
    await p.locator('a[href="/"]').click();
    await p.locator('#brandHomeBtn').waitFor();
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'offline player and reconnect passed');
  } finally { offline = false; await browser.close(); }
}
server.listen(0, '127.0.0.1', async () => {
  try {
    for (const engine of [chromium, webkit]) {
      if (!process.env.TEST_BROWSER || process.env.TEST_BROWSER === engine.name()) await run(engine);
    }
  } catch (err) { console.error(err); process.exitCode = 1; }
  finally { server.close(); }
});
