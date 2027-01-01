const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { join, resolve } = require('node:path');
const { chromium, webkit, devices } = require('playwright');
const phone = process.env.THOTUBE_PHONE;
if (phone) assert.ok(devices[phone] && devices[phone+' landscape'], 'Unknown phone profile');

const root = resolve(__dirname, '..');
const mime = {
  '.woff2': 'font/woff2', '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp'
};
const { extname } = require('node:path');
let version, disconnected = false;
const server = createServer(async (req, res) => {
  if (disconnected) return req.socket.destroy();
  const url = new URL(req.url, 'http://localhost');
  if(process.env.THOTUBE_QA_TRACE) console.log("GET", url.pathname, url.search);
  const rel = url.pathname.replace(/^\/ThoTubePWA\/?/, '') || 'index.html';
  if (!/^(?:index\.html|app\.js|media-tools\.js|mp3-worker\.js|styles\.css|sw\.js|manifest\.webmanifest|fonts\/oswald\.woff2|vendor\/lamejs\.iife\.js|icons\/[\w.-]+\.(?:png|webp))$/.test(rel)) {
    res.writeHead(404).end();
    return;
  }
  try {
    let body = await readFile(join(root, rel));
    // Emulate the next complete release on the same URL for the SW upgrade test.
    if (version !== '4.4.1' && ['sw.js', 'app.js', 'media-tools.js', 'index.html'].includes(rel)) {
      body = body.toString('utf8').replaceAll('4.4.1', version);
    }
    res.writeHead(200, { 'Content-Type': mime[extname(rel)], 'Cache-Control': 'no-store', Connection: 'close' }).end(body);
  } catch (_) { res.writeHead(404).end(); }
});

const item = (i, label = 'Video QA') => ({
  videoId: String(i).padStart(11, 'v'), title: label + ' ' + i, author: 'Tho Tube QA', authorId:'UCWEYgC77_ZlbDxStQyzOwfA', lengthSeconds: 180
});
const records = Array.from({ length: 28 }, (_, index) => item(index));
const delay = (ms) => new Promise((done) => setTimeout(done, ms));

function youtubeFixture() {
  window.mockYT = { created: 0, loads: [], stopped: 0, paused: 0, cues: 0 };
  window.YT = {
    Player: class {
      constructor(holder, config) {
        window.mockYT.instance = this;
        window.mockYT.created += 1;
        this.events = config.events;
        this.id = config.videoId;
        this.start = config.playerVars.start;
        this.state = -1;
        this.rate = 1;
        this.frame = document.createElement('iframe');
        this.frame.srcdoc = '<body style="background:#192c43;color:white;display:grid;place-items:center">YouTube QA</body>';
        holder.replaceWith(this.frame);
        setTimeout(() => this.events.onReady({ target: this }), 30);
      }
      change(data) { this.state = data; this.events.onStateChange({ data, target: this }); }
      loadVideoById(options) { this.id = options.videoId; window.mockYT.loads.push(options); this.change(1); }
      cueVideoById(options) { this.id = options.videoId; window.mockYT.cues += 1; this.change(5); }
      getIframe() { return this.frame; }
      getVideoData() { return { video_id: this.id, title: 'Tiêu đề chính thức' }; }
      getPlayerState() { return this.state; }
      playVideo() {
        if (!window.mockYT.loads.length) window.mockYT.loads.push({videoId: this.id, startSeconds: this.start});
        this.change(1);
      }
      pauseVideo() { window.mockYT.paused += 1; this.change(2); }
      stopVideo() { window.mockYT.stopped += 1; this.change(0); }
      destroy() { this.frame.remove(); }
      getCurrentTime() { return 41; }
      getAvailablePlaybackRates() { return [1, 1.25, 1.5]; }
      getPlaybackRate() { return this.rate; }
      setPlaybackRate(rate) { this.rate = rate; }
    }
  };
  window.onYouTubeIframeAPIReady?.();
}
const fixture = '(' + youtubeFixture.toString() + ')()';

async function diagnosticsTest(engine,browser,url) {
  const c=await browser.newContext({...devices[phone || 'iPhone 16 Pro'],serviceWorkers:'block',colorScheme:engine===webkit?'light':'dark'});
  const p=await c.newPage();
  p.setDefaultTimeout(6000);
  const errors=[],outgoing=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if (r.method()!=='GET' || r.url().includes('diagnostic')) outgoing.push(r.method());});
  await p.route('https://**/*',r=>{
    const u=new URL(r.request().url());
    if (u.pathname==='/iframe_api') return r.fulfill({contentType:'text/javascript',body:'('+youtubeFixture.toString()+')()'});
    if (u.pathname.includes('comments')) return r.fulfill({status:429,json:{error:'SECRET_ERROR'}});
    if (u.hostname==='yt.chocolatemoo53.com') return r.fulfill({json:[item(1,'SECRET_TITLE')]});
    return r.abort();
  });
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});
    Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{
      window.shared=data.files ? await data.files[0].text() : data.text;
    }});
  });
  const key='thotube_diagnostics_v1';
  const get=()=>p.evaluate(k=>JSON.parse(sessionStorage.getItem(k)),key);
  const click=id=>p.locator('#'+id).click();
  const open=async()=>{await click('floatingMenuBtn');await click('diagTile');await p.locator('#diagStatus').waitFor();};
  const shot=async name=>{
    if(process.env.THOTUBE_QA_SCREENSHOTS) await p.screenshot({path:join(process.env.THOTUBE_QA_SCREENSHOTS,engine.name()+'-diag-'+name+'.png'),scale:'css'});
  };
  await p.goto(url);
  await p.locator('.video-card').first().waitFor();
  assert.equal(await get(),null);
  await open();await shot('start');
  await click('diagToggle');await click('closeSubModalBtn');
  assert.ok((await get()).active);
  await p.reload();
  await p.locator('.video-card').first().waitFor();
  await p.locator('.vc-comment').first().click();
  await p.locator('.community-status').filter({hasText:'giới hạn'}).waitFor();
  await click('closeSubModalBtn');
  await p.locator('.video-card-title').first().click();
  await p.waitForFunction(()=>window.mockYT?.instance?.state===1);
  // The stub reports PLAYING with frozen playback time, without loading media.
  await p.waitForFunction(k=>JSON.parse(sessionStorage.getItem(k)).rows.some(row=>row[1]==='stuck'),key,{timeout:18000});
  await p.evaluate(()=>{
    const player=window.mockYT.instance;
    player.change(3);
    player.events.onError({target:player,data:150});
    window.dispatchEvent(new ErrorEvent('error',{message:'SECRET_TOKEN',filename:'https://private.invalid'}));
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await click('closeWatchBtn');
  await open();await click('diagToggle');
  const preview=await p.locator('#diagPreview').inputValue();
  for (const word of ['Mở lại ứng dụng','API bình luận (429)','Mã lỗi YouTube (150)','Chờ tải','Mất mạng','Ứng dụng bị ẩn','Dừng ghi']) assert.ok(preview.includes(word),preview);
  assert.doesNotMatch(preview,/SECRET|private|https?:|vvvvv|Tho Tube QA/);
  assert.equal(await p.evaluate(()=>window.shared),undefined);
  await shot('report');
  await click('diagShare');await p.waitForFunction(()=>window.shared);
  assert.equal(await p.evaluate(()=>window.shared),preview);
  await p.evaluate(()=>{
    delete window.shared;
    Object.defineProperty(navigator,'canShare',{value:()=>false});
  });
  await click('diagShare');await p.waitForFunction(()=>window.shared);
  assert.equal(await p.evaluate(()=>window.shared),preview);
  await p.evaluate(()=>Object.defineProperty(navigator,'share',{value:()=>Promise.reject(new DOMException('Cancel','AbortError'))}));
  await click('diagShare');
  assert.equal(await p.locator('#diagPreview').inputValue(),preview);
  assert.equal(await p.locator('#diagNotice').innerText(),'');
  const [download]=await Promise.all([p.waitForEvent('download'),click('diagSave')]);
  assert.equal(await readFile(await download.path(),'utf8'),preview);
  await p.setViewportSize(devices[(phone || 'iPhone 16 Pro')+' landscape'].viewport);
  await shot('wide');
  await click('diagClear');assert.equal(await get(),null);
  await click('diagToggle');
  await p.evaluate(()=>{for(let i=0;i<150;i++) window.dispatchEvent(new Event(i%2?'offline':'online'));});
  assert.equal((await get()).rows.length,120);
  await p.evaluate(()=>{const now=Date.now();Date.now=()=>now+901000;window.dispatchEvent(new Event('online'));});
  assert.equal((await get()).active,false);
  await p.evaluate(()=>{const now=Date.now();Date.now=()=>now+86400000;window.dispatchEvent(new Event('online'));});
  assert.equal(await get(),null);
  await p.evaluate(k=>sessionStorage.setItem(k,JSON.stringify({version:'4.4.1',start:Math.floor(performance.timeOrigin),rows:[[0,'SECRET_TOKEN',0]],active:true})),key);
  await p.reload();
  assert.equal(await get(),null);
  assert.deepEqual(errors,[]);assert.deepEqual(outgoing,[]);
  console.log(engine.name()+': diagnostics opt-in, privacy, API, playback, offline, export, mock share, deletion, expiry passed');
  await c.close();
}

async function smoke(engine, url) {
  version = '4.4.1';
  const browser = await engine.launch(engine === chromium && process.env.CHROMIUM_PATH
    ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    await diagnosticsTest(engine,browser,url);
    if (process.env.DIAGNOSTICS_ONLY) return;
    const ctx = await browser.newContext({ ...devices[phone || 'iPhone 17'], colorScheme: 'dark', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(7500);
    page.setDefaultNavigationTimeout(10000);
    const errors = [];
    const violations = [];
    let apiLoads = 0;
    let musicRequests = 0, failNextPage = true;
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (msg) => {
      if (msg.text().includes('Content Security Policy')) violations.push(msg.text());
    });
    await page.route('https://i.ytimg.com/**', (route) => route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="#243447"/></svg>'
    }));
    await page.route('https://www.youtube.com/iframe_api', async (route) => {
      apiLoads += 1;
      await delay(200);
      await route.fulfill({ contentType: 'text/javascript', body: fixture });
    });
    await page.route('https://yt.chocolatemoo53.com/**', async (route) => {
      const requestUrl = new URL(route.request().url());
      const params = requestUrl.searchParams;
      if (requestUrl.pathname.includes('/comments/')) {
        const token = params.get('continuation');
        if (token==='more' && failNextPage) {
          failNextPage=false;
          return route.abort('internetdisconnected');
        }
        return route.fulfill({json:token ? {comments:[{author:'QA',content:token==='more'?'More QA':'Reply QA'}]} :
          {comments:[{author:'QA',content:'<img src=x onerror=alert(1)>',replies:{continuation:'reply'}}],continuation:'more'}});
      }
      if (requestUrl.pathname.includes('/channels/')) return route.fulfill({json:{videos:[item(7)]}});
      const q = params.get('q');
      if (params.get('type') === 'Music') musicRequests += 1;
      const curated = q?.startsWith('du lịch') ? [records[0], item(81, 'New recommendation')]
        : q === 'fast' ? [item(90, '<img src=x onerror=alert(1)>')].concat([{ ...item(91), videoId: 'invalid-id' }])
        : q === 'slow' ? [item(98, 'Stale')] : q?.includes('trực tiếp') ? [{...item(95,'Livestream'),isLive:true}] : records;
      await delay(q === 'slow' ? 600 : 45);
      await route.fulfill({ json: curated }).catch(() => {});
    });
    await page.route('https://lrclib.net/api/**', (route) => route.fulfill({ json: [{ trackName: 'Kiểm thử', plainLyrics: 'Một câu hát' }] }));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.getByText('Video QA 0', { exact: true }).waitFor();
    assert.equal(apiLoads, 0, 'YouTube must remain lazy until the first video');

    const main = page.locator('#mainContent');
    await main.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.waitForFunction(() => document.querySelectorAll('#videoGrid .video-card').length > 12);
    for (const total of [28, 29]) {
      await main.evaluate(el => { el.scrollTop = el.scrollHeight; });
      await page.waitForFunction(n => document.querySelectorAll('#videoGrid .video-card').length === n, total);
    }
    assert.equal(await page.getByText('Video QA 0', { exact: true }).count(), 1);
    await main.evaluate(el => { el.scrollTop = 520; });
    const categoryPosition = await main.evaluate((el) => el.scrollTop);
    await page.locator('[data-cat="music"]').click();
    await page.waitForFunction(() => !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    await page.locator('[data-cat="home"]').click();
    await page.waitForFunction(() => !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    assert.equal(await main.evaluate((el) => el.scrollTop), categoryPosition);
    await page.locator('[data-cat="music"]').click();
    await page.waitForFunction(() => !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    assert.equal(musicRequests, 1, 'cached category');

    console.log(engine.name() + ': category passed');
    await page.locator('#toggleSearchBtn').click();
    const search = page.locator('#searchInput');
    assert.equal(await page.locator('#iosInstallBanner, .install-banner').count(), 0);
    const clear = page.locator('#clearSearchBtn');
    assert.ok(await clear.isHidden());
    await search.fill('test');
    await clear.click();
    assert.equal(await search.inputValue(), '');
    assert.ok(await clear.isHidden());
    assert.ok(await search.evaluate(el => el === document.activeElement));
    await search.fill('slow');
    await search.press('Enter');
    await search.fill('fast');
    await search.press('Enter');
    await page.getByText('<img src=x onerror=alert(1)> 90', { exact: true }).waitFor();
    await delay(650);
    assert.equal(await page.locator('.video-card').count(), 1);
    assert.equal(await page.locator('img[src="x"]').count(), 0);
    await page.locator('[data-cat="home"]').click();
    await page.waitForFunction(() => !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    await main.evaluate((el) => { el.scrollTop = 0; });
    await page.locator('.video-card').first().click();
    await page.waitForFunction(() => window.mockYT?.loads.length === 1);
    const iframe = await page.locator('#ytPlayerMount iframe').elementHandle();
    console.log(engine.name() + ': player loaded');
    assert.match(await page.locator('#watchOfficial').getAttribute('href'), /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/);
    await page.locator('#watchComments').click();
    await page.locator('.community-replies').click();
    await page.getByText('Reply QA',{exact:true}).waitFor();
    await page.locator('.community-replies').click();
    assert.ok(await page.getByText('Reply QA',{exact:true}).isHidden());
    const commentPortrait=page.viewportSize();
    await page.locator('#closeSubModalBtn').focus();
    await page.setViewportSize(devices[(phone || 'iPhone 17')+' landscape'].viewport);
    await page.locator('body.in-app-fullscreen').waitFor();
    const focused=await page.evaluate(()=>document.activeElement.id);
    await page.setViewportSize(commentPortrait);
    await page.locator('#exitFullscreenBtn').waitFor({state:'hidden'});
    assert.equal(focused,'closeSubModalBtn','rotation should keep focus inside comments');
    assert.ok(await iframe.evaluate(el=>el.isConnected));
    await ctx.setOffline(true);
    await page.locator('.community-more:visible').first().click();
    await page.locator('.community-list').getByText('Thử lại',{exact:true}).waitFor();
    failNextPage=false;
    await ctx.setOffline(false);
    await page.getByText('More QA',{exact:true}).waitFor({timeout:3500});
    assert.equal(await page.locator('.community-list>article').count(),2);
    assert.equal(await page.locator('.community img').count(),0);
    await page.locator('#closeSubModalBtn').click();
    await page.locator('.channel-avatar-wrap').first().click();
    await page.locator('.community-video').waitFor();
    await page.locator('#closeSubModalBtn').click();
    await main.evaluate(el=>el.scrollTop=0);
    await ctx.setOffline(true);
    await page.evaluate(()=>window.mockYT.instance.change(3));
    await ctx.setOffline(false);
    await delay(300);
    await page.evaluate(()=>window.mockYT.instance.change(3));
    await page.waitForFunction(()=>window.mockYT.instance.state===1,null,{timeout:4600});
    assert.equal(await page.evaluate(()=>window.mockYT.loads.length),1);
    await page.evaluate(()=>document.querySelector('#watchOfficial').addEventListener('click',e=>e.preventDefault(),{once:true}));
    await page.locator('#watchOfficial').click();
    assert.equal(new URL(await page.locator('#watchOfficial').getAttribute('href')).searchParams.get('t'),'41s');
    assert.equal(await page.evaluate(()=>window.mockYT.instance.state),2);
    await ctx.setOffline(true);
    await ctx.setOffline(false);
    await delay(2700);
    assert.equal(await page.evaluate(()=>window.mockYT.instance.state),2);
    await page.evaluate(()=>window.mockYT.instance.playVideo());
    console.log('inline replies, pagination, channel, offline recovery and pause passed');
    const titleBox = await page.locator('#watchTitle').boundingBox();
    await page.mouse.move(titleBox.x + 12, titleBox.y + 8);
    await page.mouse.down();
    await page.mouse.move(titleBox.x + 12, titleBox.y + 90, {steps:6});
    await page.mouse.up();
    await page.locator('#miniPlayerBar').waitFor();
    if (process.env.THOTUBE_QA_SCREENSHOTS) await page.screenshot({path: join(process.env.THOTUBE_QA_SCREENSHOTS, engine.name() + '-mini.png'),timeout:4000});
    assert.ok((await iframe.boundingBox()).height >= 200, 'mini YouTube player remains visible');
    const dock = await iframe.boundingBox();
    const feedBox = await page.locator('#mainContent').boundingBox();
    assert.ok(feedBox.y + feedBox.height <= dock.y + 1);
    assert.ok(Math.abs(dock.width / dock.height - 16/9) < 0.1);
    await page.locator('#miniPlayPauseBtn').click();
    assert.equal(await page.locator('#miniPlayPauseBtn').getAttribute('aria-label'), 'Phát');
    await page.locator('#miniPlayerInfo').click();
    assert.equal(await page.evaluate(() => window.mockYT.created), 1);
    assert.equal(await iframe.evaluate((el) => el.isConnected), true);
    assert.ok(await page.locator('#watchLiveChatBtn').isHidden());
    await page.locator('#watchFullscreenBtn').click();
    await page.locator('#exitFullscreenBtn').waitFor();
    assert.equal(await iframe.evaluate((el) => el.isConnected), true);
    await page.locator('#exitFullscreenBtn').click();
    await page.locator('#watchRotateBtn').click();
    await page.locator('body.force-landscape').waitFor();
    const stage = await page.locator('#playerStage').boundingBox();
    const exit = await page.locator('#exitFullscreenBtn').boundingBox();
    assert(stage.y >= exit.y + exit.height - 1, 'exit must not cover rotated video');
    if (process.env.THOTUBE_QA_SCREENSHOTS) await page.screenshot({path: join(process.env.THOTUBE_QA_SCREENSHOTS, engine.name() + '-landscape.png'),timeout:4000});
    await page.locator('#exitFullscreenBtn').click();
    const portrait = page.viewportSize();
    await page.setViewportSize(devices[(phone || 'iPhone 17')+' landscape'].viewport);
    await page.locator('body.in-app-fullscreen').waitFor();
    await page.setViewportSize(portrait);
    await page.locator('#exitFullscreenBtn').waitFor({state:'hidden'});
    assert.equal(await iframe.evaluate(el => el.isConnected), true);
    assert.equal(await page.evaluate(() => window.mockYT.created), 1);
    for (const [width,height,side,bottom] of [[756,352,62,21],[756,352,0,0],[667,320,44,21],[874,402,62,21]]) {
      await page.locator('#minimizeWatchBtn').click();
      const safe = await page.addStyleTag({content:
        ':root{--left-safe:'+side+'px;--right-safe:'+side+'px;--bot-safe:'+bottom+'px}'});
      await page.setViewportSize({width,height});
      await page.locator('#miniPlayerBar').waitFor();
      const mini = await iframe.boundingBox();
      const controls = await page.locator('#miniPlayerBar').boundingBox();
      assert.ok(mini.width >= 200 && mini.height >= 200 && mini.y >= 0);
      assert.ok(mini.x + mini.width <= width-side && mini.y + mini.height <= controls.y);
      assert.ok(controls.y + controls.height <= height-bottom);
      for (const selector of ['#topBar','#bottomNav','#mainContent']) {
        const box = await page.locator(selector).boundingBox();
        assert.ok(box.x + box.width <= mini.x, selector + ' overlaps mini');
      }
      await page.locator('#miniPlayerInfo').click();
      await page.locator('body.in-app-fullscreen').waitFor();
      assert.ok(await page.locator('#bottomNav').isHidden());
      const full = await iframe.boundingBox();
      assert.ok(full.x >= side && full.x + full.width <= width-side && full.y + full.height <= height-bottom);
      assert.ok(Math.abs(full.x * 2 + full.width - width) <= 1);
      assert.ok(full.height >= height-bottom-1);
      assert.ok(full.width > mini.width && full.height >= 200);
      await page.setViewportSize(portrait);
      await safe.evaluate(el => el.remove());
      await page.locator('#exitFullscreenBtn').waitFor({state:'hidden'});
      assert.ok(await iframe.evaluate(el => el.isConnected));
      assert.equal(await page.evaluate(() => window.mockYT.loads.length), 1);
    }
    await page.locator('#watchSavePlaylistBtn').click();
    await page.locator('#watchLyricsBtn').click();
    await page.getByText('Một câu hát', { exact: false }).waitFor();
    await page.locator('#closeSubModalBtn').click();
    await page.setViewportSize(portrait);
    await page.locator('#singBtn').click();
    await page.locator('[data-tone="karaoke tone nam"]').click();
    await page.locator('.sing-add').nth(3).click();
    assert.equal(await page.evaluate(() => window.mockYT.loads.length), 1);
    assert.ok((await iframe.boundingBox()).y >= -1, 'Keep player visible while choosing songs');
    assert.match(await page.locator('#singQueue').innerText(), /Video QA 3/);
    if (process.env.THOTUBE_QA_SCREENSHOTS) await page.screenshot({path: join(process.env.THOTUBE_QA_SCREENSHOTS,engine.name()+'-sing.png')});
    await page.locator('#closeDualPaneBtn').click();
    await page.locator('#watchDualBtn').click();
    await page.locator('.dual-item').nth(1).click();
    await page.waitForFunction(() => window.mockYT.loads.length === 2);
    assert.equal(await page.evaluate(() => window.mockYT.created), 1);
    assert.equal(apiLoads, 1);
    await page.evaluate(() => window.mockYT.instance.change(0));
    await page.waitForFunction(() => window.mockYT.loads.length === 3);
    assert.equal(await page.evaluate(() => window.mockYT.loads[2].videoId), records[3].videoId);
    await page.locator('#closeDualPaneBtn').click();
    await page.locator('#closeWatchBtn').click();
    assert.equal(await page.evaluate(() => window.mockYT.stopped), 1);
    await page.locator('[data-tab="donate"]').click();
    assert.equal(await page.locator('#donateModal img').getAttribute('src'), './icons/thotube-donate-qr.png');
    await page.locator('#closeDonateBtn').click();
    await page.locator('#floatingMenuBtn').click();
    await page.locator('#openSettingsFromSheet').click();
    await page.locator('#pref-oled').check();
    await page.locator('#pref-hideShorts').check();
    await page.locator('#pref-hideLive').check();
    assert.deepEqual(await page.evaluate(() => window.ThoTubeFeedEngine.allocateSmartFeed([
      {videoId:'short',title:'Short',isShort:true}, {videoId:'live',title:'Live',isLive:true},
      {videoId:'normal',title:'Regular',lengthSeconds:45}
    ]).map(it => it.videoId)), ['normal']);
    assert.deepEqual(await page.evaluate(() => {
      const engine = window.ThoTubeFeedEngine;
      const items = [{videoId:'abcdefghijk',title:'[Sponsored] Shop'},
        {videoId:'abcdefghij2',title:'Music',isAd:true},
        {videoId:'abcdefghij3',title:'Regular concert'}];
      return [engine.allocateSmartFeed(items).map(v=>v.videoId),
        items.map(engine.normalizeItem).filter(Boolean).map(v=>v.videoId)];
    }), [['abcdefghij3'],['abcdefghij3']]);
    await page.locator('#pref-karaokeTab').check();
    await page.locator('#pref-toolsFirst').check();
    await page.locator('[data-tab=karaoke]').waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor),'rgb(0, 0, 0)');
    if (process.env.THOTUBE_QA_SCREENSHOTS) await page.screenshot({path: join(process.env.THOTUBE_QA_SCREENSHOTS,engine.name()+'-prefs.png')});
    const saved = await page.evaluate(() => localStorage.getItem('tho.ui.v4'));
    await page.locator('#prefFile').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"format":"tho-ui-4","prefs":{"oled":"no"}}')});
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => localStorage.getItem('tho.ui.v4')), saved);
    const imported = {...JSON.parse(saved), toolsFirst:false, hideLive:false};
    await page.locator('#prefFile').setInputFiles({name:'prefs.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({format:'tho-ui-4',prefs:imported,theme:'dark'}))});
    await page.waitForFunction(() => !document.getElementById('pref-toolsFirst').checked);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('tho.ui.v4'))),imported);
    await page.locator('#closeSubModalBtn').click();
    await page.locator('#toggleThemeHeaderBtn').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');

    await page.locator('[data-cat="live"]').click();
    await page.getByText('Livestream 95', { exact: true }).click();
    await page.locator('#liveChatFallbackNote').waitFor();
    assert.match(await page.locator('#openLiveChatExternal').getAttribute('href'), /youtube\.com\/live_chat/);
    await page.locator('#collapseLiveChatBtn').click();
    await page.locator('#collapsedLiveChatBar').waitFor();
    await page.locator('#closeWatchBtn').click();

    await page.locator('#floatingMenuBtn').click();
    await page.locator('[data-fn="download"]').click();
    await page.locator('#approvedUrl').fill('https://m.youtube.com/watch?v=aaaaaaaaaaa');
    assert.ok(await page.locator('#approvedOpen').isHidden());
    await page.locator('#approvedUrl').fill('http://media.example.org/track.mp4');
    assert.ok(await page.locator('#approvedOpen').isHidden());
    await page.locator('#approvedUrl').fill('https://media.example.org/track.mp4');
    assert.equal(await page.locator('#approvedOpen').getAttribute('href'), 'https://media.example.org/track.mp4');
    await page.locator('#closeSubModalBtn').click();

    await page.locator('#floatingMenuBtn').click();
    await page.locator('[data-fn="eq"]').click();
    const supportsDsp = await page.evaluate(() => Boolean(window.AudioContext || window.webkitAudioContext));
    await page.locator('#subModalTitle').getByText('Audio Studio').waitFor();
    const studioNote = await page.locator('.studio-note').textContent();
    assert.match(studioNote, /EQ dành cho|chưa hỗ trợ xử lý âm thanh/);
    if (process.env.THOTUBE_SCREENSHOTS) await page.screenshot({path:`../studio-${engine.name()}.png`});
    await page.locator('#closeSubModalBtn').click();
    assert.equal(await page.locator('.premium-wordmark').textContent(), 'Premium');
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => [...document.fonts].some(f => f.family === 'Oswald' && f.status === 'loaded')));

    const wave = Buffer.alloc(480044);
    wave.write('RIFF', 0); wave.writeUInt32LE(480036, 4);
    wave.write('WAVEfmt ', 8); wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20);
    wave.writeUInt16LE(1, 22); wave.writeUInt32LE(8000, 24); wave.writeUInt32LE(16000, 28);
    wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34); wave.write('data', 36); wave.writeUInt32LE(480000, 40);
    await page.evaluate(() => {
      const handlers = new Map();
      Object.defineProperty(navigator,'audioSession',{configurable:true,value:{type:'auto'}});
      window.remote = { handlers, positions: [], graphs: 0,
        setActionHandler(action, callback) {
          if (action === 'seekbackward') throw new DOMException('Unsupported', 'NotSupportedError');
          if (callback) handlers.set(action, callback);
          else handlers.delete(action);
        },
        setPositionState(value) { this.positions.push(value); }
      };
      Object.defineProperty(navigator, 'mediaSession', { value: window.remote, configurable: true });
      const proto = (window.AudioContext || window.webkitAudioContext)?.prototype;
      if (proto) {
        const original = proto.createMediaElementSource;
        proto.createMediaElementSource = function (...args) {
          window.remote.graphs++;
          window.remote.ctx = this;
          return original.apply(this, args);
        };
      }
    });
    let failStream = true;
    await page.route('**/music/*.mp3', r=>failStream
      ? r.fulfill({status:503,headers:{'Access-Control-Allow-Origin':'*'}})
      : r.fulfill({body:wave,contentType:'audio/wav',headers:{'Access-Control-Allow-Origin':'*'}}));
    await page.locator('#musicShortcut').click();
    assert.equal(await page.locator('.concert-track').count(),6);
    await page.locator('.concert-track').first().click();
    await page.locator('#retryPlayerBtn').waitFor({timeout:16000});
    assert.ok(await page.locator('#watchDownloadBtn').isHidden());
    failStream=false;
    await page.locator('#retryPlayerBtn').click();
    if (engine === chromium) {
      await page.waitForFunction(()=>document.querySelector('audio').currentTime>0);
      await page.locator('#deckNext').click();
      await page.waitForFunction(()=>document.querySelector('audio').currentSrc.includes('track2.mp3') && document.querySelector('audio').currentTime>0);
      assert.equal(await page.locator('#deckTitle').textContent(),'Bốn mùa · Mùa đông');
      await page.locator('#localListBtn').click();
      assert.equal(await page.locator('.concert-track[aria-current=true]').count(),1);
      await page.locator('#closeSubModalBtn').click();
    }
    await page.locator('#localAudioInput').setInputFiles(['local.wav', 'second.wav'].map(name =>
      ({ name, mimeType:'audio/wav', buffer:wave })));
    await page.locator('#watchSection[data-mode=native]').waitFor();
    const media = page.locator('#nativeAudioPlayer');
    if (engine === chromium) assert.equal(await page.evaluate(()=>navigator.audioSession.type),'playback');
    assert.ok(await media.evaluate(el=>el.src.startsWith('blob:') && !el.hasAttribute('crossorigin')));
    assert.ok(await page.locator('#nativeVideoPlayer').evaluate(el=>el.paused && !el.hasAttribute('src')));
    assert.ok(await page.evaluate(() => remote.handlers.has('nexttrack') && remote.handlers.has('seekto')),
      'An unsupported seek action must not disable headset track controls');
    assert.equal(await page.evaluate(() => remote.graphs), 0, 'plain playback skips Web Audio');
    await page.evaluate(() => {
      window.staleNext = remote.handlers.get('nexttrack');
      remote.handlers.get('pause')();
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.ok(await media.evaluate(el => el.paused), 'returning must respect pause');
    await page.evaluate(() => remote.handlers.get('nexttrack')());
    await page.waitForFunction(() => document.querySelector('#watchTitle').textContent.includes('second'));
    await page.evaluate(() => remote.handlers.get('previoustrack')());
    await page.waitForFunction(() => document.querySelector('#watchTitle').textContent.includes('local'));

    await page.waitForFunction(() => {
      const video = document.querySelector('#nativeAudioPlayer');
      return video.readyState >= 1 || video.error;
    }, null, {timeout: 4000}).catch(async (error) => {
      await page.locator('#playLocalBtn').click();
      await page.waitForFunction(() => document.querySelector('#nativeAudioPlayer').readyState >= 1, null, {timeout: 5000})
        .catch(async () => { console.log(await media.evaluate((video) => [video.error?.message, video.networkState, video.readyState, video.paused])); throw error; });
    });
    const mediaError = await media.evaluate((video) => video.error?.code || 0);
    if (engine === webkit && process.platform === 'win32' && mediaError === 4) {
      // The Windows WebKit port also rejects this Blob in an isolated <video>.
      await page.getByText('Không thể phát tệp này.', {exact: false}).waitFor();
      console.log('webkit: validated local-file error UI; Windows media backend rejected fixture');
    } else {
      assert.equal(mediaError, 0, 'the local fixture must decode');
    }
    await page.locator('#floatingMenuBtn').click();
    await page.locator('[data-fn="eq"]').click();
    if (supportsDsp) {
      await page.getByRole('button', { name: 'Deep Bass', exact: true }).click();
      assert.equal(await page.getByRole('slider', { name: '60 Hz', exact: true }).inputValue(), '8');
      await page.getByRole('button', { name: 'Lưu tùy chỉnh' }).click();
      await page.getByRole('button', { name: 'Đặt lại', exact: true }).click();
      assert.equal(await page.getByRole('slider', { name: '60 Hz', exact: true }).inputValue(), '0');
      await page.getByRole('button', { name: 'Tùy chỉnh', exact: true }).click();
      assert.equal(await page.getByRole('slider', { name: '60 Hz', exact: true }).inputValue(), '8');
      if (engine === chromium) {
        await page.evaluate(async () => {
          if (remote.graphs !== 1) throw new Error('EQ graph not reused');
          await remote.handlers.get('play')();
          remote.handlers.get('seekto')({seekTime:5});
          const ctx = remote.ctx;
          Object.defineProperty(ctx, 'state', { configurable:true, value:'interrupted' });
          ctx.resume = async () => { remote.resumes = (remote.resumes || 0) + 1; };
          ctx.dispatchEvent(new Event('statechange'));
          ctx.dispatchEvent(new Event('statechange'));
        });
        await page.waitForFunction(() => document.querySelector('#nativeAudioPlayer').paused && remote.playbackState === 'paused', null, {timeout: 4500});
        assert.equal(await page.evaluate(() => remote.resumes), 1);
        await page.evaluate(() => {
          document.dispatchEvent(new Event('visibilitychange'));
          window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
        });
        assert.equal(await page.evaluate(() => remote.resumes), 1, 'no automatic restart when paused');
        assert.ok(await media.evaluate(el => el.paused && el.currentTime >= 5));
        await page.evaluate(async () => {
          delete remote.ctx.state;
          delete remote.ctx.resume;
          await remote.handlers.get('play')();
        });
        await page.waitForFunction(() => remote.playbackState === 'playing');
        await page.evaluate(() => remote.handlers.get('stop')());
        assert.ok(await media.evaluate(el => el.paused));
      }
      if (process.env.THOTUBE_SCREENSHOTS) await page.screenshot({path:`../local-studio-${engine.name()}.png`});
    } else {
      await page.getByText('Trình duyệt này chưa hỗ trợ xử lý âm thanh.').waitFor();
    }
    await page.locator('#closeSubModalBtn').click();
    assert.equal(await page.locator('#ytPlayerMount').isHidden(), true);
    await page.locator('#closeWatchBtn').click();

    assert.equal(await page.evaluate(() => remote.handlers.size), 0);
    assert.equal(await page.evaluate(() => remote.playbackState), 'none');
    assert.equal(await page.evaluate(() => remote.positions.at(-1)), undefined);
    assert.equal(await page.evaluate(()=>navigator.audioSession.type),'auto');
    await page.evaluate(() => window.staleNext());
    assert.ok(await page.locator('#watchSection').isHidden(), 'old track callback ignored after close');
    assert.deepEqual(errors, []);
    assert.deepEqual(violations, []);
    console.log(engine.name() + ': feed, cache, cancellation, playlist, donation, theme, live chat, local media, player, mini and fullscreen passed');

    for (const [width, height] of [[320,568],[440,956]]) {
      await page.setViewportSize({width,height});
      await page.waitForFunction(() => document.documentElement.scrollWidth === innerWidth);
      if (await page.locator('#searchBarWrap').isVisible()) await page.locator('#toggleSearchBtn').click();
      const nav = await page.locator('#bottomNav').boundingBox();
      const tools = await page.locator('#floatingMenuBtn').boundingBox();
      assert.ok(tools && nav && tools.y + tools.height <= nav.y + nav.height + 1);
      const logo = await page.locator('.premium-wordmark').boundingBox();
      assert.ok(logo && logo.x + logo.width < width);
      if (process.env.THOTUBE_SCREENSHOTS && engine === webkit) await page.screenshot({path:`../iphone-${width}.png`});
    }
    await ctx.close();
    const swContext = await browser.newContext({ ...devices[phone || 'iPhone 15'] });
    const swPage = await swContext.newPage();
    swPage.setDefaultTimeout(15000);
    let swLoads = 0;
    swPage.on('framenavigated', (frame) => { if (frame === swPage.mainFrame()) swLoads++; });
    await swPage.addInitScript(() => {
      if (!sessionStorage.getItem('qa_initialized')) {
        localStorage.setItem('thotube_theme', 'light');
        localStorage.setItem('thotube_playlist', JSON.stringify([{ videoId: 'aaaaaaaaaaa', title: 'Saved' }]));
        sessionStorage.setItem('qa_initialized', '1');
      }
    });
    await swPage.goto(url, {waitUntil:'domcontentloaded'});
    await swPage.waitForFunction(() => !!navigator.serviceWorker.controller, null, { polling: 200 });
    assert.equal(swLoads, 1, 'first service worker install must not reload');
    version = '4.4.2';
    await swPage.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
    await swPage.locator('#updateBanner').waitFor();
    assert.equal(swLoads, 1, 'a pending update must not reload');
    await swPage.locator('#applyUpdateBtn').click();
    await swPage.waitForFunction(() => !!document.querySelector('script[src*="4.4.2"]'));
    assert.equal(await swPage.locator('html').getAttribute('data-theme'), 'light');
    assert.equal(await swPage.evaluate(() => JSON.parse(localStorage.getItem('thotube_playlist')).length), 1);
    assert.equal(swLoads, 2, 'only explicit updates reload');
    // WebKit's protocol offline mode can reject navigation before the SW sees it.
    // Disconnect the actual origin there and independently check its offline UI.
    disconnected = true;
    if (engine === chromium) await swContext.setOffline(true);
    await swPage.reload({ waitUntil: 'domcontentloaded' });
    await swPage.locator('#videoGrid .video-card').first().waitFor();
    if (engine === webkit) {
      await swPage.evaluate(() => {
        Object.defineProperty(navigator, 'onLine', { value: false });
        window.dispatchEvent(new Event('offline'));
      });
    }
    await swPage.locator('#offlineBanner').waitFor();
    disconnected = false;
    console.log(engine.name() + ': SW offline launch and explicit upgrade passed');
  } finally { await browser.close(); }
}

server.listen(0, '127.0.0.1', async () => {
  try {
    const url = 'http://127.0.0.1:' + server.address().port + '/ThoTubePWA/';
    for (const engine of [chromium, webkit]) {
      if (!process.env.TEST_BROWSER || process.env.TEST_BROWSER === engine.name()) await smoke(engine, url);
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally { server.close(); }
});
