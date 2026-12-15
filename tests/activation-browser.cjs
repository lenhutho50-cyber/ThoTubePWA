// Loopback HTTPS ensures WebKit sends its real HttpOnly cookies to the test Worker.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const { execFileSync } = require('node:child_process');
const https = require('node:https');
const os = require('node:os');
const root = path.resolve(__dirname, '../activation/.app');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', webmanifest: 'application/manifest+json', woff2: 'font/woff2' };
const session = crypto.randomBytes(32).toString('hex');
const sessionHash = crypto.createHash('sha256').update(session).digest('hex');
const env = {
  DB: { prepare: () => ({ bind: value => ({ first: async () => value === sessionHash ? { slot: 1 } : null }) }) },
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
    const calls = [], errors = [];
    p.on('pageerror', err => errors.push(err.message));
    let base;
    server = https.createServer({
      key: await fs.readFile(path.join(dir, 'key.pem')), cert: await fs.readFile(path.join(dir, 'cert.pem'))
    }, async (req, res) => {
      try {
        const url = new URL(req.url, base);
        const result = await worker.fetch(new Request(url, { headers:req.headers }), env);
        if (url.pathname === '/api/feed') calls.push([url.searchParams.get('action'), result.status]);
        res.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
      } catch (err) { errors.push(err.message); res.writeHead(500).end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'https://127.0.0.1:' + server.address().port;
    await ctx.route(/^https:\/\/(?!127\.0\.0\.1:)/, route => {
      if (route.request().resourceType() === 'fetch') errors.push('Unexpected external fetch');
      return route.abort();
    });
    await p.goto(base + '/activate');
    for (const [width, height] of [[320,568],[390,844],[844,390],[1440,900]]) {
      await p.setViewportSize({width, height});
      const button = await p.locator('button').boundingBox();
      assert.ok(button.y + button.height <= height, 'Activation button outside viewport ' + width);
      assert.ok((await p.locator('summary').boundingBox()).height >= 44);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await p.setViewportSize({width:390,height:844});
    await ctx.addCookies([{ name:'__Host-thotube_session', value:session, url:base + '/', secure:true, httpOnly:true, sameSite:'Lax' }]);
    await p.goto(base);
    await p.locator('.video-card-title').first().filter({ hasText: 'QA' }).waitFor();
    assert.deepEqual(calls[0], ['trending', 200]);
    await p.locator('#toggleSearchBtn').click();
    await p.locator('#searchInput').fill('music');
    await p.locator('#searchInput').press('Enter');
    await p.waitForFunction(() => !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    assert.ok(calls.some(([kind, status]) => kind === 'search' && status === 200));
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'activation layout, authenticated home and search passed');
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
