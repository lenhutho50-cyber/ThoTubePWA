import { makeActivationCode, normalizeActivationCode } from './code-format.mjs';
import { cookieValue, hash, hex, rateLimited, readForm, redirect, reply, sameOrigin } from './http.mjs';

const COOKIE = '__Host-thotube_admin';
const SESSION_SECONDS = 12 * 60 * 60;
const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh'
});
const denied = 'Phiên quản trị không hợp lệ. Vui lòng đăng nhập lại.';

function buttonStyle(action) {
  return action === 'revoke' ? 'danger' : 'primary';
}

function html(title, content, status = 200) {
  return reply('<!doctype html><html lang="vi"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    '<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#17151b">' +
    '<title>' + title + ' · Tho Tube</title>' +
    '<style>*,*::before,*::after{box-sizing:border-box}html{color-scheme:dark}' +
    'body{margin:0;background:#17151b;color:#f5f2f6;font:16px/1.5 system-ui;' +
    'padding:max(18px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) max(30px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}' +
    'main{max-width:780px;margin:auto}a{color:#ffb0bf}h1{margin:0;font-size:clamp(23px,6vw,33px)}' +
    'p{margin:8px 0 16px;color:#d6ccd9}ul{list-style:none;margin:0;padding:0;display:grid;gap:10px;' +
    'grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr))}' +
    'header,.heading,.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}' +
    'header,.heading{justify-content:space-between}' +
    '.card{padding:14px;border:1px solid #493e4c;border-radius:12px;background:#221e26}' +
    '.slot{font-weight:700}.badge{font-size:13px;padding:3px 9px;background:#393440;border-radius:18px}' +
    '.active{color:#c6ffdb}.revoked{color:#ffbdc8}.date{display:block;font-size:13px;color:#d6ccd9;margin:5px 0 10px}' +
    'button,.button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;' +
    'color:#fff;border:1px solid #65566a;border-radius:8px;background:#352e3a;font:inherit;text-decoration:none;cursor:pointer}' +
    '.primary{background:#a71b44;border-color:#ba2850}.danger{color:#ffd1da;border-color:#986971}' +
    'label{display:block;margin:16px 0 6px}input{width:100%;min-height:46px;border:1px solid #7b6a80;border-radius:8px;' +
    'background:#18151b;padding:9px 10px;font:inherit;color:#fff;margin-bottom:12px}input[readonly]{font-family:ui-monospace,monospace}' +
    '.panel{max-width:520px}.summary{margin:12px 0 18px}.notice{color:#ffbdc8}:focus-visible{outline:2px solid #ffd3de;outline-offset:3px}' +
    '</style></head><body><main>' + content + '</main></body></html>', {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
}

function loginPage(message = '', status = 200) {
  return html('Quản lý mã', '<section class="card panel"><h1>Quản lý mã Tho Tube</h1>' +
    '<p>Nhập khóa quản trị để xem trạng thái và cấp lại mã.</p>' +
    (message ? '<p class="notice" role="alert">' + message + '</p>' : '') +
    '<form method="post" action="/admin/login"><label for="key">Khóa quản trị</label>' +
    '<input id="key" type="password" name="key" maxlength="80" autocomplete="current-password" required>' +
    '<button class="primary" type="submit">Đăng nhập</button></form></section>', status);
}

function notice(title, text, status = 200) {
  return html(title, '<section class="card panel"><h1>' + title + '</h1><p>' + text +
    '</p><a class="button" href="/admin">Về danh sách</a></section>', status);
}

function equalHash(actual, expected) {
  if (!/^[a-f0-9]{64}$/.test(expected || '') || actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

async function digestSession(value, env) {
  return hash(value + ':' + env.ADMIN_KEY_HASH);
}

async function sessionId(request, env, now) {
  const raw = cookieValue(request, COOKIE);
  if (!/^[a-f0-9]{64}$/.test(raw || '')) return null;
  const digest = await digestSession(raw, env);
  const row = await env.DB.prepare('SELECT session_hash FROM admin_sessions WHERE session_hash = ? AND expires_at > ?')
    .bind(digest, now).first();
  return row ? digest : null;
}

function adminCookie(value, age) {
  return COOKIE + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + age;
}

async function login(request, env, url, now) {
  if (!sameOrigin(request, url)) return reply('Forbidden', { status: 403 });
  const body = await readForm(request);
  if (!body) return loginPage('Vui lòng nhập khóa quản trị.', 400);
  if (await rateLimited(request, env.DB, now, 'admin')) return loginPage('Bạn đã thử quá nhiều lần. Hãy chờ một phút.', 429);
  const candidate = String(body.get('key') || '').trim();
  if (!equalHash(await hash(candidate), env.ADMIN_KEY_HASH)) return loginPage('Khóa quản trị không đúng.', 401);

  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const current = await sessionId(request, env, now);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_sessions WHERE expires_at <= ? OR session_hash = ?').bind(now, current),
    env.DB.prepare('INSERT INTO admin_sessions (session_hash, expires_at) VALUES (?, ?)').bind(await digestSession(token, env), now + SESSION_SECONDS)
  ]);
  return redirect('/admin', adminCookie(token, SESSION_SECONDS));
}

function statusOf(row) {
  if (row.revoked) return ['revoked', 'Đã thu hồi'];
  if (row.active) return ['active', 'Đã dùng'];
  return ['unused', 'Chưa dùng'];
}

function slotText(slot) {
  return String(slot).padStart(2, '0');
}

async function dashboard(env) {
  const { results: rows } = await env.DB.prepare(
    'SELECT slot, revoked, session_hash IS NOT NULL AS active, activated_at FROM activation_codes ORDER BY slot'
  ).all();
  const counts = { active: 0, unused: 0, revoked: 0 };
  const cards = rows.map((row) => {
    const [kind, label] = statusOf(row);
    counts[kind]++;
    const slot = slotText(row.slot);
    const date = row.activated_at ? dateFormat.format(new Date(row.activated_at * 1000)) : 'Chưa có phiên hiện tại';
    const revoke = row.revoked ? '' : '<a class="button danger" href="/admin/change?slot=' + row.slot + '&amp;action=revoke" aria-label="Thu hồi mã ô ' + slot + '">Thu hồi</a>';
    return '<li class="card"><div class="heading"><span class="slot">Ô ' + slot + '</span>' +
      '<span class="badge ' + kind + '">' + label + '</span></div><span class="date">' + date + '</span>' +
      '<div class="actions">' + revoke + '<a class="button" href="/admin/change?slot=' + row.slot + '&amp;action=reset" aria-label="Đặt lại mã ô ' + slot + '">Đặt lại</a></div></li>';
  }).join('');
  return html('Quản lý mã', '<header><h1>Quản lý mã Tho Tube</h1><form method="post" action="/admin/logout">' +
    '<button type="submit">Đăng xuất</button></form></header><p class="summary">' + counts.unused + ' chưa dùng · ' +
    counts.active + ' đã dùng · ' + counts.revoked + ' đã thu hồi</p><ul aria-label="Danh sách mã">' + cards + '</ul>');
}

function parseAction(values) {
  const slot = values.get('slot') || '';
  const action = values.get('action') || '';
  if (!/^(?:[1-9]|1\d|20)$/.test(slot) || !['reset', 'revoke'].includes(action)) return null;
  return { slot: Number(slot), action };
}

async function fetchRecord(env, slot) {
  return env.DB.prepare('SELECT slot, code_hash, session_hash, revoked FROM activation_codes WHERE slot = ?').bind(slot).first();
}

async function snapshot(record, action, session) {
  return hash([session, action, record.slot, record.code_hash, record.session_hash ?? '', record.revoked].join(':'));
}

async function confirmation(env, selection, session) {
  const { slot, action } = selection;
  const record = await fetchRecord(env, slot);
  if (!record) return notice('Không tìm thấy mã', 'Ô này không còn trong danh sách.', 404);
  const title = action === 'reset' ? 'Đặt lại ô ' : 'Thu hồi ô ';
  const message = action === 'reset'
    ? 'Phiên và mã cũ sẽ mất hiệu lực. Mã mới chỉ hiện ngay sau khi xác nhận.'
    : 'Mã và phiên của ô này sẽ mất hiệu lực. Bạn có thể đặt lại sau để cấp mã mới.';
  return html(title + slotText(slot), '<section class="card panel"><h1>' + title + slotText(slot) +
    '</h1><p>' + message + '</p><form class="actions" method="post" action="/admin/change">' +
    '<input type="hidden" name="slot" value="' + slot + '"><input type="hidden" name="action" value="' + action +
    '"><input type="hidden" name="snapshot" value="' + await snapshot(record, action, session) + '">' +
    '<button class="' + buttonStyle(action) + '" type="submit">Xác nhận ' + (action === 'reset' ? 'đặt lại' : 'thu hồi') +
    '</button><a class="button" href="/admin">Hủy</a></form></section>');
}

async function change(env, form, session) {
  const selection = parseAction(form);
  if (!selection) return notice('Yêu cầu không hợp lệ', 'Vui lòng chọn một ô trong danh sách.', 400);
  const { slot, action } = selection;
  const record = await fetchRecord(env, slot);
  const conflict = () => notice('Trạng thái đã thay đổi', 'Vui lòng mở lại ô này từ danh sách rồi thử lại.', 409);
  if (!record || !equalHash(await snapshot(record, action, session), form.get('snapshot'))) return conflict();

  const replacement = action === 'reset' ? makeActivationCode() : null;
  const nextHash = replacement ? await hash(normalizeActivationCode(replacement)) : record.code_hash;
  const result = await env.DB.prepare('UPDATE activation_codes SET code_hash = ?, revoked = ?, session_hash = NULL, activated_at = NULL ' +
    "WHERE slot = ? AND code_hash = ? AND coalesce(session_hash, '') = ? AND revoked = ?")
    .bind(nextHash, replacement ? 0 : 1, slot, record.code_hash, record.session_hash ?? '', record.revoked).run();
  if (result.meta.changes !== 1) return conflict();
  if (!replacement) return notice('Đã thu hồi ô ' + slotText(slot), 'Mã và phiên cũ đã mất hiệu lực.');

  return html('Mã thay thế', '<section class="card panel"><h1>Mã mới cho ô ' + slotText(slot) +
    '</h1><p>Chép mã này và gửi riêng cho người dùng. Mã và phiên cũ đã mất hiệu lực.</p>' +
    '<label for="replacement">Mã kích hoạt mới</label><input id="replacement" readonly value="' + replacement +
    '"><div class="actions"><button class="primary" id="copy" type="button">Sao chép mã</button>' +
    '<a class="button" href="/admin">Về danh sách</a></div><p id="copy-status" role="status"></p>' +
    '<script src="/admin/copy.js" defer></script></section>');
}

export async function serveAdmin(request, env, url) {
  if (!/^[a-f0-9]{64}$/.test(env.ADMIN_KEY_HASH || '')) {
    return notice('Trang quản trị chưa sẵn sàng', 'Khóa quản trị chưa được cấu hình.', 503);
  }
  const now = Math.floor(Date.now() / 1000);
  const post = request.method === 'POST';
  const get = request.method === 'GET';
  if (!get && !post) return reply('Method not allowed', { status: 405 });
  if (post && !sameOrigin(request, url)) return reply('Forbidden', { status: 403 });
  if (post && url.pathname === '/admin/login') return login(request, env, url, now);
  const session = await sessionId(request, env, now);
  if (!session) return get && url.pathname === '/admin' ? loginPage() : loginPage(denied, 401);

  if (get && url.pathname === '/admin') return dashboard(env);
  if (get && url.pathname === '/admin/copy.js') {
    return reply("const code=document.getElementById('replacement');document.getElementById('copy').onclick=async()=>{try{await navigator.clipboard.writeText(code.value);document.getElementById('copy-status').textContent='Đã sao chép mã.'}catch{code.focus();code.select();document.getElementById('copy-status').textContent='Đã chọn mã để bạn sao chép.'}}", {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
    });
  }
  if (post && url.pathname === '/admin/logout') {
    await env.DB.prepare('DELETE FROM admin_sessions WHERE session_hash = ?').bind(session).run();
    return redirect('/admin', adminCookie('', 0));
  }
  if (url.pathname === '/admin/change') {
    if (post) {
      const form = await readForm(request);
      return form ? change(env, form, session) : reply('Bad request', { status: 400 });
    }
    const selection = parseAction(url.searchParams);
    return selection ? confirmation(env, selection, session) : reply('Bad request', { status: 400 });
  }
  return reply('Not found', { status: 404 });
}
