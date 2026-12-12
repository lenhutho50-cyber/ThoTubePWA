import { startupImages, startupLinks } from './startup-images.mjs';
import { normalizeActivationCode } from './code-format.mjs';
import { reply, redirect, hex, hash, readForm, rateLimited, cookieValue, sameOrigin } from './http.mjs';

const COOKIE = '__Host-thotube_session';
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
