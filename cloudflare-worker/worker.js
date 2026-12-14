const DEFAULT_ORIGIN = 'https://yt.chocolatemoo53.com';
const DEFAULT_CLIENT = 'https://lenhutho50-cyber.github.io,https://thotube-activation.lenhutho50.workers.dev';
const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 5500;

function configuredOrigins(value) {
  const origins = [];
  for (const candidate of value.split(',')) {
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

function response(payload, status = 200) {
  return Response.json(payload, {
    status,
    headers: {
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

function withCors(result, origin) {
  const headers = new Headers(result.headers);
  headers.set('Vary', 'Origin');
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    headers.set('Access-Control-Max-Age', '600');
  }
  return new Response(result.body, { status: result.status, headers });
}

function buildQuery(params) {
  const action = params.get('action') || '';
  if (!action) return {};
  if (!['search', 'trending', 'video'].includes(action)) return null;
  const region = (params.get('region') || 'VN').toUpperCase();
  if (!/^[A-Z]{2}$/.test(region)) return null;
  const query = new URLSearchParams({ region });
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

async function boundedJson(upstream) {
  if (!upstream.ok || !/^application\/(?:[\w.+-]+\+)?json\b/i.test(upstream.headers.get('content-type') || '')
      || Number(upstream.headers.get('content-length')) > MAX_BYTES || !upstream.body) {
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
      if (size > MAX_BYTES) {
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

function videoMetadata(item) {
  if (!item || typeof item.videoId !== 'string' || !/^[\w-]{11}$/.test(item.videoId)
      || typeof item.title !== 'string') return null;
  const result = {};
  for (const key of ['videoId', 'title', 'author', 'publishedText', 'viewText', 'viewCountText']) {
    if (typeof item[key] === 'string') result[key] = item[key].slice(0, key === 'title' ? 500 : 200);
  }
  for (const key of ['lengthSeconds', 'viewCount']) {
    if (typeof item[key] === 'number' && Number.isFinite(item[key])) result[key] = item[key];
  }
  result.isLive = item.liveNow === true || item.isLive === true;
  return result;
}

async function fetchMetadata(origins, query) {
  const deadline = Date.now() + TIMEOUT_MS;
  for (const origin of origins) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const upstream = await fetch(new URL(query.target, origin), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.min(1900, remaining)),
        redirect: 'error'
      });
      const data = await boundedJson(upstream);
      if (query.action === 'video') {
        const item = videoMetadata(data);
        if (item) return item;
      } else if (Array.isArray(data)) {
        return data.slice(0, 100).map(videoMetadata).filter(Boolean);
      }
    } catch (_) {}
  }
  return null;
}

export default {
  async fetch(request, env = {}, ctx) {
    const origin = request.headers.get('Origin');
    const clients = (env.CLIENT_ORIGINS || DEFAULT_CLIENT).split(',').map((entry) => entry.trim());
    if (origin && !clients.includes(origin)) return withCors(response({ error: 'Origin not allowed' }, 403));
    if (request.method === 'OPTIONS') return withCors(new Response(null, { status: 204 }), origin);
    if (request.method !== 'GET') return withCors(response({ error: 'Method not allowed' }, 405), origin);
    const url = new URL(request.url);
    if (url.pathname !== '/' || url.search.length > 1600 || url.searchParams.has('upstream')) {
      return withCors(response({ error: 'Invalid request' }, 400), origin);
    }
    const query = buildQuery(url.searchParams);
    if (!query) return withCors(response({ error: 'Invalid parameters' }, 400), origin);
    if (!query.action) return withCors(response({ ok: true, service: 'ThoTube PWA Worker' }), origin);

    const cache = globalThis.caches?.default;
    const origins = configuredOrigins(env.INVIDIOUS_ORIGINS || DEFAULT_ORIGIN);
    const cacheUrl = new URL('/cache/v3' + query.target, url.origin);
    cacheUrl.searchParams.set('sources', origins.join(','));
    const key = new Request(cacheUrl);
    const hit = await cache?.match(key).catch(() => null);
    if (hit) return withCors(hit, origin);
    const payload = await fetchMetadata(origins, query);
    if (!payload) return withCors(response({ error: 'Video source unavailable' }, 502), origin);

    const result = Response.json(payload, { headers: {
      'cache-control': 'public, max-age=' + (query.action === 'trending' ? 120 : 60),
      'x-content-type-options': 'nosniff'
    } });
    if (cache && ctx) ctx.waitUntil(cache.put(key, result.clone()).catch(() => {}));
    return withCors(result, origin);
  }
};
