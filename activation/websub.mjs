// YouTube WebSub. Subscribe only to the curated list, never to request-supplied URLs.
import { hex, reply } from './http.mjs';
const topic = id => 'https://www.youtube.com/xml/feeds/videos.xml?channel_id=' + id;
const hub = 'https://pubsubhubbub.appspot.com/';
const ttl = 7 * 86400000;

export async function renewSubscriptions(env, ids) {
  if (!env.PUSH_ORIGIN) return {};
  const db = env.FEEDS, now = Date.now();
  const rows = await db.prepare("SELECT name,body FROM feed_state WHERE name GLOB 'lease:*'").all();
  const leases = new Map(rows.results.map(r=>[r.name.slice(6),JSON.parse(r.body)]));
  const active = ids.filter(id=>leases.get(id)?.expires > now).length;
  const pending = ids.filter(id=> (leases.get(id)?.retry || 0) <= now).sort((a,b)=>(leases.get(a)?.retry||0)-(leases.get(b)?.retry||0));
  let accepted = 0;
  for (const id of pending.slice(0,3)) {
    const lease = leases.get(id) || {token:crypto.randomUUID(),secret:hex(crypto.getRandomValues(new Uint8Array(32)))};
    lease.retry = now + 2*3600000;
    await db.prepare('INSERT OR REPLACE INTO feed_state(name,body,updated) VALUES (?,?,?)')
      .bind('lease:'+id,JSON.stringify(lease),now).run();
    const params = new URLSearchParams({
      'hub.mode':'subscribe','hub.topic':topic(id),'hub.verify':'async','hub.secret':lease.secret,
      'hub.callback':env.PUSH_ORIGIN+'/updates/'+id+'/'+lease.token
    });
    try {
      const res = await fetch(hub,{method:'POST',body:params,redirect:'manual',signal:AbortSignal.timeout(4000)});
      await res.body?.cancel();
      if (res.ok) accepted++;
      if (res.status===429 || res.status===503) break;
    } catch {}
  }
  await db.prepare("DELETE FROM feed_state WHERE name GLOB 'push:*' AND updated < ?").bind(now-ttl).run();
  return {active,requested:accepted};
}

export async function pushed(db, since = Date.now()-ttl) {
  const rows = await db.prepare("SELECT body,updated FROM feed_state WHERE name GLOB 'push:*' AND updated >= ? ORDER BY updated DESC LIMIT 100").bind(since).all();
  return rows.results.map(r=>({...JSON.parse(r.body),savedAt:r.updated}));
}

export async function receiveUpdate(request,env,ids,parse) {
  const url = new URL(request.url);
  const [, ,id,token,extra] = url.pathname.split('/');
  if (!env.PUSH_ORIGIN || url.origin!==env.PUSH_ORIGIN || !ids.includes(id) || !token || extra!==undefined) return reply(null,{status:404});
  const db = env.FEEDS;
  const row = await db.prepare('SELECT body,updated FROM feed_state WHERE name=?').bind('lease:'+id).first();
  const lease = row && JSON.parse(row.body);
  if (!lease || lease.token!==token) return reply(null,{status:404});
  if (request.method==='GET') {
    const q=url.searchParams, challenge=q.get('hub.challenge'), seconds=Number(q.get('hub.lease_seconds'));
    if (q.get('hub.mode')!=='subscribe'||q.get('hub.topic')!==topic(id)||!challenge||challenge.length>1024||
        !Number.isSafeInteger(seconds)||seconds<=0) return reply(null,{status:400});
    lease.expires=Date.now()+Math.min(seconds,864000)*1000;
    lease.retry=lease.expires-Math.min(seconds*250,3600000);
    await db.prepare('INSERT OR REPLACE INTO feed_state(name,body,updated) VALUES (?,?,?)')
      .bind('lease:'+id,JSON.stringify(lease),Date.now()).run();
    return reply(challenge,{headers:{'Content-Type':'text/plain; charset=utf-8'}});
  }
  if(request.method!=='POST'||!request.body) return reply(null,{status:405});
  const match=/^sha(1|256)=([a-f\d]+)$/i.exec(request.headers.get('X-Hub-Signature')||'');
  if(!match||match[2].length!==(match[1]==='1'?40:64)) return reply(null,{status:403});
  const reader=request.body.getReader(), bytes=new Uint8Array(131072);
  let n=0;
  for(;;) {
    const {done,value}=await reader.read();
    if(done)break;
    if(n+value.length>bytes.length){await reader.cancel();return reply(null,{status:413});}
    bytes.set(value,n); n+=value.length;
  }
  const body=bytes.subarray(0,n);
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(lease.secret),
    {name:'HMAC',hash:'SHA-'+match[1]},false,['verify']);
  const sig=Uint8Array.from(match[2].match(/../g),v=>parseInt(v,16));
  if(!await crypto.subtle.verify('HMAC',key,sig,body)) return reply(null,{status:403});
  for (const item of parse(new TextDecoder().decode(body),id,true)) {
    await db.prepare('INSERT OR REPLACE INTO feed_state(name,body,updated) VALUES (?,?,?)')
      .bind('push:'+item.videoId,JSON.stringify(item),Date.now()).run();
  }
  return reply(null,{status:204});
}
