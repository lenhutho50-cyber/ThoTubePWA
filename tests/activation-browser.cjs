// Loopback HTTPS checks the public deployment without cookies or a code database.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { execFileSync } = require('node:child_process');
const https = require('node:https');
const os = require('node:os');
const root = path.resolve(__dirname, '../activation/.app');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
const env = {
  PUBLIC_ACCESS: "true",
  ASSETS: { async fetch(request) {
    let file = new URL(request.url).pathname;
    if (file === '/') file = '/index.html';
    return new Response(await fs.readFile(path.join(root, file)), { headers: { 'Content-Type': types[file.split('.').pop()] } });
  } }
};
async function check(engine, worker) {
  const browser = await engine.launch(engine === chromium && process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'thotube-qa-'));
  let server;
  try {
    execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout','key.pem','-out','cert.pem','-days','1','-subj','/CN=localhost'], { cwd:dir, stdio:'ignore' });
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block', isMobile: true, hasTouch: true });
    const p = await ctx.newPage();
    p.setDefaultTimeout(6000);
    const calls = [], errors = [], directMeta = [], externalSearch = [];
    p.on('pageerror', err => errors.push(err.message));
    let base;
    server = https.createServer({
      key: await fs.readFile(path.join(dir, 'key.pem')), cert: await fs.readFile(path.join(dir, 'cert.pem'))
    }, async (req, res) => {
      try {
        const url = new URL(req.url, base);
        if (url.searchParams.get('action') === 'video') {
          res.writeHead(200, {'Content-Type':'application/json','X-ThoTube-Source':'catalog'})
            .end(JSON.stringify({videoId:url.searchParams.get('id'),title:'Fallback metadata'}));
          return;
        }
        if (['slowqa','directqa','reserveqa','emptyqa','deniedqa','coolqa'].includes(url.searchParams.get('q'))) {
          res.writeHead(200, {'Content-Type':'application/json','X-ThoTube-Source':'catalog'})
            .end(JSON.stringify([{videoId:'reservetest',title:'Catalog '+url.searchParams.get('q')}]));
          return;
        }
        const result = await worker.fetch(new Request(url, { headers:req.headers }), env);
        if (url.pathname === '/api/feed') calls.push([url.searchParams.get('action'), result.status]);
        res.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
      } catch (err) { errors.push(err.message); res.writeHead(500).end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'https://127.0.0.1:' + server.address().port;
    await ctx.route(/^https:\/\/(?!127\.0\.0\.1:)/, route => {
      const u = new URL(route.request().url());
      if (u.hostname === 'yt.chocolatemoo53.com') {
        if (u.pathname.startsWith('/api/v1/videos/')) {
          const videoId = u.pathname.split('/').pop();
          directMeta.push(videoId);
          return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},
            json:{videoId,title:'Direct metadata',viewCount:2000}});
        }
        externalSearch.push(u.searchParams.get('q'));
        if (u.searchParams.get('q') === 'slowqa') {
          return new Promise(resolve=>setTimeout(resolve,1200)).then(()=>route.fulfill({
            headers:{'Access-Control-Allow-Origin':'*'},json:[{videoId:'slowvideo01',title:'Slow result'}]})).catch(()=>{});
        }
        if (u.searchParams.get('q') === 'music') return route.abort();
        if (u.searchParams.get('q') === 'deniedqa') return route.fulfill({
          status:403,headers:{'Access-Control-Allow-Origin':'*'},json:{}});
        if (u.searchParams.get('q') === 'directqa') return route.fulfill({
          headers:{'Access-Control-Allow-Origin':'*'},json:[{videoId:'directvideo',title:'Direct result'}]});
        if (u.searchParams.get('q') === 'emptyqa') return route.fulfill({
          headers:{'Access-Control-Allow-Origin':'*'},json:[]});
        if (u.searchParams.get('q') === 'reserveqa' || u.pathname.includes('/videos/directvideo')) return route.abort();
      }
      if (route.request().resourceType() === 'fetch') errors.push('Unexpected external fetch');
      return route.abort();
    });
    await p.setViewportSize({width:390,height:844});
    await p.goto(base + '/activate');
    assert.equal(p.url(),base+'/');
    assert.equal((await ctx.cookies()).length,0);
    await p.locator('.video-card-title').first().filter({ hasText: 'QA' }).waitFor();
    assert.deepEqual(calls[0], ['trending', 200]);
    for (let n=0;n<40 && !directMeta.length;n++) await p.waitForTimeout(75);
    assert.ok(directMeta.length,'Try live metadata before accepting catalog metadata');
    await p.locator('#toggleSearchBtn').click();
    await p.locator('#searchInput').fill('music');
    await p.locator('#searchInput').press('Enter');
    await p.waitForFunction(() => !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    assert.ok(calls.some(([kind, status]) => kind === 'search' && status === 200));
    await p.locator('#searchInput').fill('slowqa');
    await p.locator('#searchInput').press('Enter');
    await p.getByText('Catalog slowqa',{exact:true}).first().waitFor();
    assert.ok(await p.getByText('Slow result',{exact:true}).count()===0);
    await p.getByText('Slow result',{exact:true}).first().waitFor();
    assert.equal(await p.locator('.video-card-title').first().textContent(),'Catalog slowqa');
    for (const [q, expected] of [['directqa','Direct result'],['emptyqa','Catalog emptyqa'],['reserveqa','Catalog reserveqa'],['deniedqa','Catalog deniedqa'],['coolqa','Catalog coolqa']]) {
      await p.locator('#searchInput').fill(q);
      await p.locator('#searchInput').press('Enter');
      await p.getByText(expected,{exact:true}).first().waitFor();
    }
    await p.locator('#feedStatus').filter({hasText:'dự phòng'}).waitFor();
    assert.ok(externalSearch.includes('deniedqa'));
    assert.ok(!externalSearch.includes('coolqa'), '403 should temporarily route the next search to D1');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'public home, legacy redirect and search without activation passed');
  } finally {
    await browser.close();
    server?.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
}
(async () => {
  const worker = (await import('../activation/worker.mjs')).default;
  const original = global.fetch;
  global.fetch = async url => {
    const item = i => ({ videoId: String(i).padStart(11,'v'), title: 'QA video ' + i, author: 'Artist ' + i, lengthSeconds: 180 });
    if (url.pathname.includes('/videos/')) return Response.json({ ...item(0), videoId: url.pathname.split('/').pop() });
    return Response.json(Array.from({length: 16}, (_,i) => item(i)));
  };
  try { for (const engine of [chromium, webkit]) await check(engine, worker); }
  finally { global.fetch = original; }
})().catch(err => { console.error(err); process.exitCode = 1; });
