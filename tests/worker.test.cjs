const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');

test('Worker validates requests, limits metadata and isolates cached responses', async () => {
  const source = await readFile(join(__dirname, '../cloudflare-worker/worker.js'), 'utf8');
  const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const client = 'https://lenhutho50-cyber.github.io';
  const proxy = 'https://thotube-api.example/';
  const cache = new Map();
  const tasks = [];
  const calls = [];
  const request = (suffix, init = {}) => new Request(proxy + suffix, {headers: {Origin: client}, ...init});
  const ctx = {waitUntil: (task) => tasks.push(task)};
  globalThis.caches = {
    default: {
      async match(key) { return cache.get(key.url)?.clone(); },
      async put(key, response) { cache.set(key.url, response.clone()); }
    }
  };
  globalThis.fetch = async (url, init) => {
    calls.push({url: new URL(url), init});
    return Response.json([{videoId: 'aaaaaaaaaaa', title: 'Tho Tube test', liveNow: true, adaptiveFormats: ['private']}]);
  };
  try {
    assert.equal((await worker.fetch(request('?action=search&q='))).status, 400);
    assert.equal((await worker.fetch(request('?action=search&q=nhac', {method:'POST'}))).status, 405);
    assert.equal((await worker.fetch(request('?action=trending', {headers:{Origin:'https://unlisted.example'}}))).status, 403);
    assert.equal((await worker.fetch(request('?action=video&id=invalid'))).status, 400);
    assert.equal(calls.length, 0);

    const valid = await worker.fetch(request('?action=search&q=nhac&features=live'), {}, ctx);
    assert.equal(valid.headers.get('access-control-allow-origin'), client);
    assert.deepEqual(await valid.json(), [{videoId: 'aaaaaaaaaaa', title: 'Tho Tube test', isLive: true}]);
    assert.equal(calls[0].url.origin, 'https://yt.chocolatemoo53.com');
    assert.equal(calls[0].url.searchParams.get('features'), 'live');
    assert.equal(calls[0].init.redirect, 'manual');
    await Promise.all(tasks);
    assert.equal((await worker.fetch(request('?action=search&q=nhac&features=live'), {}, ctx)).status, 200);
    assert.equal(calls.length, 1, 'canonical request served from cache');

    globalThis.fetch = async () => new Response('<!doctype html>', {headers: {'content-type':'text/html'}});
    assert.equal((await worker.fetch(request('?action=trending&type=Music'), {}, ctx)).status, 502);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.caches = originalCaches;
  }
});
