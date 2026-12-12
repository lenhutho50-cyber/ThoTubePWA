const COOKIE = '__Host-thotube_session';
const PUBLIC_FILES = new Set([
  '/manifest.webmanifest', '/sw.js', '/icons/apple-touch-icon.png',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/thotube-logo.png'
]);

const messages = {
  invalid: 'Mã không hợp lệ, đã dùng hoặc đã bị thu hồi. Liên hệ người cấp mã nếu bạn vừa đổi máy.',
  rate: 'Bạn đã thử quá nhiều lần. Vui lòng đợi một phút rồi thử lại.',
  unavailable: 'Máy chủ đang bận. Vui lòng thử lại sau.'
};

function reply(body, { status = 200, headers = {} } = {}) {
  return new Response(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...headers
    }
  });
}

function redirect(location, cookie) {
  return reply(null, {
    status: 303,
    headers: cookie ? { Location: location, 'Set-Cookie': cookie } : { Location: location }
  });
}

function activationPage(message, status = 200) {
  const notice = message ? '<p role="alert" class="message">' + message + '</p>' : '';
  return reply('<!doctype html><html lang="vi"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<meta name="theme-color" content="#151419"><meta name="apple-mobile-web-app-capable" content="yes">' +
    '<title>Kích hoạt Tho Tube</title><link rel="manifest" href="/manifest.webmanifest">' +
    '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">' +
    '<style>*,*::before,*::after{box-sizing:border-box}html{color-scheme:dark}' +
    'body{margin:0;min-height:100svh;display:grid;place-items:center;background:#151419;color:#fff;font:16px system-ui;' +
    'padding:max(24px,env(safe-area-inset-top)) max(20px,env(safe-area-inset-right)) max(24px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))}' +
    'main{width:min(100%,420px);padding:24px;border:1px solid #433d46;border-radius:18px;background:#201e24}' +
    'img{display:block;max-width:136px;height:38px;object-fit:contain;margin-bottom:18px}' +
    'h1{font-size:25px;margin:0 0 8px}p{color:#d7cfd9;line-height:1.5}label{display:block;margin-top:22px}' +
    'input,button{width:100%;min-height:48px;margin-top:9px;border-radius:8px;font:inherit}' +
    'input{border:1px solid #7d7384;padding:10px 12px;background:#151419;color:#fff}' +
    'button{border:0;padding:10px 14px;background:#b71b3b;color:#fff;font-weight:700;cursor:pointer}' +
    '.message{color:#ffb2c0}details{margin-top:20px;color:#dfd6e1;font-size:14px}</style></head><body>' +
    '<main><img src="/icons/thotube-logo.png" alt="Tho Tube"><h1>Kích hoạt Tho Tube</h1>' +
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

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hash(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

async function authorized(request, db) {
  const raw = request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!/^[a-f0-9]{64}$/.test(raw || '')) return false;
  const active = await db.prepare('SELECT slot FROM activation_codes WHERE session_hash = ? AND revoked = 0')
    .bind(await hash(raw)).first();
  return Boolean(active);
}

async function readForm(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded') || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return new URLSearchParams(text + decoder.decode());
      total += value.length;
      if (total > 512) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

async function rateLimited(request, db, now) {
  const visitor = await hash((request.headers.get('CF-Connecting-IP') || 'local') + ':activation');
  const bucket = Math.floor(now / 60);
  const [counter] = await db.batch([
    db.prepare('INSERT INTO activation_attempts (visitor, bucket, attempts) VALUES (?, ?, 1) ' +
      'ON CONFLICT (visitor, bucket) DO UPDATE SET attempts = min(attempts + 1, 13) RETURNING attempts')
      .bind(visitor, bucket),
    db.prepare('DELETE FROM activation_attempts WHERE bucket < ?').bind(bucket - 1)
  ]);
  return !counter.results?.[0] || counter.results[0].attempts > 12;
}

async function redeem(request, env, url) {
  if (request.headers.get('Origin') !== url.origin) return reply('Forbidden', { status: 403 });
  if (await authorized(request, env.DB)) return redirect('/');
  const form = await readForm(request);
  if (!form) return activationPage(messages.invalid, 400);
  const now = Math.floor(Date.now() / 1000);
  if (await rateLimited(request, env.DB, now)) return activationPage(messages.rate, 429);

  const code = String(form.get('code') || '').toUpperCase().replace(/[\s-]/g, '');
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

export default {
  async fetch(request, env) {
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
      return privateAsset(await env.ASSETS.fetch(request));
    } catch (_) {
      return activationPage(messages.unavailable, 503);
    }
  }
};
