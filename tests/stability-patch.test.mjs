import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('session-guard never redirects on timeout, offline, or 5xx; only revokes on 401/403', async () => {
  const code = await readFile(join(__dirname, '../activation/session-guard.js'), 'utf8');

  async function runGuardWithResponses(behavior) {
    const redirects = [];
    const docListeners = {};
    const winListeners = {};
    let online = behavior.online ?? true;
    let probeCount = 0;

    const context = {
      document: {
        hidden: false,
        addEventListener(type, fn) { docListeners[type] = fn; }
      },
      window: {
        addEventListener(type, fn) { winListeners[type] = fn; }
      },
      navigator: {
        get onLine() { return online; }
      },
      location: {
        replace(url) { redirects.push(url); }
      },
      AbortSignal: {
        timeout() { return {}; }
      },
      fetch: async () => {
        probeCount++;
        const next = behavior.steps.shift();
        if (next instanceof Error) throw next;
        return { status: next ?? 204 };
      },
      setTimeout: (fn, ms) => {
        const id = { fn };
        if (behavior.fastTimers && (ms || 0) <= 3000) Promise.resolve().then(fn);
        return id;
      },
      clearTimeout() {},
      setInterval() { return 1; },
      Promise,
      Error
    };
    vm.runInNewContext(code, context);

    await docListeners.visibilitychange?.();
    await new Promise((r) => setTimeout(r, 20));
    if (behavior.triggerOnline) {
      online = behavior.onlineAfter ?? true;
      await winListeners.online?.();
      await new Promise((r) => setTimeout(r, 20));
    }
    return { redirects, probeCount };
  }

  // Case 1: Network timeout -> grace retry -> still timeout -> MUST NOT redirect
  const timeoutRes = await runGuardWithResponses({
    fastTimers: true,
    steps: [new Error('TimeoutError'), new Error('NetworkDown')]
  });
  assert.deepEqual(timeoutRes.redirects, []);
  assert.equal(timeoutRes.probeCount, 2);

  // Case 2: Transient 502/503 -> MUST NOT redirect
  const transient502 = await runGuardWithResponses({
    fastTimers: true,
    steps: [502, 503]
  });
  assert.deepEqual(transient502.redirects, []);

  // Case 3: Navigator offline -> MUST NOT even fail/redirect
  const offlineRes = await runGuardWithResponses({
    online: false,
    steps: []
  });
  assert.deepEqual(offlineRes.redirects, []);
  assert.equal(offlineRes.probeCount, 0);

  // Case 4: Explicit 401 -> MUST redirect immediately to /activate
  const revoked401 = await runGuardWithResponses({
    steps: [401]
  });
  assert.deepEqual(revoked401.redirects, ['/activate']);

  // Case 5: Transient glitch then 403 -> MUST revoke on retry
  const revoked403 = await runGuardWithResponses({
    fastTimers: true,
    steps: [new Error('AbortError'), 403]
  });
  assert.deepEqual(revoked403.redirects, ['/activate']);
});
