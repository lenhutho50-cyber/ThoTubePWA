import { startupImages, startupLinks } from './startup-images.mjs';
import { normalizeActivationCode } from './code-format.mjs';
import { reply, redirect, hex, hash, readForm, rateLimited, cookieValue, sameOrigin } from './http.mjs';

const COOKIE = '__Host-thotube_session';
const DEFAULT_FEED_ORIGIN = 'https://yt.chocolatemoo53.com';
const FEED_MAX_BYTES = 1_500_000;
const FEED_TIMEOUT_MS = 5500;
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
    'img{display:block;width:104px;height:auto;margin:0 auto 18px}' +
    'h1{font-size:25px;margin:0 0 8px}p{color:#d7cfd9;line-height:1.5}label{display:block;margin-top:22px}' +
    'input,button{width:100%;min-height:48px;margin-top:9px;border-radius:8px;font:inherit}' +
    'input{border:1px solid #7d7384;padding:10px 12px;background:#151419;color:#fff}' +
    'button{border:0;padding:10px 14px;background:#b71b3b;color:#fff;font-weight:700;cursor:pointer}' +
    '.message{color:#ffb2c0}details{margin-top:20px;color:#dfd6e1;font-size:14px}</style></head><body>' +
    '<main><img src="/icons/thotube-logo.webp?v=2" alt="Tho Tube"><h1>Kích hoạt Tho Tube</h1>' +
    '<p>Nhập mã bạn được cấp để mở ứng dụng.</p>' + notice +
    '<form method="post" action="/activate"><label for="code">Mã kích hoạt</label>' +
    '<input id="code" name="code" type="text" maxlength="48" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="off" required>' +
    '<button type="submit">Kích hoạt</button></form>' +
    '<details><summary>Cài trên iPhone</summary><p>Mở link trong Safari, chọn Chia sẻ, rồi Thêm vào Màn hình chính. Mở từ biểu tượng vừa thêm trước khi nhập mã.</p></details>' +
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

async function boundedFeedJson(upstream) {
  if (!upstream.ok || !/^application\/(?:[\w.+-]+\+)?json\b/i.test(upstream.headers.get('content-type') || '')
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
    return JSON.parse(pieces.join(''));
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
      || typeof item.title !== 'string') return null;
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
  result.isLive = item.liveNow === true || item.isLive === true;
  return result;
}

async function enrichMissingItems(origin, items, maxMs = 2000, cache, ctx, cacheOrigin) {
  const candidates = items.filter((it) => (!it.viewCount || !it.published || !it.authorAvatar)).slice(0, 12);
  if (!candidates.length) return items;
  const deadline = Date.now() + maxMs;
  const enriched = new Map();
  let cursor = 0;
  const workerCount = Math.min(3, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (cursor < candidates.length) {
      const it = candidates[cursor++];
      const rem = deadline - Date.now();
      if (rem <= 150) break;
      const vidCacheKey = cache ? new Request(new URL('/cache/v4/video/' + it.videoId, cacheOrigin)) : null;
      if (vidCacheKey) {
        const hit = await cache.match(vidCacheKey).catch(() => null);
        if (hit) {
          try {
            const cachedDetail = await hit.json();
            if (cachedDetail) { enriched.set(it.videoId, cachedDetail); continue; }
          } catch (_) {}
        }
      }
      try {
        const res = await fetch(new URL('/api/v1/videos/' + it.videoId + '?hl=vi', origin), {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(Math.min(1400, rem)),
          redirect: 'error'
        });
        const detail = feedVideoMetadata(await boundedFeedJson(res));
        if (detail) {
          enriched.set(it.videoId, detail);
          if (vidCacheKey && ctx) {
            ctx.waitUntil(cache.put(vidCacheKey, Response.json(detail, { headers: { 'cache-control': 'public, max-age=180' } })).catch(() => {}));
          }
        }
      } catch (_) {}
    }
  }));
  return items.map((it) => {
    const d = enriched.get(it.videoId);
    if (!d) return it;
    return {
      ...it,
      viewCount: d.viewCount ?? it.viewCount,
      published: d.published ?? it.published,
      authorId: d.authorId ?? it.authorId,
      channelHandle: d.channelHandle ?? it.channelHandle,
      authorAvatar: d.authorAvatar ?? it.authorAvatar,
      isLive: d.isLive || it.isLive,
      lengthSeconds: d.lengthSeconds ?? it.lengthSeconds
    };
  });
}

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
  const cacheUrl = new URL('/cache/v4' + query.target, url.origin);
  cacheUrl.searchParams.set('sources', origins.join(','));
  const cacheKey = new Request(cacheUrl);
  const hit = await cache?.match(cacheKey).catch(() => null);
  if (hit) return hit;

  const deadline = Date.now() + FEED_TIMEOUT_MS;
  let payload = null;
  for (const origin of origins) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const upstream = await fetch(new URL(query.target, origin), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.min(3500, remaining)),
        redirect: 'error'
      });
      const data = await boundedFeedJson(upstream);
      if (query.action === 'video') {
        const item = feedVideoMetadata(data);
        if (item) { payload = item; break; }
      } else if (Array.isArray(data)) {
        const base = data.slice(0, 100).map(feedVideoMetadata).filter(Boolean);
        const needsEnrich = query.action === 'trending' || query.target.includes('features=live');
        payload = needsEnrich
          ? await enrichMissingItems(origin, base, Math.min(2000, Math.max(0, deadline - Date.now())), cache, ctx, url.origin)
          : base;
        break;
      }
    } catch (_) {}
  }
  if (!payload) {
    return Response.json({ error: 'Video source unavailable' }, { status: 502, headers: { 'cache-control': 'no-store' } });
  }
  const result = Response.json(payload, {
    headers: {
      'cache-control': 'public, max-age=' + (query.action === 'trending' ? 120 : 60),
      'x-content-type-options': 'nosniff'
    }
  });
  if (cache && ctx) ctx.waitUntil(cache.put(cacheKey, result.clone()).catch(() => {}));
  return result;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/activate' && request.method === 'POST') return await redeem(request, env, url);
      if (!['GET', 'HEAD'].includes(request.method)) return reply('Method not allowed', { status: 405 });
      if (PUBLIC_FILES.has(url.pathname)) return await env.ASSETS.fetch(request);
      const active = await authorized(request, env.DB);
      if (url.pathname === '/session') return reply(null, { status: active ? 204 : 401 });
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
      return activationPage(messages.unavailable, 503);
    }
  }
};
