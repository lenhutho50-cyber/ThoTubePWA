'use strict';
// Run in the ThoTubePWA root. The isolated fixture never opens a real video.
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit, devices } = require(require.resolve('playwright', {paths:[process.cwd(),__dirname]}));
const live = process.argv.includes('--live');
const base = live ? 'https://thotube-activation.lenhutho50.workers.dev' : 'https://thotube.test';
const source = fs.readFileSync('app.js','utf8');
const version = source.match(/const APP_VERSION = '([^']+)'/)?.[1];
if (!version) throw Error('Run in the ThoTubePWA root');
const report = { version, mode:live?'public':'fixture', findings:[], browsers:[] };
for (const file of ['app.js','index.html','media-tools.js','activation/worker.mjs']) {
  fs.readFileSync(file,'utf8').split('\n').forEach((line,n)=>{
    if (/adsbygoogle|googlesyndication|doubleclick\.net|googletagservices|adservice\.google|popunder\b/i.test(line))
      report.findings.push(file+':'+(n+1)+' check advertising integration');
  });
}
const blocked = [
  {title:'[Quảng cáo] Nhà mẫu'}, {title:'[Sponsored] Demo'}, {title:'[AD] Demo'},
  {title:'Đối tác',isSponsored:true}, {title:'Đề xuất',isAd:true}, {title:'Bất ngờ',type:'promoted'},
  {title:'Chốt\u200b đơn ngay'}, {title:'XẢ KHO 50%'}, {title:'Soi cầu mỗi ngày'},
  {title:'[Tài trợ] Shop'}, {title:'[QC] Ưu đãi'}, {title:'Tặng quà',type:' sponsored '},
  {title:'Chot don ngay'}, {title:'[Quảng\u2060 cáo] ưu đãi'}
];
const clean = ['Đêm bình yên','Phát trực tiếp của dàn nhạc giao hưởng','Cách nhận biết quảng cáo giả','Karaoke ngày mới'];
const rows = [...blocked,...clean.map(title=>({title}))].map((v,i)=>({...v,videoId:'qa'+String(i).padStart(9,'0'),author:'QA',lengthSeconds:240}));
async function run(engine) {
  const isChrome = engine===chromium;
  const b = await engine.launch(isChrome ? {args:['--mute-audio'],executablePath:process.env.CHROMIUM_PATH || undefined} : {});
  const result = {browser:engine.name(),popups:0,ads:[],errors:[]};
  report.browsers.push(result);
  const fail = msg=>report.findings.push(engine.name()+': '+msg);
  try {
    const ctx = await b.newContext({...devices['iPhone 17'], serviceWorkers:'block'});
    const p = await ctx.newPage();
    p.setDefaultTimeout(10000);
    ctx.on('page',tab=>{result.popups++;tab.close().catch(()=>{});});
    p.on('dialog',d=>{fail('unexpected dialog '+d.type());d.dismiss().catch(()=>{});});
    p.on('pageerror',e=>result.errors.push(e.name));
    p.on('request',r=>{
      const u=new URL(r.url());
      if (/(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com)$|^adservice\.google\./i.test(u.hostname))
        result.ads.push(u.hostname);
    });
    if (!live) {
      await ctx.route('**/*',r=>{
        const u=new URL(r.request().url());
        if (u.pathname.startsWith('/api/v1/') || u.pathname==='/api/feed') return r.fulfill({
          headers:{'Access-Control-Allow-Origin':'*'},json: u.pathname.includes('/videos/')?{}:rows
        });
        if (u.origin===base && /^\/(app\.js|styles\.css|media-tools\.js|icons\/[\w.-]+|fonts\/[\w.-]+)?$/.test(u.pathname))
          return r.fulfill({path:path.resolve(u.pathname.slice(1)||'index.html')});
        return r.abort();
      });
    }
    await p.goto(live?'https://lenhutho50-cyber.github.io/ThoTubePWA/':base+'/',{waitUntil:'domcontentloaded'});
    await p.waitForURL(base+'/',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(()=>window.ThoTubeFeedEngine && document.querySelector('.video-card') && !document.querySelector('#feedSection').hasAttribute('aria-busy'));
    result.build=await p.locator('script[src*="app.js"]').getAttribute('src');
    if (!result.build.endsWith('v='+version)) fail('version mismatch');
    result.filter=await p.evaluate(({rows,clean})=>{
      const engine=window.ThoTubeFeedEngine;
      const check=items=>{
        const titles=items.filter(Boolean).map(x=>x.title);
        return {leaks:titles.filter(t=>!clean.includes(t)),missing:clean.filter(t=>!titles.includes(t))};
      };
      return {normalized:check(rows.map(engine.normalizeItem)),feed:check(engine.allocateSmartFeed(rows))};
    },{rows,clean});
    for (const [k,v] of Object.entries(result.filter)) if(v.leaks.length||v.missing.length) fail(k+' filter');
    await p.locator('#toggleSearchBtn').click();
    await p.locator('#searchInput').fill('phim tai lieu dong vat viet nam');
    await p.locator('#searchInput').press('Enter');
    await p.waitForFunction(()=>!document.querySelector('#feedSection').hasAttribute('aria-busy'));
    await p.waitForTimeout(800);
    const rendered=await p.locator('.video-card-title').allTextContents();
    result.cards=rendered.length;
    if (!rendered.length || (!live && (rendered.some(t=>!clean.includes(t)) || clean.some(t=>!rendered.includes(t))))) fail('search cards');
    if (await p.locator('a[target="_blank"]:not([rel~="noopener"]):not([rel~="noreferrer"])').count()) fail('unprotected new tab');
    if (!live) {
      await p.evaluate(()=>{
        const a=document.querySelector('#openLiveChatExternal');
        document.body.append(a);
        a.hidden=false;
        a.style.cssText='display:block!important;position:fixed;z-index:99999;top:0;left:0;width:100px;height:44px';
        a.href='https://www.youtube.com/live_chat?v=qa000000001';
        window.qaLinks=[];
        window.addEventListener('click',event=>{
          if(event.target===a){window.qaLinks.push(a.host);event.preventDefault();}
        });
        a.click();
      });
      const link=p.locator('#openLiveChatExternal');
      await link.click();
      await link.evaluate(a=>{a.href='https://sale.invalid/'});
      await link.click();
      result.allowedLinks=await p.evaluate(()=>window.qaLinks);
      if(result.allowedLinks.join(',')!=='www.youtube.com') fail('link guard');
      await link.evaluate(a=>a.remove());
      await p.evaluate(()=>{
        window.qaOpens=[];
        window.open=(url,target,features)=>{window.qaOpens.push([String(url),target,features]);return null};
        document.querySelector('.vc-like').click();
        document.querySelector('.vc-comment').click();
      });
      result.synthetic=await p.evaluate(()=>window.qaOpens.splice(0).length);
      if (result.synthetic) fail('scripted popup');
      await p.locator('.vc-comment').first().click();
      if (await p.evaluate(()=>window.qaOpens.length)) fail('inline comments opened a popup');
      await p.locator('.community-link').click();
      await p.locator('#closeSubModalBtn').click();
      await p.locator('.vc-like').first().press('Enter');
      const actions=await p.evaluate(()=>window.qaOpens);
      result.userActions=actions.length;
      if (actions.length!==2||!actions[0][0].endsWith('#comments')||actions.some(([url,target,features])=>
        !/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}(#comments)?$/.test(url)||target!=='_blank'||!features?.includes('noopener'))) fail('user actions');
    }
    if (result.popups || result.ads.length || result.errors.length || new URL(p.url()).origin!==base) fail('unexpected navigation, advertising or page error');
  } finally { await b.close(); }
}
(async()=>{
  for(const engine of [chromium,webkit]) {
    try { await run(engine); } catch(e) { report.findings.push(engine.name()+': '+e.message.split('\n')[0]); }
  }
  console.log(JSON.stringify(report,null,2));
  if(report.findings.length) process.exitCode=1;
})();
