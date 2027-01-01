// Run node activation/prepare.mjs first. No production accounts or third-party requests.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');
const phone = process.env.THOTUBE_PHONE;
if (phone) assert.ok(devices[phone] && devices[phone+' landscape'], 'Unknown phone profile');
const root = path.resolve(__dirname, '../activation/.app');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
let offline = false;
const server = http.createServer(async (req, res) => {
  if (offline) return req.socket.destroy();
  let file = new URL(req.url, 'http://localhost').pathname;
  if (file === '/session') return res.writeHead(204, { 'X-ThoTube-Version': '4.4.0' }).end();
  if (file === '/') file = '/index.html';
  if (!/^\/[.\w/-]+$/.test(file) || file.includes('..')) return res.writeHead(404).end();
  try {
    const body = await fs.readFile(path.join(root, file));
    res.writeHead(200, { 'Content-Type': types[file.split('.').pop()] || 'application/octet-stream',
      'Cache-Control': 'private, no-store', Connection: 'close' }).end(body);
  } catch { res.writeHead(404).end(); }
});
async function practice(p) {
  const capture = async name => {
    if (process.env.THOTUBE_QA_SCREENSHOTS)
      await p.screenshot({path:path.join(process.env.THOTUBE_QA_SCREENSHOTS, name + '.png'), scale:'css'});
  };
  await p.setViewportSize(devices[phone || 'iPhone 17'].viewport);
  const wav=Buffer.alloc(960044);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24); wav.writeUInt32LE(16000,28); wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(wav.length-44,40);
  const media = p.locator('#nativeAudioPlayer');
  await p.locator('#libraryShortcut').click();
  await p.locator('#offPickFilesBtn').waitFor();
  await p.locator('#localAudioInput').setInputFiles(['Đường về nhà','Khúc hát mùa hè','Ngày mới'].map(t=>({name:t+'.wav',mimeType:'audio/wav',buffer:wav})));
  await p.locator('#audioDeck').waitFor();
  await p.waitForFunction(()=>!document.querySelector('#nativeAudioPlayer').paused);
  assert.ok(await p.locator('#watchOfficial').isHidden());
  await capture('audio');
  await p.locator('#minimizeWatchBtn').click();
  await p.locator('#miniPlayerBar').waitFor();
  assert.ok(await p.locator('#playerStage').isHidden());
  assert.ok(await media.evaluate(el=>!el.paused));
  await p.locator('#miniPlayerInfo').click();
  await p.locator('#audioDeck').waitFor();
  // Exercise the app lifecycle, without pretending to suspend a real iOS process.
  await p.evaluate(()=>{
    window.qaBackground=hidden=>{
      if (hidden) Object.defineProperty(document,'hidden',{configurable:true,value:true});
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new PageTransitionEvent(hidden?'pagehide':'pageshow',{persisted:true}));
    };
  });
  const before=await media.evaluate(el=>[el.currentSrc,el.currentTime]);
  await p.evaluate(()=>qaBackground(true));
  await p.context().setOffline(true);
  await p.waitForTimeout(1200);
  await p.context().setOffline(false);
  await p.evaluate(()=>qaBackground(false));
  assert.equal(await media.evaluate(el=>el.currentSrc),before[0]);
  assert.ok(await media.evaluate(el=>!el.paused && el.currentTime)>before[1]+0.5);
  console.log('Silent WAV advanced during simulated background and offline handoff');
  await p.setViewportSize({width:320,height:568});
  const box=await p.locator('#deckNext').boundingBox();
  assert.ok(box && box.x+box.width<=320);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=320));
  await p.setViewportSize(devices[phone || 'iPhone 17'].viewport);
  await p.locator('#deckPlay').click();
  assert.ok(await media.evaluate(e=>e.paused));
  await p.evaluate(()=>{qaBackground(true);qaBackground(false);delete window.qaBackground;});
  assert.ok(await media.evaluate(el=>el.paused));
  await media.evaluate(e=>e.currentTime=4);
  await p.locator('#practiceLoop').click();
  await media.evaluate(e=>e.currentTime=7);
  await p.locator('#practiceLoop').click();
  await p.locator('#deckPlay').click();
  await media.evaluate(e=>e.currentTime=7.1);
  await p.waitForFunction(()=>document.querySelector('#nativeAudioPlayer').currentTime < 6);
  assert.ok(await media.evaluate(e=>e.currentTime>=4));
  await capture('loop');
  await p.locator('[data-tool=pitch]').click();
  await p.locator('#pitchUp').click();
  assert.ok(await media.evaluate(e=>e.playbackRate>1.05));
  await p.locator('#closeSubModalBtn').click();
  await p.locator('[data-tool=speed]').click();
  await p.locator('[data-sp="0.9"]').click();
  assert.ok(await media.evaluate(e=>Math.abs(e.playbackRate-0.9)<0.01));
  await p.locator('#closeSubModalBtn').click();
  await p.locator('#localListBtn').click();
  await p.locator('#offListWrap .queue-next').first().waitFor();
  if (process.env.THOTUBE_QA_SCREENSHOTS) await p.waitForTimeout(2500);
  await capture('library');
  await p.locator('#offSearchInput').fill('ngay moi');
  await p.waitForFunction(()=>document.querySelectorAll('#offListWrap .dc-job-title').length===1);
  await p.locator('.queue-next').click();
  await p.locator('#closeSubModalBtn').click();
  assert.match(await p.locator('#localNextTitle').innerText(),/Ngày mới/);
  await p.locator('#practiceLoop').click();
  await p.locator('#localListBtn').click();
  await p.locator('[data-off-filter=queue]').click();
  await media.evaluate(e=>e.currentTime=e.duration);
  await p.waitForFunction(()=>document.querySelector('#deckTitle').textContent==='Ngày mới');
  await p.locator('#offListWrap .active').filter({hasText:'Ngày mới'}).waitFor({timeout:2500});
  await p.locator('#closeSubModalBtn').click();
  await p.locator('#deckPrev').click();
  await p.waitForFunction(()=>document.querySelector('#deckTitle').textContent==='Đường về nhà');
  await p.locator('#practiceLoop').click();
  await p.locator('#deckNext').click();
  await p.waitForFunction(()=>document.querySelector('#deckTitle').textContent==='Ngày mới');
  assert.ok(await p.locator('#loopNote').isHidden());
  await p.locator('#localListBtn').click();
  await p.locator('[data-off-filter=queue]').click();
  await p.waitForFunction(()=>document.querySelectorAll('#offListWrap .dc-job-title').length===3);
  assert.deepEqual(await p.locator('#offListWrap .dc-job-title').allTextContents(),['Đường về nhà','▶ Ngày mới','Khúc hát mùa hè']);
  await p.locator('#offListWrap .active').getByText('Lưu offline',{exact:true}).click();
  await p.waitForFunction(async()=> (await window.ThoTubeMedia.offlineStore.list()).some(f=>f.title==='Ngày mới'));
  await p.locator('#closeSubModalBtn').click();
  await p.locator('#minimizeWatchBtn').click();
  await media.evaluate(e=>e.currentTime=e.duration);
  await p.waitForFunction(()=>document.querySelector('#miniPlayerTitle').textContent==='Khúc hát mùa hè');
  assert.ok(await p.locator('#miniPlayerBar').isVisible());
  await p.locator('#miniPlayerInfo').click();
  await p.setViewportSize(devices[(phone || 'iPhone 17')+' landscape'].viewport);
  await p.locator('#exitFullscreenBtn').waitFor();
  if (process.env.THOTUBE_QA_SCREENSHOTS) await p.waitForTimeout(2500);
  await capture('local-landscape');
  await p.setViewportSize(devices[phone || 'iPhone 17'].viewport);
  await p.locator('#exitFullscreenBtn').waitFor({state:'hidden'});
  await p.locator('#closeWatchBtn').click();
  await p.reload({waitUntil:'domcontentloaded'});
  await p.locator('#libraryShortcut').click();
  await p.locator('#offListWrap .dc-job-title').filter({hasText:'Ngày mới'}).waitFor();
  console.log('Local practice, A-B loop, queue, accents, rate, saved library and rotation passed');
}
async function run(engine) {
  const browser = await engine.launch(engine === chromium && process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const ctx = await browser.newContext({ ...devices[phone || 'iPhone 15'] });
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
    await p.waitForFunction(() => document.getElementById('nativeAudioPlayer').readyState >= 1);
    const announce = detail => p.evaluate(detail => window.dispatchEvent(new CustomEvent('thotube:version', {detail})),detail);
    await announce('4.2.3');
    assert.ok(await p.locator('#updateBanner').isHidden(), 'ignore an older Cloudflare edge');
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('thotube:version', { detail: '4.4.1' })));
    await p.locator('#updateBanner').waitFor();
    await p.evaluate(()=>window.dispatchEvent(new CustomEvent('thotube:notes',{detail:{version:'4.4.10',text:'QA <img src=x>'}})));
    await announce('4.4.10');
    assert.equal(await p.locator('#releaseNotes').innerText(),'QA <img src=x>');
    assert.equal(await p.locator('#releaseNotes img').count(),0);
    await announce('4.4.1');
    assert.match(await p.locator('#updateBanner strong').innerText(), /4[.]4[.]10/);
    await p.locator('#applyUpdateBtn').click();
    await p.locator('#watchSection[data-mode=native]').waitFor();
    console.log(engine.name(), 'migration, MP3 worker, catalog-only search, playback and update guard passed');
    offline = true;
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.locator('#list button').click();
    await p.waitForFunction(() => document.querySelector('audio').readyState >= 1);
    offline = false;
    await p.locator('a[href="/"]').click();
    await p.locator('#brandHomeBtn').waitFor();
    if (engine === chromium) await practice(p);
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
