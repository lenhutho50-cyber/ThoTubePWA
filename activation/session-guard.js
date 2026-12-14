(() => {
  let checking = false;
  let offlineTimer = null;

  async function probeSession(timeoutMs = 5500) {
    const result = await fetch('/session', { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    return result.status;
  }

  async function verifySession() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const status = await probeSession(5500);
      if (status === 401 || status === 403) {
        location.replace('/activate');
        return;
      }
      if (status !== 204) throw new Error('Transient status ' + status);
    } catch (_) {
      // Allow a brief grace retry when iOS wakes from lock screen or switches Wi-Fi/5G.
      await new Promise((r) => setTimeout(r, 2000));
      if (document.hidden) return;
      try {
        const retryStatus = await probeSession(7500);
        if (retryStatus !== 204) location.replace('/activate');
      } catch (__) {
        location.replace('/activate');
      }
    } finally {
      checking = false;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      clearTimeout(offlineTimer);
      verifySession();
    }
  });
  window.addEventListener('pageshow', verifySession);
  window.addEventListener('online', () => {
    clearTimeout(offlineTimer);
    verifySession();
  });
  window.addEventListener('offline', () => {
    clearTimeout(offlineTimer);
    offlineTimer = setTimeout(() => {
      if (!navigator.onLine && !document.hidden) verifySession();
    }, 3000);
  });
  setInterval(verifySession, 30_000);
})();
