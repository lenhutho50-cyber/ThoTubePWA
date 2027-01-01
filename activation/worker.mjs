import { renewSubscriptions, pushed, receiveUpdate } from './websub.mjs';
import music from './music.json' with { type: 'json' };
import { startupImages, startupLinks } from './startup-images.mjs';
import { normalizeActivationCode } from './code-format.mjs';
import { reply, redirect, hex, hash, readForm, rateLimited, cookieValue, sameOrigin } from './http.mjs';

const COOKIE = '__Host-thotube_session';
const DEFAULT_FEED_ORIGIN = 'https://yt.chocolatemoo53.com';
const FEED_MAX_BYTES = 1_500_000;
const FEED_TIMEOUT_MS = 3700;
const PUBLIC_FILES = new Set([
  '/manifest.webmanifest', '/sw.js', '/icons/apple-touch-icon.png',
  '/icons/favicon.png', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/thotube-logo.webp',
  ...startupImages.map(({ path }) => '/' + path)
]);

const messages = {
  invalid: 'Mã không hợp lệ, đã dùng hoặc đã bị thu hồi. Liên hệ người cấp mã nếu bạn vừa đổi máy.',
  rate: 'Bạn đã thử quá nhiều lần. Vui lòng đợi một phút rồi thử lại.',
  unavailable: 'Máy chủ đang bận. Vui lòng thử lại sau.'
};

function activationPage(message, status = 200) {
  const notice = message ? '<p role="alert" class="message">' + message + '</p>' : '';
  return reply('<!doctype html><html lang="vi"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<meta name="theme-color" content="#151419"><meta name="apple-mobile-web-app-capable" content="yes">' +
    '<title>Kích hoạt Tho Tube</title><link rel="manifest" href="/manifest.webmanifest?v=2">' +
    '<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png?v=2">' +
    '<link rel="icon" type="image/png" sizes="48x48" href="/icons/favicon.png?v=2">' +
    startupLinks +
    '<style>*,*::before,*::after{box-sizing:border-box}html{color-scheme:dark}' +
    'body{margin:0;min-height:100svh;display:grid;place-items:center;background:#151419;color:#fff;font:16px system-ui;' +
    'padding:max(24px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))}' +
    'main{width:min(100%,420px);padding:24px;border:1px solid #433d46;border-radius:18px;background:#201e24}' +
    'img{display:block;width:104px;height:104px;margin:0 auto 18px}' +
    'h1{font-size:25px;margin:0 0 8px}p{color:#d7cfd9;line-height:1.5}label{display:block;margin-top:22px}' +
    'input,button{width:100%;min-height:48px;margin-top:9px;border-radius:8px;font:inherit}' +
    'input{border:1px solid #7d7384;padding:10px 12px;background:#151419;color:#fff}' +
    'button{border:0;padding:10px 14px;background:#b71b3b;color:#fff;font-weight:700;cursor:pointer}' +
    '.message{color:#ffb2c0}details{margin-top:20px;color:#dfd6e1;font-size:14px}summary{min-height:44px;line-height:44px;cursor:pointer}' +
    '@media(max-height:480px){body{padding-block:8px}main{padding:12px 18px}img{width:52px;height:52px;float:right;margin:0 0 4px 6px}h1{font-size:21px}p,label,details{margin:6px 0}input,button{margin-top:4px}}</style></head><body>' +
    '<main><img width="104" height="104" src="/icons/apple-touch-icon.png?v=2" alt="Tho Tube"><h1>Kích hoạt Tho Tube</h1>' +
    '<p>Trên iPhone, hãy cài vào Màn hình chính rồi mở từ biểu tượng trước khi nhập mã.</p>' + notice +
    '<form method="post" action="/activate"><label for="code">Mã kích hoạt</label>' +
    '<input id="code" name="code" type="text" placeholder="THO-XXXX-…-XXXX" maxlength="48" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" required>' +
    '<button type="submit">Kích hoạt</button></form>' +
    '<details><summary>Cài trên iPhone</summary><p>Mở link trong Safari, chọn Chia sẻ, rồi Thêm vào Màn hình chính. Mở từ biểu tượng vừa thêm trước khi nhập mã. Mỗi mã chỉ dùng một lần. Khi đổi máy hoặc xóa dữ liệu, hãy liên hệ người cấp mã.</p></details>' +
    '</main></body></html>', {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; manifest-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    }
  });
}

async function authorized(request, db) {
  const raw = cookieValue(request, COOKIE);
  if (!/^[a-f0-9]{64}$/.test(raw || '')) return false;
  const active = await db.prepare('SELECT slot FROM activation_codes WHERE session_hash = ? AND revoked = 0')
    .bind(await hash(raw)).first();
  return Boolean(active);
}

async function redeem(request, env, url) {
  if (!sameOrigin(request, url)) return reply('Forbidden', { status: 403 });
  if (await authorized(request, env.DB)) return redirect('/');
  const form = await readForm(request);
  if (!form) return activationPage(messages.invalid, 400);
  const now = Math.floor(Date.now() / 1000);
  if (await rateLimited(request, env.DB, now, 'activation')) return activationPage(messages.rate, 429);

  const code = normalizeActivationCode(form.get('code'));
  if (!/^THO[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{24}$/.test(code)) return activationPage(messages.invalid, 400);
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const result = await env.DB.prepare('UPDATE activation_codes SET session_hash = ?, activated_at = ? ' +
    'WHERE code_hash = ? AND revoked = 0 AND session_hash IS NULL')
    .bind(await hash(token), now, await hash(code)).run();
  if (result.meta.changes !== 1) return activationPage(messages.invalid, 400);

  return redirect('/', COOKIE + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000');
}

function privateAsset(response) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Vary', 'Cookie');
  return new Response(response.body, { status: response.status, headers });
}

function feedOrigins(value = DEFAULT_FEED_ORIGIN) {
  const origins = [];
  for (const candidate of String(value).split(',')) {
    try {
      const url = new URL(candidate.trim());
      if (url.protocol === 'https:' && url.href === url.origin + '/'
          && !url.port && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname)) {
        origins.push(url.origin);
      }
    } catch (_) {}
  }
  return [...new Set(origins)].slice(0, 3);
}

function buildFeedQuery(params) {
  const action = params.get('action') || '';
  if (!['search', 'trending', 'video'].includes(action)) return null;
  const region = (params.get('region') || 'VN').toUpperCase();
  if (!/^[A-Z]{2}$/.test(region)) return null;
  const query = new URLSearchParams({ region, hl: 'vi' });
  let path = '/api/v1/' + action;
  if (action === 'video') {
    const id = params.get('id') || '';
    if (!/^[\w-]{11}$/.test(id)) return null;
    path = '/api/v1/videos/' + id;
  } else if (action === 'search') {
    const q = (params.get('q') || '').trim();
    if (!q || q.length > 200) return null;
    query.set('type', 'video');
    query.set('q', q);
    const features = params.get('features');
    if (features && features !== 'live') return null;
    if (features) query.set('features', features);
  } else if (params.has('type')) {
    const type = params.get('type');
    if (!['Music', 'Gaming', 'Movies'].includes(type)) return null;
    query.set('type', type);
  }
  return { action, target: path + '?' + query };
}

async function boundedFeedJson(upstream, xml = false) {
  if (!upstream.ok || !xml && !/^application\/(?:[\w.+-]+\+)?json\b/i.test(upstream.headers.get('content-type') || '')
      || Number(upstream.headers.get('content-length')) > FEED_MAX_BYTES || !upstream.body) {
    await upstream.body?.cancel();
    throw Object.assign(new Error('Invalid upstream response'), {httpStatus:upstream.ok ? null : upstream.status});
  }
  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const pieces = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > FEED_MAX_BYTES) {
        await reader.cancel();
        throw new Error('Upstream body too large');
      }
      pieces.push(decoder.decode(chunk.value, { stream: true }));
    }
    pieces.push(decoder.decode());
    return xml ? pieces.join('') : JSON.parse(pieces.join(''));
  } finally {
    reader.releaseLock();
  }
}

const TRUSTED_AVATAR_HOST = /^(?:(?:[\w-]+\.)*chocolatemoo53\.com|yt3\.ggpht\.com|[\w-]+\.googleusercontent\.com|i\.ytimg\.com)$/i;

function pickAvatarUrl(thumbnails) {
  if (!Array.isArray(thumbnails)) return '';
  const valid = [];
  for (const t of thumbnails) {
    if (!t || typeof t.url !== 'string') continue;
    try {
      const u = new URL(t.url);
      if (u.protocol === 'https:' && TRUSTED_AVATAR_HOST.test(u.hostname)) {
        valid.push({ url: u.href, width: Number(t.width) || 0 });
      }
    } catch (_) {}
  }
  if (!valid.length) return '';
  valid.sort((a, b) => a.width - b.width);
  return (valid.find((x) => x.width >= 72) || valid[valid.length - 1]).url;
}

function normalizePublishedSec(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  const sec = n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
  const nowSec = Math.floor(Date.now() / 1000);
  if (sec < 1104537600 || sec > nowSec + 300) return null;
  return sec;
}

function extractHandle(item) {
  if (typeof item.channelHandle === 'string' && /^@[\w.-]{2,80}$/.test(item.channelHandle.trim())) {
    return item.channelHandle.trim();
  }
  if (typeof item.authorUrl === 'string' && item.authorUrl.startsWith('/@')) {
    return item.authorUrl.slice(1, 81);
  }
  return '';
}

function feedVideoMetadata(item) {
  if (!item || item.isAd === true || item.isSponsored === true || /^(ad|sponsored|promoted)$/i.test(String(item.type).trim()) || typeof item.videoId !== 'string' || !/^[\w-]{11}$/.test(item.videoId)
      || typeof item.title !== 'string' || !item.title.trim()) return null;
  const result = {};
  for (const key of ['videoId', 'title', 'author', 'publishedText', 'viewText', 'viewCountText']) {
    if (typeof item[key] === 'string') result[key] = item[key].slice(0, key === 'title' ? 500 : 200);
  }
  for (const key of ['lengthSeconds', 'viewCount', 'concurrentViewers']) {
    if (typeof item[key] === 'number' && Number.isFinite(item[key])) result[key] = item[key];
  }
  if (typeof item.authorId === 'string' && /^[\w-]{6,40}$/.test(item.authorId)) {
    result.authorId = item.authorId;
  }
  const handle = extractHandle(item);
  if (handle) result.channelHandle = handle;
  const avatar = typeof item.authorAvatar === 'string' ? item.authorAvatar : pickAvatarUrl(item.authorThumbnails);
  if (avatar) result.authorAvatar = avatar;
  const pub = normalizePublishedSec(item.published);
  const nowSec = Math.floor(Date.now() / 1000);
  const suspiciousZeroPub = pub !== null && Math.abs(nowSec - pub) < 900 && (!result.viewCount || result.viewCount === 0);
  if (pub !== null && !suspiciousZeroPub) result.published = pub;
  if (item.isShort === true || item.type === 'shorts') result.isShort = true;
  result.isLive = item.liveNow === true || item.isLive === true;
  return result;
}

// Only scheduled public queries go to D1. No user queries, cookies or API keys.
const channels = ['UCWEYgC77_ZlbDxStQyzOwfA','UCXmAsrwLhR2io0YS6xcD54A',
  'UCPxDmJBnF04qaN_Jt5Qew_g','UCkna2OcuN1E6u5I8GVtdkOw','UCQ4JPrrur8XOuxNugXmc39g'];
const topics = ['karaoke beat chuẩn','nhạc trẻ mới nhất','bolero trữ tình'];
// Additional public channel feeds cover each offline category without a search API key.
const musicChannels = [
  'UCRmTtUMRGr2uC-c6L3r90NQ','UCmmZ9wPFUp-v7U_jQEKnp4g','UCP7iucvn_NtNbqIucAoiIaQ',
  'UCaQdDZX9Qdc_hQoPniPmw7g','UCEY_NBZzmBrem6JuRQAWCdQ','UCNqz53FCc3mUg5NyzHxsXGQ',
  'UCdegjMAM6w7Mw8yRFJqvorg','UCNLL7oTcn3dOG6J5d9nmCrg','UCnyA0-s59wttVMIwCuA71Jw'
];

function normalizeText(text) {
  return text.normalize('NFD').toLowerCase().replace(/đ/g,'d').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
async function requestSource(origin, query, ms) {
  const data = await boundedFeedJson(await fetch(new URL(query.target, origin), {
    headers: {Accept:'application/json'}, signal:AbortSignal.timeout(ms), redirect:'manual'
  }));
  if (query.action === 'video') {
    const item = feedVideoMetadata(data);
    return item && query.target.startsWith('/api/v1/videos/' + item.videoId + '?') ? item : null;
  }
  if (!Array.isArray(data)) return null;
  const items = data.slice(0,100).map(feedVideoMetadata).filter(Boolean);
  return items.length || (!data.length && query.action === 'search') ? items : null;
}

// Only use a verified match. A related video is not a substitute for the requested ID.
async function alternateDetails(origins, id, deadline) {
  if (!/^[\w-]{11}$/.test(id)) return null;
  const search = buildFeedQuery(new URLSearchParams({action:'search',q:id}));
  for (const origin of origins) {
    const left = deadline - Date.now();
    if (left < 200) break;
    try {
      const results = await requestSource(origin,search,Math.min(1100,Math.ceil(left * .6)));
      const exact = results?.find(item => item.videoId === id);
      if (exact) return {item:exact,source:'search-id'};
    } catch {}
  }
  const ms = deadline - Date.now();
  if (ms < 100) return null;
  try {
    const endpoint = new URL('https://www.youtube.com/oembed');
    endpoint.searchParams.set('url','https://www.youtube.com/watch?v='+id);
    endpoint.searchParams.set('format','json');
    const data = await boundedFeedJson(await fetch(endpoint, {
      redirect:'manual',signal:AbortSignal.timeout(Math.min(ms,1500))
    }));
    if (data?.type !== 'video' || data.provider_name !== 'YouTube') return null;
    const item = feedVideoMetadata({videoId:id,title:data.title,author:data.author_name});
    return item ? {item,source:'oembed'} : null;
  } catch { return null; }
}

async function channelItems(channel) {
  const response = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel,
    {redirect:'manual',signal:AbortSignal.timeout(4500)});
  if ([429,503].includes(response.status)) {
    const value = response.headers.get('Retry-After')?.trim() || '';
    const retryAt = /^[0-9]+$/.test(value) ? Date.now()+Number(value)*1000 : Date.parse(value);
    await response.body?.cancel().catch(()=>{});
    throw Object.assign(new Error('RSS unavailable'),{httpStatus:response.status,retryAt});
  }
  return parseFeed(await boundedFeedJson(response,true),channel);
}

function parseFeed(xml,channel,signed=false) {
  const read = (src, tag) => (src.split('<'+tag+'>')[1]?.split('</'+tag+'>')[0] || '')
    .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  return xml.split('<entry>').slice(1,16).filter(entry=>{
    const from=read(entry,'yt:channelId');
    return from ? from===channel : !signed;
  }).map(entry => feedVideoMetadata({
    videoId: read(entry,'yt:videoId'),title:read(entry,'title'),author:read(entry,'name'),
    authorId:channel,published:Date.parse(read(entry,'published'))
  })).filter(Boolean);
}

async function latestVideos(origin,id) {
  const data=await boundedFeedJson(await fetch(origin+'/api/v1/channels/'+id+'/latest',
    {redirect:'manual',signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}}));
  const list=Array.isArray(data)?data:data?.videos;
  if(!Array.isArray(list)) return [];
  return list.map(feedVideoMetadata).filter(v=>v && v.authorId===id && !v.isLive).slice(0,15);
}

async function saveState(db, name, data) {
  return db.prepare('INSERT OR REPLACE INTO feed_state(name,body,updated) VALUES (?,?,?)')
    .bind(name,JSON.stringify(data),Date.now()).run();
}
async function readState(db, key) {
  if (!db) return null;
  const row = await db.prepare('SELECT body,updated FROM feed_state WHERE name=?').bind(key).first();
  return row ? {updated:row.updated,data:JSON.parse(row.body)} : null;
}

const RETAIN_MS = 7 * 86400000;
const INTERVAL = 30 * 60000;

// Rows from 4.1.1 did not record groups. Retain these during a partial
// migration, but never advance their original expiry when other probes work.
function usable(row, now) {
  if (!Array.isArray(row?.data) || now - row.updated >= RETAIN_MS) return [];
  return row.data.filter(v => v && !v.isLive && now - (v.savedAt ?? row.updated) < RETAIN_MS);
}

async function refreshPool(db, key, groups, previous, now) {
  const fresh = [];
  const replaced = new Set();
  for (const [bucket,list] of groups) {
    for (const v of list) {
      if (v.isLive) continue;
      const {videoId,title,author,published,lengthSeconds,isShort,viewCount,authorId,channelHandle,authorAvatar} = v;
      fresh.push({videoId,title,author,published,lengthSeconds,isShort,viewCount,authorId,channelHandle,authorAvatar,bucket,savedAt:now});
      replaced.add(bucket);
    }
  }
  const old = usable(previous,now);
  if (!fresh.length) return old;
  for (const v of old) {
    if (v.bucket ? replaced.has(v.bucket) : replaced.size === groups.length) continue;
    fresh.push({...v,savedAt:v.savedAt ?? previous.updated});
  }
  await saveState(db,key,fresh);
  return fresh;
}

function probeError(error) {
  return error?.name === 'TimeoutError' ? 'timeout' : error?.httpStatus || 'invalid-or-unreachable';
}

export async function checkFeeds(env, scheduledTime = null) {
  const db = env.FEEDS;
  const origins = feedOrigins(env.INVIDIOUS_ORIGINS || DEFAULT_FEED_ORIGIN);
  const [priorApi,priorRss,priorHealth] = await Promise.all(
    ['api','rss','health'].map(name => readState(db,name)));
  const failures = {};
  async function probe(params, name) {
    const query = buildFeedQuery(new URLSearchParams(params));
    for (const origin of origins) {
      try {
        const result = await requestSource(origin,query,4500);
        if (query.action === 'video' ? result : result?.length) {
          delete failures[name];
          return result;
        }
        failures[name] = 'no-valid-items';
      } catch (e) { failures[name] = probeError(e); }
    }
    return null;
  }
  const useRss = env.SEARCH_SOURCE === 'rss';
  const monitored = useRss ? channels.concat(musicChannels) : channels;
  const queries = ['action=trending', ...(useRss ? [] : topics).map(q=>'action=search&q='+encodeURIComponent(q))];
  const batches = await Promise.all(queries.map(async (params,i) =>
    (await probe(params,i ? 'search'+i : 'home'))?.slice(0,30) || []));
  // A host-wide outage should cost at most two failed probes, not 14 every tick.
  const feeds = monitored.map(()=>[]);
  const rssBackoff = {}, previous = priorHealth?.data?.rssBackoff || {};
  const circuit = priorHealth?.data?.rssCircuit;
  let rssCircuit = circuit?.until > Date.now() ? circuit : null;
  const due = [];
  for (const [i,id] of monitored.entries()) {
    if (previous[id]?.until > Date.now()) {
      rssBackoff[id]=previous[id];
      failures['rss'+i]='cooldown';
    } else due.push(i);
  }
  let probes=0, rejected=0;
  for (let start=0; !rssCircuit && start<due.length; start+=2) {
    if (start && useRss) await new Promise(resolve=>setTimeout(resolve,250));
    await Promise.all(due.slice(start,start+2).map(async i=>{
      const id=monitored[i], key='rss'+i;
      probes++;
      try {
        feeds[i]=await channelItems(id);
        if (!feeds[i].length) failures[key]='no-valid-items';
      } catch(e) {
        failures[key]=probeError(e);
        if ([429,503].includes(failures[key])) {
          rejected++;
          const recent = previous[id]?.until > Date.now()-86400000;
          const strikes=Math.min(4,(recent ? previous[id].strikes : 0)+1);
          const delay = failures[key]===503 && !useRss ? INTERVAL : INTERVAL*2**strikes;
          const until=Date.now()+delay;
          rssBackoff[id]={strikes,until:Math.max(until,Number.isFinite(e.retryAt)?e.retryAt:0)};
        }
      }
    }));
    if (useRss && rejected>=2 && rejected===probes) {
      const strikes=Math.min(4,(circuit?.strikes||0)+1);
      const until=Math.max(Date.now()+INTERVAL*2**strikes,...Object.values(rssBackoff).map(x=>x.until));
      rssCircuit={strikes,until};
    }
  }
  const rssChannels=feeds.filter(a=>a.length).length;
  const useLatest=useRss && env.CHANNEL_BACKUP==='latest' && origins.length>0;
  let latestChannels=0;
  let cursor=(priorHealth?.data?.channelCursor||0)%monitored.length;
  let latestUntil=priorHealth?.data?.latestUntil||0;
  if (useLatest && latestUntil<=Date.now()) {
    // Rotate through missing channels. Keep spare subrequests for D1 and WebSub.
    let checked=0;
    for(let step=0; step<monitored.length && checked<5; step++){
      // Step three is coprime with the 14 channels and mixes news and music.
      const i=(cursor*3)%monitored.length;
      cursor=(cursor+1)%monitored.length;
      if(feeds[i].length) continue;
      checked++;
      try {
        feeds[i]=await latestVideos(origins[0],monitored[i]);
        if(feeds[i].length) latestChannels++;
        else failures['latest'+i]='no-valid-items';
      } catch(e) {
        failures['latest'+i]=probeError(e);
        if([403,429,503].includes(e.httpStatus)){
          latestUntil=Date.now()+2*INTERVAL;
          break;
        }
      }
    }
  }
  const push = env.PUSH_ORIGIN ? await pushed(db).catch(()=>[]) : [];
  const subscriptions = await renewSubscriptions(env,monitored).catch(()=>({error:true}));
  const id = batches.flat()[0]?.videoId || feeds.flat()[0]?.videoId ||
    usable(priorApi,Date.now())[0]?.videoId || usable(priorRss,Date.now())[0]?.videoId;
  const primaryVideo = !id ? null : useRss
    ? !!await alternateDetails([],id,Date.now()+1600)
    : !!await probe('action=video&id='+id,'video');
  if (useRss && id && !primaryVideo) failures.video = 'oembed-unavailable';
  const alt = id && !primaryVideo && !useRss ? await alternateDetails(origins,id,Date.now()+2600) : null;
  const video = id ? primaryVideo || !!alt : null;
  const videoSource = primaryVideo ? (useRss ? 'oembed' : 'online') : alt?.source ?? null;
  const now = Date.now();
  const api = await refreshPool(db,'api',batches.map((list,i)=>[queries[i],list]),priorApi,now);
  const rss = await refreshPool(db,'rss',feeds.map((list,i)=>[monitored[i],list]),priorRss,now);
  // Count only results from this run, never mask a failed refresh with stale rows.
  const newPush=push.filter(v=>v.savedAt>(priorHealth?.updated||0));
  const fresh=feeds.flat().concat(newPush);
  const searches = useRss ? topics.filter((q,i)=>{
    if (searchCatalog(fresh,q).length) return true;
    failures['search'+(i+1)] = 'no-fresh-matches';
    return false;
  }).length : batches.slice(1).filter(list=>list.length).length;
  const summary = {scheduledTime,checkedAt:now,home:!!batches[0].length,search:searches>0,
    rssChannels,latestChannels,pushItems:push.length,rssRequests:probes,
    searchSource:useLatest?'channel-index':useRss?'rss-index':'online',monitoredChannels:monitored.length,
    searches,video,primaryVideo,videoSource,channels:feeds.filter(list=>list.length).length,
    available:new Set([...api,...rss,...push].map(v=>v.videoId)).size};
  const runs = priorHealth?.data?.runs || [];
  if (Number.isFinite(scheduledTime) && !runs.some(run=>run.scheduledTime===scheduledTime)) runs.push(summary);
  const status = {...summary,failures,rssBackoff,rssCircuit,latestUntil,channelCursor:cursor,subscriptions,
    cachedSearches:topics.filter(q=>searchCatalog([...api,...rss,...push],q).length).length,runs:runs.sort((a,b)=>a.scheduledTime-b.scheduledTime).slice(-48)};
  await saveState(db,'health',status);
  return status;
}

async function healthResponse(db) {
  const row = await readState(db,'health');
  const {runs=[],rssBackoff={},channelCursor,...data} = row?.data || {};
  const retryTimes = Object.values(rssBackoff).map(x=>x.until).filter(t=>t>Date.now());
  const circuitUntil = data.rssCircuit?.until > Date.now() ? data.rssCircuit.until : null;
  const last = runs.at(-1)?.scheduledTime || null;
  const scheduler = !last ? 'unverified' : Date.now()-last > INTERVAL+10*60000 ? 'late' : 'on-time';
  return Response.json({version:'4.4.1',checkedAt:row?.updated ?? null,...data,
    coolingChannels:circuitUntil ? data.monitoredChannels : retryTimes.length,nextRetryAfter:circuitUntil || (retryTimes.length ? Math.min(...retryTimes) : null),
    scheduler,lastScheduledAt:last,intervalMinutes:30,recordedRuns:runs.length,
    missedIntervals:runs.slice(1).reduce((n,r,i)=>n+Math.max(0,Math.round((r.scheduledTime-runs[i].scheduledTime)/INTERVAL)-1),0),
    recent:runs.slice(-4)}, {headers:{'Cache-Control':'no-store'}});
}

async function backup(env, url, query) {
  if (!env.FEEDS || url.searchParams.get('features') === 'live') return null;
  const lists = await Promise.all(['api','rss'].map(key => readState(env.FEEDS,key)));
  const pool = new Map();
  if(env.PUSH_ORIGIN) {
    const items=await pushed(env.FEEDS).catch(()=>[]);
    lists.unshift({data:items,updated:Date.now()});
  }
  for (const row of lists) {
    for (const {bucket,savedAt,...v} of usable(row,Date.now())) {
      if (!pool.has(v.videoId)) pool.set(v.videoId,v);
    }
  }
  const all = [...pool.values()];
  if (!all.length) return null;
  if (query.action === 'video') return pool.get(url.searchParams.get('id')) || null;
  if (query.action === 'trending') return all.sort((a,b)=>(b.published||0)-(a.published||0)).slice(0,70);
  return searchCatalog(all,url.searchParams.get('q'));
}

function searchCatalog(all,q) {
  // In the preset "nhac tre moi nhat", "moi nhat" is a sort order, not a title requirement.
  const term = normalizeText(q);
  const words = (term === 'nhac tre moi nhat' ? 'nhac tre' : term).split(' ').filter(Boolean);
  if (!words.length) return [];
  return all.filter(v => {
    const text = normalizeText(v.title+' '+(v.author || ''));
    return words.every(word=>text.includes(word));
  }).sort((a,b)=>(b.published || 0)-(a.published || 0)).slice(0,60);
}

const slowUntil = new Map();
async function handleFeedProxy(url, env, ctx) {
  if (url.search.length > 1600 || url.searchParams.has('upstream')) {
    return Response.json({ error: 'Invalid request' }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  const query = buildFeedQuery(url.searchParams);
  if (!query) {
    return Response.json({ error: 'Invalid parameters' }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  const cache = globalThis.caches?.default;
  const indexed = env.SEARCH_SOURCE === 'rss' && (query.action === 'video' ||
    (query.action === 'search' && !url.searchParams.has('features')));
  const origins = indexed ? [] : feedOrigins(env.INVIDIOUS_ORIGINS || DEFAULT_FEED_ORIGIN);
  const cacheUrl = new URL('/cache/v441' + query.target, url.origin);
  cacheUrl.searchParams.set('sources', origins.join(','));
  const cacheKey = new Request(cacheUrl);
  const hit = await cache?.match(cacheKey).catch(() => null);
  if (hit) return hit;

  const deadline = Date.now() + FEED_TIMEOUT_MS;
  let payload = null;
  let source = 'online';
  const live = query.action === 'search' && url.searchParams.get('features') === 'live';
  for (const [index,origin] of origins.entries()) {
    const key = origin + (live ? 'live' : query.action);
    if ((slowUntil.get(key) || 0) > Date.now()) continue;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const budget = Math.floor(remaining / (origins.length-index));
      payload = await requestSource(origin,query,query.action === 'video' || live ? Math.min(1550,budget) : budget);
      if (live && payload) payload = payload.filter(v=>v.isLive);
      if (payload) { slowUntil.delete(key); break; }
    } catch {}
    if (query.action === 'trending') slowUntil.set(key,Date.now()+30000);
  }
  if (env.CHANNEL_BACKUP === 'latest' && query.action==='trending' && !url.searchParams.has('type') && payload?.length) {
    const pool = await backup(env,url,query).catch(()=>null);
    const seen = new Set(payload.map(v=>v.videoId));
    const recent = pool?.filter(v=>v.published*1000>Date.now()-3*86400000 && !seen.has(v.videoId)).slice(0,5);
    if(recent?.length) payload.splice(2,0,...recent);
  }
  if (indexed) {
    payload = await backup(env,url,query).catch(()=>null);
    if (payload) source = 'catalog';
  }
  if (!payload && query.action === 'video') {
    const alt = await alternateDetails(origins,url.searchParams.get('id'),Math.min(deadline,Date.now()+2150));
    if (alt) { payload = alt.item; source = alt.source; }
  }
  if (live && !payload?.length) {
    // Some providers reject the live filter. Never label ordinary results as live.
    const params = new URLSearchParams(url.searchParams);
    params.delete('features');
    for (const origin of origins) {
      const ms = deadline - Date.now();
      if (ms <= 0) break;
      try {
        const list = await requestSource(origin,buildFeedQuery(params),ms);
        const matches = list?.filter(v=>v.isLive);
        if (matches?.length) { payload=matches; source='live-filtered'; break; }
      } catch {}
    }
  }
  if (!indexed && (!payload || (Array.isArray(payload) && !payload.length) || source === 'oembed')) {
    const saved = await backup(env,url,query).catch(()=>null);
    if (saved && (!payload || saved.length)) {
      payload = saved;
      source = 'catalog';
    }
  }
  if (!payload) {
    return Response.json({ error: 'Video source unavailable' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
  const result = Response.json(payload, {
    headers: {
      'x-thotube-source': source,
      'cache-control': 'public, max-age=' + (source !== 'online' || live ? 30 : query.action === 'video' ? 180 : query.action === 'trending' ? 120 : 60),
      'x-content-type-options': 'nosniff'
    }
  });
  if (cache && ctx) ctx.waitUntil(cache.put(cacheKey, result.clone()).catch(() => {}));
  return result;
}

// Static Assets may return a full 200 response even for Safari's initial bytes=0-1 probe.
async function musicResponse(request, assets) {
  const url = new URL(request.url);
  url.search = '';
  const file = await assets.fetch(new Request(url, {method:request.method}));
  if (file.status !== 200) return file;
  const headers = new Headers(file.headers);
  headers.set('Content-Type','audio/mpeg');
  headers.set('Accept-Ranges','bytes');
  headers.set('Cache-Control','public, max-age=86400');
  // The assets binding can omit Content-Length even for an uncompressed MP3.
  const size = Number(headers.get('Content-Length')) || music.find(item=>url.pathname==='/music/'+item.name)?.bytes;
  if (size) headers.set('Content-Length',String(size));
  const range = request.headers.get('Range');
  if (request.method === 'HEAD' || !range || !size) return new Response(file.body,{headers});
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  const start = !match ? size : match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
  const end = !match || !match[1] || !match[2] ? size-1 : Math.min(size-1,Number(match[2]));
  if (start > end || start >= size) {
    await file.body.cancel();
    return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  }
  const length = end-start+1;
  headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  headers.set('Content-Length',String(length));
  if (length === size) return new Response(file.body,{status:206,headers});
  // Stream only the selected bytes without buffering an entire recording per listener.
  const reader = file.body.getReader();
  let offset = 0;
  const slice = new ReadableStream({
    async pull(controller) {
      while (offset <= end) {
        const {value,done} = await reader.read();
        if (done) throw new Error('Incomplete recording');
        const from = Math.max(0,start-offset);
        const to = Math.min(value.length,end+1-offset);
        offset += value.length;
        if (to > from) {
          controller.enqueue(value.subarray(from,to));
          if (offset > end) { controller.close(); await reader.cancel(); }
          return;
        }
      }
    },
    cancel(reason) { return reader.cancel(reason); }
  });
  // Workers sets Content-Length itself for fixed-length streams.
  if (typeof FixedLengthStream !== 'undefined') {
    const fixed = new FixedLengthStream(length);
    slice.pipeTo(fixed.writable).catch(()=>{});
    return new Response(fixed.readable,{status:206,headers});
  }
  return new Response(slice,{status:206,headers});
}

export default {
  async scheduled(event, env) {
    await checkFeeds(env,event.scheduledTime);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      const open = env.PUBLIC_ACCESS === 'true';
      if (open && url.pathname.startsWith('/updates/')) return await receiveUpdate(request,env,channels.concat(musicChannels),parseFeed);
      if (open && url.pathname === '/activate') return redirect('/');
      if (url.pathname === '/activate' && request.method === 'POST') return await redeem(request, env, url);
      if (!['GET', 'HEAD'].includes(request.method)) return reply('Method not allowed', { status: 405 });
      if (PUBLIC_FILES.has(url.pathname)) return await env.ASSETS.fetch(request);
      if (open && url.pathname === '/api/health') {
        return await healthResponse(env.FEEDS);
      }
      const active = open || await authorized(request, env.DB);
      if (url.pathname === '/session') return reply(null, {
        status: active ? 204 : 401, headers: { 'X-ThoTube-Version': '4.4.1', 'X-ThoTube-Notes': encodeURIComponent('Tìm kiếm song song với kho dự phòng. Cập nhật video từ nhiều nguồn khi RSS gián đoạn. Nhạc của tôi và Nhạc online vẫn được giữ nguyên.') }
      });
      if (url.pathname === '/activate') return active ? redirect('/') : activationPage();
      if (!active) {
        if (url.pathname === '/' || url.pathname === '/index.html' || request.headers.get('Sec-Fetch-Mode') === 'navigate') {
          return redirect('/activate');
        }
        return reply('Activation required', { status: 401 });
      }
      if (open && /^\/music\/track[1-6]\.mp3$/.test(url.pathname)) return await musicResponse(request,env.ASSETS);
      if (url.pathname === '/api/feed') return await handleFeedProxy(url, env, ctx);
      const asset = await env.ASSETS.fetch(request);
      // Only versioned static assets on the public deployment can be reused.
      if (open && asset.status === 200 && url.search === '?v=4.4.1' &&
          ['/app.js','/media-tools.js','/styles.css','/mp3-worker.js'].includes(url.pathname)) {
        const result = new Response(asset.body, asset);
        result.headers.set('Cache-Control', 'private, max-age=86400, immutable');
        result.headers.set('X-Content-Type-Options','nosniff');
        return result;
      }
      return privateAsset(asset);
    } catch (_) {
      return reply('Tạm thời không khả dụng', {status:503});
    }
  }
};
