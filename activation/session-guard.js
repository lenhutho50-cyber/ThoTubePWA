(() => {
  let checking = false;
  async function verifySession() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const result = await fetch('/session', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (result.status !== 204) location.replace('/activate');
    } catch (_) {
      location.replace('/activate');
    } finally {
      checking = false;
    }
  }
  document.addEventListener('visibilitychange', verifySession);
  window.addEventListener('pageshow', verifySession);
  window.addEventListener('offline', () => location.replace('/activate'));
  setInterval(verifySession, 30_000);
})();
