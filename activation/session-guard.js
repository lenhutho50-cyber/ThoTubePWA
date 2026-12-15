(() => {
  let checking = false;
  let retryTimer = null;

  async function probeSession(timeoutMs = 5500) {
    const result = await fetch('/session', { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    if (result.status === 204) {
      const version = result.headers?.get('X-ThoTube-Version');
      if (version) window.dispatchEvent(new CustomEvent('thotube:version', { detail: version }));
    }
    return result.status;
  }

  async function verifySession() {
    if (checking || document.hidden || navigator.onLine === false) return;
    checking = true;
    clearTimeout(retryTimer);
    try {
      const status = await probeSession(5500);
      if (status === 401 || status === 403) {
        location.replace('/activate');
        return;
      }
      // Transient 5xx or proxy responses must not wipe a valid session or stop playback.
    } catch (_) {
      // Allow a brief grace retry on transient wake/network hiccups; NEVER kick on offline/timeout.
      await new Promise((r) => setTimeout(r, 2000));
      if (document.hidden || navigator.onLine === false) return;
      try {
        const retryStatus = await probeSession(7500);
        if (retryStatus === 401 || retryStatus === 403) {
          location.replace('/activate');
          return;
        }
      } catch (__) {
        retryTimer = setTimeout(verifySession, 15_000);
      }
    } finally {
      checking = false;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) verifySession();
  });
  window.addEventListener('thotube:session-expired', () => location.replace('/activate'));
  window.addEventListener('pageshow', verifySession);
  window.addEventListener('online', verifySession);
  setInterval(verifySession, 30_000);
})();
