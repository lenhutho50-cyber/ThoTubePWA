/**
 * Optional Free Cloudflare Worker backend for ThoTube PWA (100,000 requests/day free).
 * Deploy on https://workers.cloudflare.com and paste the Worker URL into ThoTube PWA Settings.
 * Enables CORS proxy for Invidious search/trending and direct stream lookup.
 */
const DEFAULT_INVIDIOUS_ORIGIN = 'https://yt.chocolatemoo53.com';

function corsHeaders(extra = {}) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...extra,
  };
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const action = url.searchParams.get('action') || '';
    const origin = url.searchParams.get('upstream') || DEFAULT_INVIDIOUS_ORIGIN;

    try {
      let target = '';
      if (action === 'trending') {
        const region = url.searchParams.get('region') || 'VN';
        target = `${origin}/api/v1/trending?region=${encodeURIComponent(region)}`;
      } else if (action === 'search') {
        const q = url.searchParams.get('q') || '';
        const type = url.searchParams.get('type') || 'video';
        target = `${origin}/api/v1/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}&region=VN`;
      } else if (action === 'video') {
        const id = url.searchParams.get('id') || '';
        if (!/^[A-Za-z0-9_-]{11}$/.test(id)) {
          return new Response(JSON.stringify({ error: 'Invalid video ID' }), {
            status: 400,
            headers: corsHeaders({ 'Content-Type': 'application/json' }),
          });
        }
        target = `${origin}/api/v1/videos/${id}`;
      } else {
        return new Response(JSON.stringify({ ok: true, service: 'ThoTube PWA Worker' }), {
          headers: corsHeaders({ 'Content-Type': 'application/json' }),
        });
      }

      const upstreamRes = await fetch(target, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      const body = await upstreamRes.text();
      return new Response(body, {
        status: upstreamRes.status,
        headers: corsHeaders({
          'Content-Type': upstreamRes.headers.get('Content-Type') || 'application/json; charset=utf-8',
        }),
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err) }), {
        status: 502,
        headers: corsHeaders({ 'Content-Type': 'application/json' }),
      });
    }
  },
};
