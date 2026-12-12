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

function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hash(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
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

async function rateLimited(request, db, now, namespace) {
  const visitor = await hash((request.headers.get('CF-Connecting-IP') || 'local') + ':' + namespace);
  const bucket = Math.floor(now / 60);
  const [counter] = await db.batch([
    db.prepare('INSERT INTO activation_attempts (visitor, bucket, attempts) VALUES (?, ?, 1) ' +
      'ON CONFLICT (visitor, bucket) DO UPDATE SET attempts = min(attempts + 1, 13) RETURNING attempts')
      .bind(visitor, bucket),
    db.prepare('DELETE FROM activation_attempts WHERE bucket < ?').bind(bucket - 1)
  ]);
  return !counter.results?.[0] || counter.results[0].attempts > 12;
}

function cookieValue(request, name) {
  return request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))?.slice(name.length + 1);
}

function sameOrigin(request, url) {
  return request.headers.get('Origin') === url.origin;
}

export { reply, redirect, hex, hash, readForm, rateLimited, cookieValue, sameOrigin };
