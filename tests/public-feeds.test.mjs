import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../activation/worker.mjs';

test('4.1 public app and legacy links work without a code DB', async () => {
  const env = {PUBLIC_ACCESS:'true',ASSETS:{fetch:()=>new Response('home')}};
  const call = (path,method='GET')=>worker.fetch(new Request('https://example.test'+path,{method}),env);
  assert.equal(await (await call('/')).text(),'home');
  for(const method of ['GET','POST']){
    const res=await call('/activate',method);
    assert.equal(res.status,303);
    assert.equal(res.headers.get('Location'),'/');
    assert.equal(res.headers.get('Set-Cookie'),null);
  }
  const version=await call('/session');
  assert.equal(version.status,204);
  assert.equal(version.headers.get('x-thotube-version'),'4.4.1');
  assert.match(decodeURIComponent(version.headers.get('x-thotube-notes')), /Nhạc của tôi/);
  assert.equal((await call('/api/feed?action=search&upstream=https://untrusted.example')).status,400);
});

test('scheduled probes preserve last good data, switch sources and expire stale metadata',async t=>{
  const rows=new Map();
  const env={PUBLIC_ACCESS:'true',INVIDIOUS_ORIGINS:'https://first.test,https://next.test',
    FEEDS:{prepare:()=>({bind:(name,body,updated)=>({
      run:()=>rows.set(name,{body,updated}),first:()=>rows.get(name)
    })})}};
  const call=path=>worker.fetch(new Request('https://example.test'+path),env);
  const original=globalThis.fetch;
  t.after(()=>{ globalThis.fetch=original; });
  globalThis.fetch=async input=>{
    const u=new URL(input);
    if(u.hostname==='www.youtube.com') return new Response('<entry><yt:videoId>12345678901</yt:videoId><title>Đường xa</title><name>Kênh</name></entry>');
    if(u.hostname==='first.test') return Response.json([{wrong:'format'}]);
    const item={videoId:'abcdefghijk',title:'Karaoke Việt Nam'};
    return Response.json(u.pathname.includes('/videos/') ? item : [item]);
  };
  await worker.scheduled({},env);
  const health=await (await call('/api/health')).json();
  assert.ok(health.video && health.home && health.search && health.channels===5);
  assert.equal((await call('/api/feed?action=trending')).headers.get('x-thotube-source'),'online');
  globalThis.fetch=async()=>{throw new Error('timeout');};
  await worker.scheduled({},env);
  assert.equal((await (await call('/api/health')).json()).home,false);
  const result=await call('/api/feed?action=search&q=duong+xa');
  assert.equal(result.headers.get('x-thotube-source'),'catalog');
  assert.deepEqual((await result.json()).map(v=>v.videoId),['12345678901']);
  assert.equal((await (await call('/api/feed?action=trending')).json()).length,2);
  assert.equal((await call('/api/feed?action=search&q=live&features=live')).status,502);
  for(const row of rows.values())row.updated=0;
  assert.equal((await call('/api/feed?action=trending')).status,502);
});

test('partial provider outage keeps prior groups, tracks late jobs and recovers', async t => {
  const rows = new Map();
  const env = {PUBLIC_ACCESS:'true',INVIDIOUS_ORIGINS:'https://test-source.example',
    FEEDS:{prepare:()=>({bind:(name,body,updated)=>({
      run:()=>rows.set(name,{body,updated}),first:()=>rows.get(name)
    })})}};
  const read=async path=>(await worker.fetch(new Request('https://app.example'+path),env)).json();
  const originalFetch=globalThis.fetch, originalNow=Date.now;
  t.after(()=>{globalThis.fetch=originalFetch;Date.now=originalNow;});
  const interval=1800000;
  let now=1800000000000, bad=false;
  Date.now=()=>now;
  globalThis.fetch=async input=>{
    const u=new URL(input);
    const rss=u.hostname==='www.youtube.com';
    if (bad && (rss || u.searchParams.has('q'))) return new Response(null,{status:503});
    if (rss) return new Response('<entry><yt:videoId>12345678901</yt:videoId><title>RSS</title></entry>');
    const search=u.searchParams.has('q');
    const item={videoId:search?'search00001':'home0000001',title:search?'Song':'Home'};
    return Response.json(u.pathname.includes('/videos/')?item:[item]);
  };
  const tick=()=>worker.scheduled({scheduledTime:now},env);
  const health=()=>read('/api/health');
  assert.equal((await health()).scheduler,'unverified');
  await tick();
  const first=now;
  now+=interval;
  bad=true;
  await tick();
  await tick();
  let h=await health();
  assert.equal(h.recordedRuns,2);
  assert.equal(h.scheduler,'on-time');
  assert.equal(h.failures.search1,503);
  assert.equal(h.available,3);
  const result=await read('/api/feed?action=search&q=song');
  assert.equal(result[0].title,'Song');
  assert.ok(!('savedAt' in result[0]));
  now+=interval*2;
  assert.equal((await health()).scheduler,'late');
  await tick();
  assert.equal((await health()).missedIntervals,1);
  now=first+7*86400000+1;
  await tick();
  assert.equal((await health()).available,1);
  bad=false;
  now+=interval;
  await tick();
  h=await health();
  assert.equal(h.available,3);
  assert.equal(h.searches,3);
  assert.equal(h.channels,5);
  assert.deepEqual(h.failures,{});
});

test('manual redirects are refused and a failed primary is retried after cooldown',async t=>{
  const original=globalThis.fetch, clock=Date.now;
  t.after(()=>{globalThis.fetch=original; Date.now=clock;});
  let now=clock();
  Date.now=()=>now;
  const env={PUBLIC_ACCESS:'true',INVIDIOUS_ORIGINS:'https://one.example,https://two.example'};
  const calls=[];
  let down=true;
  globalThis.fetch=async (input,opts)=>{
    const host=new URL(input).hostname;
    calls.push([host,opts.redirect]);
    if(host==='one.example' && down) return Response.redirect('https://untrusted.example/anything',302);
    return Response.json([{videoId:'aaaaaaaaaaa', title:host}]);
  };
  const get=async()=> (await (await worker.fetch(new Request('https://app.example/api/feed?action=trending'),env)).json())[0].title;
  assert.equal(await get(),'two.example');
  assert.deepEqual(calls,[['one.example','manual'],['two.example','manual']]);
  down=false;
  assert.equal(await get(),'two.example');
  now+=31000;
  assert.equal(await get(),'one.example');
  assert.equal(calls.length,4);
});

test('video 403 uses only exact IDs then bounded YouTube metadata',async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original;});
  const env={PUBLIC_ACCESS:'true',INVIDIOUS_ORIGINS:'https://details.example'};
  const call=()=>worker.fetch(new Request('https://app.example/api/feed?action=video&id=abcdefghijk'),env);
  let exact=true;
  global.fetch=async input=>{
    const u=new URL(input);
    if(u.pathname.startsWith('/api/v1/videos/')) return new Response(null,{status:403});
    if(u.pathname==='/oembed') {
      assert.equal(u.hostname,'www.youtube.com');
      assert.equal(u.searchParams.get('url'),'https://www.youtube.com/watch?v=abcdefghijk');
      return Response.json({type:'video',provider_name:'YouTube',title:'Basic',author_name:'Creator',html:'unsafe'});
    }
    return Response.json([{videoId:'wrong000001',title:'Other'},...(exact?[{videoId:'abcdefghijk',title:'Exact'}]:[])]);
  };
  const res=await call();
  assert.equal(res.headers.get('x-thotube-source'),'search-id');
  assert.equal((await res.json()).title,'Exact');
  exact=false;
  const basic=await call();
  assert.equal(basic.headers.get('x-thotube-source'),'oembed');
  assert.deepEqual(await basic.json(),{videoId:'abcdefghijk',title:'Basic',author:'Creator',isLive:false});
});

test('one failed search cannot disable live results or promote old videos',async t=>{
  const original=global.fetch;
  t.after(()=>{global.fetch=original;});
  const env={PUBLIC_ACCESS:'true',INVIDIOUS_ORIGINS:'https://live.example'};
  const call=q=>worker.fetch(new Request('https://app.example/api/feed?action=search&q='+q),env);
  global.fetch=async input=>{
    const u=new URL(input);
    if(u.searchParams.has('features')||u.searchParams.get('q')==='bad')return new Response(null,{status:502});
    return Response.json([{videoId:'abcdefghijk',title:'Replay'},{videoId:'12345678901',title:'Live',liveNow:true}]);
  };
  assert.equal((await call('bad')).status,502);
  const live=await call('sport&features=live');
  assert.equal(live.headers.get('x-thotube-source'),'live-filtered');
  assert.deepEqual((await live.json()).map(v=>v.videoId),['12345678901']);
  assert.equal((await (await call('sport')).json()).length,2);
});

test('RSS index stays usable without blocked search or detail endpoints and reports stale batches',async t=>{
  const rows=new Map();
  const env={PUBLIC_ACCESS:'true',SEARCH_SOURCE:'rss', INVIDIOUS_ORIGINS:'https://legacy.example',
    FEEDS:{prepare:()=>({bind:(name,body,updated)=>({
      run:()=>rows.set(name,{body,updated}),first:()=>rows.get(name)
    })})}};
  const read=path=>worker.fetch(new Request('https://local.example'+path),env);
  const original=global.fetch;
  t.after(()=>{global.fetch=original});
  const clock=Date.now;
  let now=clock();
  t.after(()=>{Date.now=clock});
  Date.now=()=>now;
  let blocked=0,offline=false,limited=false,count=0;
  global.fetch=async input=>{
    const u=new URL(input);
    if(u.pathname==='/api/v1/trending')return Response.json([{title:'Popular',videoId:'12345678901'}]);
    if(u.pathname==='/oembed')return Response.json({provider_name:'YouTube',type:'video',title:'New'});
    if(u.pathname==='/feeds/videos.xml' && count++===11 && limited) {
      return new Response(null,{status:429,headers:{'Retry-After':'5400'}});
    }
    if(u.pathname==='/feeds/videos.xml')return offline ? new Response(null,{status:503}):
      new Response('<entry><yt:videoId>abc12345678</yt:videoId><title>Nhạc trẻ · Bolero trữ tình · Karaoke beat chuẩn</title><name>Kênh</name></entry>');
    blocked++;
    return new Response(null,{status:403});
  };
  await worker.scheduled({scheduledTime:Date.now()},env);
  const h=await (await read('/api/health')).json();
  assert.equal(h.channels,14);
  assert.equal(h.searchSource,'rss-index');
  assert.equal(h.searches,3);
  assert.equal(h.videoSource,'oembed');
  const catalog=await read('/api/feed?action=search&q=nhac+tre+moi+nhat');
  assert.equal(catalog.headers.get('x-thotube-source'),'catalog');
  assert.equal((await catalog.json())[0].videoId,'abc12345678');
  const details=await read('/api/feed?action=video&id=yyyyyyyyyyy');
  assert.equal(details.headers.get('x-thotube-source'),'oembed');
  count=0; limited=true;
  await worker.scheduled({},env);
  const partial=await (await read('/api/health')).json();
  assert.equal(partial.channels,13);
  assert.equal(partial.failures.rss11,429);
  assert.equal(JSON.parse(rows.get('rss').body).length,14);
  assert.equal(partial.coolingChannels,1);
  assert.equal(partial.nextRetryAfter,now+5400000);
  limited=false;
  count=0;
  now+=1800000;
  await worker.scheduled({},env);
  assert.equal(count,13);
  assert.equal((await (await read('/api/health')).json()).failures.rss11,'cooldown');
  now+=3600001;
  count=0;
  await worker.scheduled({},env);
  const recovered=await (await read('/api/health')).json();
  assert.equal(count,14);
  assert.equal(recovered.coolingChannels,0);
  assert.equal(recovered.channels,14);
  assert.deepEqual(recovered.failures,{});
  offline=true;
  await worker.scheduled({},env);
  assert.equal((await (await read('/api/health')).json()).searches,0);
  assert.equal((await (await read('/api/feed?action=search&q=karaoke')).json()).length,1);
  assert.equal(blocked,0);
});

test('Only public versioned scripts and CSS may be reused', async () => {
  const assets = {fetch:()=>new Response('test')};
  for (const [path,cacheable] of [['/app.js?v=4.4.1',true],['/styles.css?v=4.4.1',true],['/app.js?v=4.3.0',false],['/app.js',false],['/',false],['/session-guard.js',false]]) {
    const response=await worker.fetch(new Request('https://example.test'+path),{PUBLIC_ACCESS:'true',ASSETS:assets});
    assert.equal(response.headers.get('cache-control'),cacheable?'private, max-age=86400, immutable':'private, no-store');
  }
});

test('Music byte ranges support iPhone probes, seeks and incomplete requests', async () => {
  const env = {PUBLIC_ACCESS:'true', ASSETS:{fetch:()=>new Response('abcdefghij',{headers:{'Content-Length':'10'}})}};
  for (const [range,expected,status,cr] of [
    ['bytes=0-1','ab',206,'bytes 0-1/10'],['bytes=5-','fghij',206,'bytes 5-9/10'],
    ['bytes=2-5','cdef',206,'bytes 2-5/10'],['bytes=-3','hij',206,'bytes 7-9/10'],
    ['bytes=10-','',416,'bytes */10'],['bytes=4-3','',416,'bytes */10']]) {
    const r=await worker.fetch(new Request('https://example.test/music/track1.mp3',{headers:{Range:range}}),env);
    assert.equal(r.status,status);
    assert.equal(r.headers.get('Content-Range'),cr);
    assert.equal(await r.text(),expected);
  }
});
