import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker from '../activation/worker.mjs';
import adminWorker from '../activation/admin-worker.mjs';
import { makeActivationCode, normalizeActivationCode } from '../activation/code-format.mjs';
import { hash } from '../activation/http.mjs';

function d1() {
  const database = new DatabaseSync(':memory:');
  for (const file of ['schema.sql', 'admin-schema.sql']) {
    database.exec(readFileSync(new URL('../activation/' + file, import.meta.url), 'utf8'));
  }
  return {
    prepare(sql) {
      const statement = database.prepare(sql);
      const prepare = (...params) => ({
        bind: prepare,
        first: async () => statement.get(...params) ?? null,
        all: async () => ({ results: statement.all(...params) }),
        run: async () => ({ meta: { changes: Number(statement.run(...params).changes) } }),
        execute: () => sql.includes('RETURNING')
          ? { results: statement.all(...params) }
          : { meta: { changes: Number(statement.run(...params).changes) } }
      });
      return prepare();
    },
    async batch(entries) {
      database.exec('BEGIN');
      try {
        const result = entries.map((entry) => entry.execute());
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => database.close()
  };
}

test('admin authentication, one-time replacement, revocation and logout', async () => {
  const DB = d1();
  try {
    const origin = 'https://thotube.example';
    const password = crypto.randomUUID();
    const code = makeActivationCode();
    const codeHash = await hash(normalizeActivationCode(code));
    await DB.prepare('INSERT INTO activation_codes (slot,code_hash) VALUES (?,?)').bind(1, codeHash).run();
    const env = { DB, ADMIN_KEY_HASH: await hash(password), ASSETS: { fetch: async () => new Response('App content') } };

    function route(path, { cookie, form, from } = {}) {
      const admin = path.startsWith('/admin');
      const host = admin ? 'https://admin.thotube.example' : origin;
      const headers = new Headers(cookie ? { Cookie: cookie } : {});
      if (form) headers.set('Origin', from || host);
      return (admin ? adminWorker : worker).fetch(new Request(host + path, {
        headers,
        ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {})
      }), env);
    }

    const cookie = (response) => response.headers.get('set-cookie').split(';')[0];
    let response = await route('/admin');
    assert.match(await response.text(), /Khóa quản trị/);
    assert.equal((await route('/admin/change?slot=1&action=reset')).status, 401);
    assert.equal((await route('/admin/login', { form: {key: 'wrong'} })).status, 401);
    assert.equal((await route('/admin/login', { form: {key: password}, from: 'https://unrelated.example' })).status, 403);

    response = await route('/admin/login', { form: {key: password} });
    assert.equal(response.status, 303);
    assert.match(response.headers.get('set-cookie'), /HttpOnly; Secure/);
    const admin = cookie(response);
    assert.equal((await route('/session', {cookie: admin})).status, 401);

    const activated = await route('/activate', {form: {code}});
    assert.equal(activated.status, 303);
    const device = cookie(activated);
    assert.equal((await route('/session', {cookie: device})).status, 204);
    assert.equal((await route('/admin/change?slot=1&action=reset', {cookie: device})).status, 401);

    response = await route('/admin', {cookie: admin});
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const listing = await response.text();
    assert.match(listing, /1 đã dùng/);
    assert.ok(!listing.includes(codeHash));
    assert.ok(!listing.includes(code));

    const formFor = async (action) => {
      const confirm = await route('/admin/change?slot=1&action=' + action, {cookie: admin});
      assert.equal(confirm.status, 200);
      return {slot: '1', action, snapshot: (await confirm.text()).match(/name="snapshot" value="([a-f0-9]{64})"/)[1]};
    };
    const reset = await formFor('reset');
    assert.equal((await route('/admin/change', {cookie: admin, form: reset, from: 'https://unrelated.example'})).status, 403);
    const resetResponses = await Promise.all([route('/admin/change', {cookie: admin, form: reset}),
      route('/admin/change', {cookie: admin, form: reset})]);
    assert.deepEqual(resetResponses.map((item) => item.status).sort(), [200, 409]);
    const newCode = (await resetResponses.find((item) => item.status === 200).text()).match(/id="replacement" readonly value="([^"]+)"/)[1];
    assert.notEqual(newCode, code);
    assert.equal((await route('/session', {cookie: device})).status, 401);
    assert.equal((await route('/activate', {form: {code}})).status, 400);
    const nextDevice = cookie(await route('/activate', {form: {code: newCode}}));
    assert.equal((await route('/session', {cookie: nextDevice})).status, 204);

    response = await route('/admin/change', {cookie: admin, form: await formFor('revoke')});
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Đã thu hồi ô 01/);
    assert.equal((await route('/session', {cookie: nextDevice})).status, 401);
    assert.equal((await route('/activate', {form: {code: newCode}})).status, 400);
    assert.equal((await route('/admin/logout', {cookie: admin, form: {}})).status, 303);
    assert.equal((await route('/admin/change?slot=1&action=reset', {cookie: admin})).status, 401);
  } finally {
    DB.close();
  }
});

test('activation worker proxies /api/feed only for active sessions', async () => {
  const DB = d1();
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const cache = new Map();
  const calls = [];
  const tasks = [];
  try {
    const origin = 'https://thotube.example';
    const code = makeActivationCode();
    const codeHash = await hash(normalizeActivationCode(code));
    await DB.prepare('INSERT INTO activation_codes (slot,code_hash) VALUES (?,?)').bind(1, codeHash).run();
    const env = { DB, ASSETS: { fetch: async () => new Response('App content') } };

    globalThis.caches = {
      default: {
        async match(key) { return cache.get(key.url)?.clone(); },
        async put(key, response) { cache.set(key.url, response.clone()); }
      }
    };
    globalThis.fetch = async (url) => {
      calls.push(new URL(url));
      return Response.json([{ videoId: 'aaaaaaaaaaa', title: 'Karaoke Song', liveNow: false, lengthSeconds: 200 }]);
    };

    const unauth = await worker.fetch(new Request(origin + '/api/feed?action=search&q=karaoke'), env);
    assert.equal(unauth.status, 401);
    assert.equal(calls.length, 0);

    const activated = await worker.fetch(new Request(origin + '/activate', {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams({ code })
    }), env);
    const cookie = activated.headers.get('set-cookie').split(';')[0];

    const bad = await worker.fetch(new Request(origin + '/api/feed?action=search&q=', { headers: { Cookie: cookie } }), env);
    assert.equal(bad.status, 400);

    const ctx = { waitUntil: (task) => tasks.push(task) };
    const ok = await worker.fetch(new Request(origin + '/api/feed?action=search&q=karaoke', { headers: { Cookie: cookie } }), env, ctx);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), [{ videoId: 'aaaaaaaaaaa', title: 'Karaoke Song', lengthSeconds: 200, isLive: false }]);
    await Promise.all(tasks);

    const cached = await worker.fetch(new Request(origin + '/api/feed?action=search&q=karaoke', { headers: { Cookie: cookie } }), env, ctx);
    assert.equal(cached.status, 200);
    assert.equal(calls.length, 1);

    globalThis.fetch = async (url) => {
      const u = new URL(url);
      if (u.pathname.startsWith('/api/v1/trending')) {
        return Response.json([{
          videoId: 'bbbbbbbbbbb',
          title: 'Trending Live',
          author: 'Live Channel',
          authorId: 'UCWaqRVpfdjpR_nRRWe6vbog',
          authorUrl: '/@livechannel',
          authorThumbnails: [{ url: 'https://yt-comp1.chocolatemoo53.com/ggpht/a=s48', width: 48 }],
          viewCount: 0,
          published: Math.floor(Date.now() / 1000),
          publishedText: '0 giây trước',
          lengthSeconds: 0,
          liveNow: false
        }]);
      }
      return Response.json({
        videoId: 'bbbbbbbbbbb',
        title: 'Trending Live',
        author: 'Live Channel',
        authorId: 'UCWaqRVpfdjpR_nRRWe6vbog',
        authorUrl: '/@livechannel',
        authorThumbnails: [{ url: 'https://yt-comp1.chocolatemoo53.com/ggpht/a=s176', width: 176 }],
        viewCount: 13619,
        published: 1797206400 * 1000,
        liveNow: true,
        lengthSeconds: 0
      });
    };
    const enriched = await worker.fetch(new Request(origin + '/api/feed?action=trending', { headers: { Cookie: cookie } }), env, ctx);
    assert.equal(enriched.status, 200);
    const base = await enriched.json();
    assert.equal(base[0].videoId, 'bbbbbbbbbbb');
    assert.equal(base[0].viewCount, 0);
    const detail = await worker.fetch(new Request(origin + '/api/feed?action=video&id=bbbbbbbbbbb', { headers: { Cookie: cookie } }), env, ctx);
    assert.equal(detail.status, 200);
    const enrichedJson = [await detail.json()];
    assert.equal(enrichedJson[0].viewCount, 13619);
    assert.equal(enrichedJson[0].published, 1797206400);
    assert.equal(enrichedJson[0].channelHandle, '@livechannel');
    assert.equal(enrichedJson[0].authorAvatar, 'https://yt-comp1.chocolatemoo53.com/ggpht/a=s176');
    assert.equal(enrichedJson[0].isLive, true);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
    DB.close();
  }
});
