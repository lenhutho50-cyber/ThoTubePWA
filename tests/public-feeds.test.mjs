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
  assert.equal(version.headers.get('x-thotube-version'),'4.1.1');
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
