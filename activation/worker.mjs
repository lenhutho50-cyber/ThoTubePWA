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
    query.set('q', q);
    query.set('type', 'video');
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
    throw new Error('Invalid upstream response');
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
  if (!item || typeof item.videoId !== 'string' || !/^[\w-]{11}$/.test(item.videoId)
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
function normalizeText(text) {
  return text.normalize('NFD').toLowerCase().replace(/đ/g,'d').replace(/\p{M}/gu,'')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
async function requestSource(origin, query, ms) {
  const data = await boundedFeedJson(await fetch(new URL(query.target, origin), {
    headers: {Accept:'application/json'}, signal:AbortSignal.timeout(ms), redirect:'error'
  }));
  if (query.action === 'video') {
    const item = feedVideoMetadata(data);
    return item && query.target.startsWith('/api/v1/videos/' + item.videoId + '?') ? item : null;
  }
  if (!Array.isArray(data)) return null;
  const items = data.slice(0,100).map(feedVideoMetadata).filter(Boolean);
  return items.length || (!data.length && query.action === 'search') ? items : null;
}

async function channelItems(channel) {
  const response = await fetch('https://www.youtube.com/feeds/videos.xml?channel_id=' + channel,
    {redirect:'error',signal:AbortSignal.timeout(4500)});
  const xml = await boundedFeedJson(response, true);
  const read = (src, tag) => (src.split('<'+tag+'>')[1]?.split('</'+tag+'>')[0] || '')
    .replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  return xml.split('<entry>').slice(1,16).map(entry => feedVideoMetadata({
    videoId: read(entry,'yt:videoId'),title:read(entry,'title'),author:read(entry,'name'),
    authorId:channel,published:Date.parse(read(entry,'published'))
  })).filter(Boolean);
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

export async function checkFeeds(env) {
  const db = env.FEEDS;
  const origins = feedOrigins(env.INVIDIOUS_ORIGINS || DEFAULT_FEED_ORIGIN);
  const checks = {};
  const probes = ['action=trending',...topics.map(q=>'action=search&q='+encodeURIComponent(q))];
  const batches = await Promise.all(probes.map(async (params, i) => {
    const query = buildFeedQuery(new URLSearchParams(params));
    for (const origin of origins) {
      try {
        const list = await requestSource(origin,query,4500);
        if (!list?.length) continue;
        checks[i] = origin;
        return list.slice(0,30);
      } catch {}
    }
    return [];
  }));
  const feeds = await Promise.all(channels.map(id=>channelItems(id).catch(()=>[])));
  const id = batches.flat()[0]?.videoId;
  let video = false;
  if (id) {
    const query = buildFeedQuery(new URLSearchParams({action:'video',id}));
    for (const origin of origins) {
      try { if (await requestSource(origin,query,4000)) { video = true; break; } } catch {}
    }
  }
  const status = {home:!!checks[0], search:!!checks[1], video, channels:feeds.filter(x=>x.length).length};
  // Preserve each last good dataset independently when a provider is down.
  for (const [name,list] of [['api',batches.flat()],['rss',feeds.flat()]]) {
    const clean = list.filter(v=>!v.isLive).map(({videoId,title,author,published,lengthSeconds,isShort}) =>
      ({videoId,title,author,published,lengthSeconds,isShort}));
    if (clean.length) await saveState(db,name,clean);
  }
  await saveState(db,'health',status);
  return status;
}

async function backup(env, url, query) {
  if (!env.FEEDS || url.searchParams.get('features') === 'live') return null;
  const lists = await Promise.all(['api','rss'].map(key => readState(env.FEEDS,key)));
  const pool = new Map();
  for (const row of lists) {
    if (!row || Date.now()-row.updated > 7*86400000) continue;
    for (const v of row.data) if (!pool.has(v.videoId)) pool.set(v.videoId,v);
  }
  const all = [...pool.values()];
  if (!all.length) return null;
  if (query.action === 'video') return pool.get(url.searchParams.get('id')) || null;
  if (query.action === 'trending') return all.slice(0,70);
  const words = normalizeText(url.searchParams.get('q')).split(' ').filter(Boolean);
  if (!words.length) return [];
  return all.filter(v => {
    const text = normalizeText(v.title+' '+v.author);
    return words.every(word=>text.includes(word));
  }).slice(0,60);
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
  const origins = feedOrigins(env.INVIDIOUS_ORIGINS || DEFAULT_FEED_ORIGIN);
  const cacheUrl = new URL('/cache/v41' + query.target, url.origin);
  cacheUrl.searchParams.set('sources', origins.join(','));
  const cacheKey = new Request(cacheUrl);
  const hit = await cache?.match(cacheKey).catch(() => null);
  if (hit) return hit;

  const deadline = Date.now() + FEED_TIMEOUT_MS;
  let payload = null;
  let fallback = false;
  for (const [index,origin] of origins.entries()) {
    const key = origin + query.action;
    if ((slowUntil.get(key) || 0) > Date.now()) continue;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      payload = await requestSource(origin,query,Math.floor(remaining / (origins.length-index)));
      if (payload) { slowUntil.delete(key); break; }
    } catch {}
    if (query.action !== 'video') slowUntil.set(key,Date.now()+30000);
  }
  if (!payload || (Array.isArray(payload) && !payload.length)) {
    const saved = await backup(env,url,query).catch(()=>null);
    if (saved && (!payload || saved.length)) {
      payload = saved;
      fallback = true;
    }
  }
  if (!payload) {
    return Response.json({ error: 'Video source unavailable' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
  const result = Response.json(payload, {
    headers: {
      'x-thotube-source': fallback ? 'catalog' : 'online',
      'cache-control': 'public, max-age=' + (fallback ? 30 : query.action === 'video' ? 180 : query.action === 'trending' ? 120 : 60),
      'x-content-type-options': 'nosniff'
    }
  });
  if (cache && ctx) ctx.waitUntil(cache.put(cacheKey, result.clone()).catch(() => {}));
  return result;
}

export default {
  async scheduled(event, env) {
    await checkFeeds(env);
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      const open = env.PUBLIC_ACCESS === 'true';
      if (open && url.pathname === '/activate') return redirect('/');
      if (url.pathname === '/activate' && request.method === 'POST') return await redeem(request, env, url);
      if (!['GET', 'HEAD'].includes(request.method)) return reply('Method not allowed', { status: 405 });
      if (PUBLIC_FILES.has(url.pathname)) return await env.ASSETS.fetch(request);
      if (open && url.pathname === '/api/health') {
        const row = await readState(env.FEEDS,'health');
        return Response.json({version:'4.1.0',checkedAt:row?.updated ?? null,...row?.data},
          {headers:{'Cache-Control':'public, max-age=60'}});
      }
      const active = open || await authorized(request, env.DB);
      if (url.pathname === '/session') return reply(null, {
        status: active ? 204 : 401, headers: { 'X-ThoTube-Version': '4.1.0' }
      });
      if (url.pathname === '/activate') return active ? redirect('/') : activationPage();
      if (!active) {
        if (url.pathname === '/' || url.pathname === '/index.html' || request.headers.get('Sec-Fetch-Mode') === 'navigate') {
          return redirect('/activate');
        }
        return reply('Activation required', { status: 401 });
      }
      if (url.pathname === '/api/feed') return await handleFeedProxy(url, env, ctx);
      return privateAsset(await env.ASSETS.fetch(request));
    } catch (_) {
      return reply('Tạm thời không khả dụng', {status:503});
    }
  }
};
