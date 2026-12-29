// Existing installations expect this at /session-guard.js. No login or reload.
(() => {
  let busy = false, checked = 0;
  async function check() {
    if (busy || document.hidden || !navigator.onLine || Date.now()-checked < 60000) return;
    busy = true;
    try {
      const res = await fetch('/session', {credentials:'omit', cache:'no-store', signal:AbortSignal.timeout(6000)});
      const detail = res.headers.get('X-ThoTube-Version');
      if (res.status === 204 && detail) {
        checked = Date.now();
        window.dispatchEvent(new CustomEvent('thotube:version',{detail}));
      }
    } catch {} finally { busy = false; }
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('online',check);
  setInterval(check,900000);
})();
