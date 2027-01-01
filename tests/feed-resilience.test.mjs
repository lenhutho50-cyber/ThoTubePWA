import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import worker,{checkFeeds} from '../activation/worker.mjs';
import {renewSubscriptions} from '../activation/websub.mjs';

function setup(t) {
  const rows=new Map(), original=global.fetch,clock=Date.now;
  t.after(()=>{global.fetch=original;Date.now=clock});
  let now=clock();
  Date.now=()=>now;
  const db={prepare(sql){
    const all=async()=>({results:[...rows].filter(([key])=>key.startsWith(sql.includes('lease:')?'lease:':'push:')).map(([name,row])=>({name,...row}))});
    return {all,bind:(name,body,updated)=>({all,first:()=>rows.get(name),
      run:()=>{if(sql.startsWith('INSERT')) rows.set(name,{body,updated});}})};
  }};
  const env={FEEDS:db,PUBLIC_ACCESS:'true',SEARCH_SOURCE:'rss',CHANNEL_BACKUP:'latest',INVIDIOUS_ORIGINS:'https://channels.example'};
  const call=(path,init)=>worker.fetch(new Request(new URL(path,'https://qa.example'),init),env);
  return {env,rows,call,tick:ms=>now+=ms};
}

test('RSS outage trips circuit, respects Retry-After, rotates latest and resumes',async t=>{
  const {env,tick,call}=setup(t);
  let probes=0,recovered=false;
  const requested=[];
  global.fetch=async input=>{
    const u=new URL(input);
    if(u.pathname==='/api/v1/trending')return Response.json([{videoId:'12345678901',title:'Trending'}]);
    if(u.pathname==='/oembed') return Response.json({provider_name:'YouTube',type:'video',title:'Music'});
    if(u.pathname==='/feeds/videos.xml'){
      probes++;
      if(recovered)return new Response('<entry><yt:videoId>abcdefghijk</yt:videoId><title>Bolero trữ tình</title></entry>');
      return new Response(null,{status:probes===1?429:503,headers:{'Retry-After':'5400'}});
    }
    assert.match(u.pathname,/^\/api\/v1\/channels\/UC[\w-]{22}\/latest$/);
    const authorId=u.pathname.split('/')[4];
    requested.push(authorId);
    return Response.json({videos:[{videoId:'abcdefghi'+String(requested.length).padStart(2,'0'),title:'Karaoke beat chuẩn',authorId},
      {videoId:'wrong000001',title:'Bad',authorId:'anotherchannel'},
      {videoId:'wrong000002',title:'Bad',authorId,liveNow:true}]});
  };
  const first=await checkFeeds(env,Date.now());
  assert.equal(probes,2);
  assert.equal(first.rssCircuit.until,Date.now()+5400000);
  assert.equal(first.latestChannels,5);
  assert.equal(first.searches,1);
  tick(1800000);
  const second=await checkFeeds(env,Date.now());
  assert.equal(probes,2);
  assert.equal(second.rssRequests,0);
  assert.equal(new Set(requested).size,10);
  assert.equal((await (await call('/api/feed?action=search&q=karaoke')).json()).length,10);
  assert.equal((await (await call('/api/feed?action=search&q=bad')).json()).length,0);
  recovered=true;
  tick(3600001);
  const third=await checkFeeds(env,Date.now());
  assert.equal(third.rssChannels,14);
  assert.equal(third.rssCircuit,null);
  assert.equal(requested.length,10);
});

test('WebSub challenge, signed arrival, invalid signature, channel binding and privacy',async t=>{
  const {env,call}=setup(t);
  env.PUSH_ORIGIN='https://qa.example';
  const id='UCWEYgC77_ZlbDxStQyzOwfA';
  let params;
  global.fetch=async(url,opts)=>{params=opts.body;return new Response(null,{status:202})};
  assert.equal((await renewSubscriptions(env,[id])).requested,1);
  const callback=params.get('hub.callback');
  const q=new URLSearchParams({'hub.topic':params.get('hub.topic'),'hub.mode':'subscribe','hub.lease_seconds':'86400','hub.challenge':'ok'});
  assert.equal(await (await call(callback+'?'+q)).text(),'ok');
  assert.deepEqual(await renewSubscriptions(env,[id]),{active:1,requested:0});
  const post=(body,key)=>call(callback,{method:'POST',body,headers:{'X-Hub-Signature':'sha1='+createHmac('sha1',key).update(body).digest('hex')}});
  const body='<entry><yt:channelId>'+id+'</yt:channelId><yt:videoId>abcdefghijk</yt:videoId><title>Bolero trữ tình</title></entry>';
  assert.equal((await post(body,'no')).status,403);
  const secret=params.get('hub.secret');
  assert.equal((await post(body.replace(id,'mismatch'),secret)).status,204);
  const search=async()=> (await call('/api/feed?action=search&q=bolero')).json();
  assert.ok(!Array.isArray(await search()));
  assert.equal((await post(body,secret)).status,204);
  const items=await search();
  assert.equal(items.length,1);
  assert.equal(items[0].authorId,id);
  assert.ok(!JSON.stringify(items).includes(secret));
  assert.equal((await call('/updates/unknown/anything')).status,404);
});
