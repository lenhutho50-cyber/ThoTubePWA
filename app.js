(() => {
  'use strict';

  const APP_VERSION = '4.4.1';
  const activatedBuild = !!document.querySelector('script[src="/session-guard.js"]');
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  const API_CACHE_MS = 120_000;
  const apiCache = new Map();
  const viewPositions = new Map();
  let feedView = 'home';
  let displayedView = 'home';
  let renderedFeed = null;
  let renderedCount = 0;
  let dualAbortCtrl = null;
  let lyricsAbortCtrl = null;
  let sleepDeadline = 0;
  const DEFAULT_INVIDIOUS_POOL = ['https://yt.chocolatemoo53.com'];
  const EQ_FREQS = [60, 230, 910, 3600, 7000, 14000];
  const STUDIO_PRESETS = {"Mặc định": [0, 0, 0, 0, 0, 0], "Bass": [5, 3, 0, 0, 0, 0], "Deep Bass": [8, 3, -2, 0, 0, 0], "Vocal": [-3, -2, 2, 4, 1, 0], "Pop": [2, 0, 1, 3, 2, 1], "Rock": [4, 2, -2, 2, 3, 2], "Acoustic": [2, 1, 0, 1, 3, 2], "Ballad": [0, -1, 2, 3, 1, 0], "EDM": [6, 2, -2, 0, 3, 3], "Cinema": [5, 1, 0, 2, 2, 0], "Night": [-5, -2, 1, 0, -2, -3], "Giảm lời": [3, 1, -7, -7, 2, 3], "Sáng": [-2, 0, 3, 4, 3, 1]};
  const EQ_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '7 kHz', '14 kHz'];
  const SPAM_REGEX = /(^|[^\p{L}\p{N}])(xổ số|kqxs|soi cầu|lô đề|tài xỉu|nổ hũ|bắn cá|cá độ)(?![\p{L}\p{N}])/iu;
  const PROMO_LABEL = /^\[\s*(?:ad|ads|qc|sponsored|quang cao|tai tro)\s*\]/i;
  const COMMERCIAL_SPAM_REGEX = /(chốt đơn|xả kho|thanh lý toàn bộ|giá sỉ|livestream bán|bán hàng online|sale sập sàn|săn sale|tuyển sỉ|đặt hàng inbox|mua ngay kẻo lỡ)/iu;

  const FALLBACK_FEED = [
    { videoId: '5qap5aO4i9A', title: 'Nhạc Thư Giãn Không Lời Piano & Acoustic', author: 'Chill Vibes VN', isLive: false, lengthSeconds: 3600, viewText: '' },
    { videoId: 'DWcJFNfaw9c', title: 'Relaxing Guitar & Ambient Music Mix', author: 'Acoustic Garden', isLive: false, lengthSeconds: 2420, viewText: '' },
    { videoId: '4xDzrJKXOOY', title: 'synthwave radio - chill synth / retro beats', author: 'Lofi Girl', isLive: true, lengthSeconds: 0, viewText: 'Đang phát trực tiếp' }
  ];

  const state = {
    theme: readStorage('thotube_theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'),
    category: 'home',
    personalizeFeed: readStorage('thotube_personalize') === '1',
    currentVideo: null,
    playerMode: 'none', // 'yt' | 'native'
    isMinimized: false,
    inAppFullscreen: false,
    speed: 1.0,
    pitch: 0,
    eqPreset: 'Mặc định',
    eqEnabled: true,
    eqBands: [0, 0, 0, 0, 0, 0],
    vocalSuppress: false,
    liveChatOpen: false,
    liveChatCollapsed: false,
    dualOpen: false,
    sleepMinutes: 0,
    sleepSecondsLeft: 0,
    sleepTimerId: null,
    playlist: storedPlaylist(),
    localQueue: [],
    localQueueIndex: -1,
    localShuffle: false,
    localRepeat: 'none',
    localFileKey: '',
    activeNativeBlob: null,
    activeNativeFile: null,
    workerUrl: workerOrigin(readStorage('thotube_worker_url')),
    apiInstances: [...DEFAULT_INVIDIOUS_POOL],
    ytPlayer: null,
    feedItems: [],
    visibleCount: 12,
    savedScrollY: 0,
    activeMediaUrl: null,
    waitingWorker: null,
    applyingUpdate: false
  };

  let feedAbortCtrl = null;
  let resumeTimer = null;

  const audioGraph = {
    ctx: null,
    src: null,
    filters: [],
    dryGain: null,
    wetGain: null,
    sources: new WeakMap(),
    wiredEl: null
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    offlineBanner: $('offlineBanner'),
    updateBanner: $('updateBanner'),
    applyUpdateBtn: $('applyUpdateBtn'),
    dismissUpdateBtn: $('dismissUpdateBtn'),
    closeSearchBtn: $('closeSearchBtn'),
    topBar: $('topBar'),
    brandHomeBtn: $('brandHomeBtn'),
    searchBarWrap: $('searchBarWrap'),
    searchInput: $('searchInput'),
    clearSearchBtn: $('clearSearchBtn'),
    toggleSearchBtn: $('toggleSearchBtn'),
    toggleThemeHeaderBtn: $('toggleThemeHeaderBtn'),
    chipsBar: $('chipsBar'),
    searchSuggestions: $('searchSuggestions'),
    mainContent: $('mainContent'),
    watchSection: $('watchSection'),
    playerStage: $('playerStage'),
    ytPlayerMount: $('ytPlayerMount'),
    feedSection: $('feedSection'),
    nativeVideoPlayer: $('nativeVideoPlayer'),
    nativeAudioPlayer: $('nativeAudioPlayer'),
    get localPlayer() { return state.audioOnly ? this.nativeAudioPlayer : this.nativeVideoPlayer; },
    playerBuffering: $('playerBuffering'),
    playerErrorOverlay: $('playerErrorOverlay'),
    playerErrorMsg: $('playerErrorMsg'),
    retryPlayerBtn: $('retryPlayerBtn'),
    openYtFallbackLink: $('openYtFallbackLink'),
    watchTitle: $('watchTitle'),
    watchSubline: $('watchSubline'),
    minimizeWatchBtn: $('minimizeWatchBtn'),
    closeWatchBtn: $('closeWatchBtn'),
    watchLiveChatBtn: $('watchLiveChatBtn'),
    watchLiveChatLabel: $('watchLiveChatLabel'),
    watchFullscreenBtn: $('watchFullscreenBtn'),
    exitFullscreenBtn: $('exitFullscreenBtn'),
    watchRotateBtn: $('watchRotateBtn'),
    watchPipBtn: $('watchPipBtn'),
    playLocalBtn: $('playLocalBtn'),
    watchSavePlaylistBtn: $('watchSavePlaylistBtn'),
    watchDownloadBtn: $('watchDownloadBtn'),
    watchLyricsBtn: $('watchLyricsBtn'),
    watchDualBtn: $('watchDualBtn'),
    liveChatPanel: $('liveChatPanel'),
    liveChatFrame: $('liveChatFrame'),
    liveChatFallbackNote: $('liveChatFallbackNote'),
    openLiveChatExternal: $('openLiveChatExternal'),
    reloadLiveChatBtn: $('reloadLiveChatBtn'),
    collapseLiveChatBtn: $('collapseLiveChatBtn'),
    collapsedLiveChatBar: $('collapsedLiveChatBar'),
    feedSection: $('feedSection'),
    feedStatus: $('feedStatus'),
    videoGrid: $('videoGrid'),
    feedLoadMoreWrap: $('feedLoadMoreWrap'),
    loadMoreBtn: $('loadMoreBtn'),
    dualPane: $('dualPane'),
    dualSearchInput: $('dualSearchInput'),
    dualSearchBtn: $('dualSearchBtn'),
    dualResults: $('dualResults'),
    closeDualPaneBtn: $('closeDualPaneBtn'),
    miniPlayerBar: $('miniPlayerBar'),
    miniPlayerInfo: $('miniPlayerInfo'),
    miniPlayerThumb: $('miniPlayerThumb'),
    miniPlayerTitle: $('miniPlayerTitle'),
    miniPlayerSub: $('miniPlayerSub'),
    miniDownloadBtn: $('miniDownloadBtn'),
    miniPlayPauseBtn: $('miniPlayPauseBtn'),
    miniCloseBtn: $('miniCloseBtn'),
    floatingMenuBtn: $('floatingMenuBtn'),
    bottomNav: $('bottomNav'),
    functionsModal: $('functionsModal'),
    closeFunctionsBtn: $('closeFunctionsBtn'),
    modalQuickSearchBtn: $('modalQuickSearchBtn'),
    toggleBgInfoBtn: $('toggleBgInfoBtn'),
    openDonateFromSheet: $('openDonateFromSheet'),
    openSettingsFromSheet: $('openSettingsFromSheet'),
    donateModal: $('donateModal'),
    closeDonateBtn: $('closeDonateBtn'),
    closeDonateBtn2: $('closeDonateBtn2'),
    subModal: $('subModal'),
    subModalTitle: $('subModalTitle'),
    subModalBody: $('subModalBody'),
    closeSubModalBtn: $('closeSubModalBtn'),
    childLockOverlay: $('childLockOverlay'),
    unlockHoldBtn: $('unlockHoldBtn'),
    localAudioInput: $('localAudioInput'),
    toast: $('toast'),
    tilePitch: $('tilePitch'),
    tileSpeed: $('tileSpeed'),
    tileEq: $('tileEq'),
    tileTheme: $('tileTheme'),
    tileVocal: $('tileVocal'),
    tileSleep: $('tileSleep'),
    tileDual: $('tileDual')
  };

  function readStorage(key) {
    try { return localStorage.getItem(key) || ''; } catch (_) { return ''; }
  }

  function writeStorage(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (_) {}
  }

  function workerOrigin(value) {
    try {
      const url = new URL(value.trim());
      if (url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash) {
        return url.href;
      }
    } catch (_) {}
    return '';
  }

  function storedPlaylist() {
    try {
      const list = JSON.parse(readStorage('thotube_playlist'));
      if (Array.isArray(list)) return list.filter((item) => item && VIDEO_ID.test(item.videoId));
    } catch (_) {}
    return [];
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2400);
  }

  const defaults = { oled:false, hideShorts:false, hideLive:false, swipe:true, resume:true, karaokeTab:false, toolsFirst:false };
  function validatePreferences(value) {
    if (!value || Object.keys(defaults).some(k => typeof value[k] !== 'boolean')) throw new Error('Invalid preferences');
    return Object.fromEntries(Object.keys(defaults).map(k => [k, value[k]]));
  }
  let prefs = { ...defaults };
  try { prefs = validatePreferences(JSON.parse(readStorage('tho.ui.v4'))); } catch (_) {}

  function applyPreferences() {
    applyTheme(state.theme);
    const shortcut = els.bottomNav.querySelector('[data-tab="live"],[data-tab="karaoke"]');
    shortcut.dataset.tab = prefs.karaokeTab ? 'karaoke' : 'live';
    shortcut.querySelector('span').textContent = prefs.karaokeTab ? 'Karaoke' : 'Trực tiếp';
    const tools = els.floatingMenuBtn;
    if (prefs.toolsFirst) els.bottomNav.insertBefore(tools, shortcut);
    else els.bottomNav.append(tools);
    updateNav(feedView);
    els.watchTitle.classList.toggle('swipe-title', prefs.swipe);
  }

  function savePreferences(next, theme = state.theme) {
    const refresh = next.hideLive !== prefs.hideLive || next.hideShorts !== prefs.hideShorts;
    prefs = validatePreferences(next);
    writeStorage('tho.ui.v4', JSON.stringify(prefs));
    state.theme = theme === 'light' ? 'light' : 'dark';
    writeStorage('thotube_theme', state.theme);
    applyPreferences();
    if (refresh) {
      homeExtra.length = topicIndex = 0;
      if (Object.hasOwn(CATEGORY_PARAMS, feedView)) loadFeed(feedView);
    }
  }

  function wirePreferences() {
    const names = {
      oled:'Đen OLED ở chế độ tối', hideShorts:'Ẩn Shorts trong đề xuất',
      hideLive:'Ẩn trực tiếp trên Trang chủ', swipe:'Vuốt tiêu đề xuống để thu nhỏ',
      resume:'Xem tiếp từ vị trí đã lưu', karaokeTab:'Đổi nút Trực tiếp thành Karaoke',
      toolsFirst:'Đặt Công cụ cạnh Trang chủ'
    };
    for (const [key, label] of Object.entries(names)) {
      const row = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = prefs[key];
      input.id = 'pref-' + key;
      input.onchange = () => savePreferences({ ...prefs, [key]: input.checked });
      row.append(label, input);
      $('preferenceRows').append(row);
    }
    $('exportPrefs').onclick = () => {
      const file = new Blob([JSON.stringify({format:'tho-ui-4', theme:state.theme, prefs})], {type:'application/json'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = 'ThoTube-4-cai-dat.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    };
    $('importPrefs').onclick = () => $('prefFile').click();
    $('prefFile').onchange = async event => {
      const file = event.target.files[0];
      if (!file) return;
      event.target.value = '';
      try {
        if (file.size > 8192) throw new Error();
        const data = JSON.parse(await file.text());
        if (data.format !== 'tho-ui-4' || !['light','dark'].includes(data.theme)) throw new Error();
        const next = validatePreferences(data.prefs);
        if (!event.target.isConnected || els.subModal.classList.contains('hidden')) return;
        savePreferences(next, data.theme);
        openSettingsModal();
        showToast('Đã khôi phục cài đặt');
      } catch (_) { showToast('Tệp cài đặt không hợp lệ'); }
    };
  }

  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    const oled = prefs.oled && state.theme === 'dark';
    document.documentElement.classList.toggle('oled', oled);
    const bgHex = oled ? '#000000' : state.theme === 'dark' ? '#0f0f0f' : '#ffffff';
    document.documentElement.style.backgroundColor = bgHex;

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = bgHex;
    els.tileTheme.classList.toggle('highlight', state.theme === 'dark');
    if (state.liveChatOpen && state.currentVideo?.videoId) {
      loadLiveChatIframe(state.currentVideo.videoId);
    }
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    writeStorage('thotube_theme', state.theme);
  }

  // Keep an existing session alive when a worker takes control.
  let nextRelease = '';
  function initServiceWorker() {
    let notes;
    window.addEventListener('thotube:notes', e => { notes=e.detail; });
    window.addEventListener('thotube:version', ({ detail }) => {
      // During rollout, different edges can temporarily report different builds.
      if (typeof detail !== 'string' || !/^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}$/.test(detail)) return;
      const current = (nextRelease || APP_VERSION).split('.').map(Number);
      const offered = detail.split('.').map(Number);
      const diff = offered.findIndex((n,i) => n !== current[i]);
      if (diff < 0 || offered[diff] < current[diff]) return;
      nextRelease = detail;
      if ($('releaseNotes')) $('releaseNotes').textContent = notes?.version===detail ? notes.text : 'Cập nhật để nhận các cải tiến mới nhất.';
      els.updateBanner.querySelector('strong').textContent = 'Tho Tube v' + detail;
      els.updateBanner.classList.remove('hidden');
    });
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    const announce = (worker) => {
      if (!worker) return;
      state.waitingWorker = worker;
      els.updateBanner.classList.remove('hidden');
    };
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      // The activated deployment uses network-only assets and announces via /session.
      if (activatedBuild) return;
      announce(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) announce(reg.waiting || worker);
        });
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) reg.update().catch(() => {});
      });
    }).catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (state.applyingUpdate) {
        rememberSession();
        location.reload();
      }
    });
  }

  function rememberSession() {
    saveCurrentPosition();
    try {
      sessionStorage.setItem('thotube_restore', JSON.stringify({
        category: state.category,
        scroll: state.currentVideo && !state.isMinimized ? state.savedScrollY : els.mainContent.scrollTop,
        query: feedView.startsWith('search:') ? els.searchInput.value : '',
        item: state.playerMode === 'yt' ? state.currentVideo : null,
        minimized: state.isMinimized,
        watchScroll
      }));
    } catch (_) {}
  }

  async function restoreSession() {
    let snapshot;
    try {
      snapshot = JSON.parse(sessionStorage.getItem('thotube_restore'));
      sessionStorage.removeItem('thotube_restore');
    } catch (_) {}
    if (!snapshot) return loadFeed('home');
    if (snapshot.query) {
      document.body.classList.add('search-mode');
      els.searchBarWrap.classList.remove('hidden');
      els.searchInput.value = snapshot.query;
      await searchVideos(snapshot.query);
    } else {
      await loadFeed(snapshot.category);
    }
    els.mainContent.scrollTop = snapshot.scroll;
    if (snapshot.item && VIDEO_ID.test(snapshot.item.videoId)) {
      playYouTubeVideo(snapshot.item, { autoplay: false });
      watchScroll = Math.max(0, Number(snapshot.watchScroll) || 0);
      if (snapshot.minimized) minimizePlayer(false);
      else els.mainContent.scrollTop = watchScroll;
    }
  }

  // Give the existing iframe time to reconnect. Never reload or seek on a route change.
  let stallTimer, playingIntent=false, recoveryTried=false;
  function cancelStallCheck() {
    clearTimeout(stallTimer);
    stallTimer=0;
  }

  function checkStream(delay=8000) {
    // Repeated BUFFERING events must not keep postponing recovery.
    if (delay===8000 && stallTimer) return;
    cancelStallCheck();
    const player=state.ytPlayer, intent=ytIntent;
    if (!player || !intent || !playingIntent || recoveryTried || navigator.onLine===false || document.hidden) return;
    const pos=Number(player.getCurrentTime?.()) || 0;
    stallTimer=setTimeout(()=>{
      stallTimer=0;
      if (intent!==ytIntent || state.playerMode!=='yt' || player!==state.ytPlayer ||
          !playingIntent || recoveryTried || document.hidden || navigator.onLine===false ||
          player.getPlayerState?.()!==3 || Math.abs((player.getCurrentTime?.()||0)-pos)>0.5) return;
      diagnostics.record('recover');
      recoveryTried=true;
      player.playVideo?.();
    },delay);
  }

  function initNetworkStatus() {
    const sync = () => {
      els.offlineBanner.classList.toggle('hidden', navigator.onLine !== false);
    };
    window.addEventListener('online', () => {
      sync();
      checkStream(2500);
      for (const wrap of document.querySelectorAll('.channel-avatar-wrap')) {
        if (wrap.retryAvatar && !wrap.querySelector('img')) wrap.retryAvatar();
      }
      showToast('Đã kết nối lại mạng');
      if (retryFeed && !els.feedSection.hasAttribute('aria-busy')) {
        if (feedView.startsWith('search:')) searchVideos(feedView.slice(7));
        else loadFeed(state.category);
      }
    });
    window.addEventListener('offline', () => {
      cancelStallCheck();
      saveCurrentPosition();
      sync();
    });
    navigator.connection?.addEventListener?.('change',()=>checkStream(3500));
    document.addEventListener('visibilitychange',()=>checkStream(3500));
    sync();
  }

  // Bound the entire request chain, independently of UI cancellation.
  async function fetchJsonWithTimeout(url, timeoutMs = 3500, signal) {
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    if (signal?.aborted) throw signal.reason;
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal, credentials: 'same-origin' });
      if (!res.ok || Number(res.headers.get('content-length')) > 2_000_000) throw Object.assign(new Error('Invalid response: ' + res.status), { status: res.status });
      const data = await res.json();
      if (data && typeof data === 'object' && res.headers.get('x-thotube-source') === 'catalog') data.catalog = true;
      return data;
    } catch (error) {
      if (!signal?.aborted) diagnostics.api(url,controller.signal.reason || error);
      if (controller.signal.aborted) throw controller.signal.reason;
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }

  // An upstream can be reachable from the phone even when its edge route is down.
  let directUntil = 0;
  let searchDeniedUntil = 0;
  async function apiGet(action, params = {}, signal, preview) {
    const query = new URLSearchParams({ action, ...params });
    const key = state.workerUrl + '|' + query;
    const cached = apiCache.get(key);
    if (signal?.aborted) throw signal.reason;
    if (cached && Date.now() - cached.time < (cached.items.catalog ? 30000 : API_CACHE_MS)) return cached.items;

    if (navigator.onLine === false) {
      if (cached) return cached.items;
      throw new Error('Offline');
    }
    const endpoint = '/api/v1/' + action + '?' + new URLSearchParams({ region: 'VN', hl: 'vi', ...(action === 'search' ? {type:'video'} : {}), ...params });
    const sameOriginApi = location.protocol === 'https:' && (activatedBuild || location.hostname.endsWith('.workers.dev'))
      ? new URL('/api/feed?' + query, location.origin)
      : null;
    const worker = state.workerUrl && new URL(state.workerUrl);
    if (worker) worker.search = query;
    const deadline = Date.now() + 7400;
    const attempted = new Set();
    async function trySource(url, routeSignal = signal) {
      if (attempted.has(url) || Date.now() >= deadline) throw new Error('Nguồn video không phản hồi');
      attempted.add(url);
      const isPrimary = url === worker?.href || url === sameOriginApi?.href;
      const items = await fetchJsonWithTimeout(url, Math.min(isPrimary ? 4500 : 2900, deadline - Date.now()), routeSignal);
      if (!Array.isArray(items) || (!items.length && action === 'trending') || (items.length && !items.some(item => VIDEO_ID.test(item?.videoId) && item?.title))) throw new Error('Danh sách không hợp lệ');
      return items;
    }
    function save(items) {
      if (apiCache.size >= 40) apiCache.delete(apiCache.keys().next().value);
      const limited = items.slice(0, 100);
      if (items.catalog) limited.catalog = true;
      apiCache.set(key, { time: Date.now(), items: limited });
      return limited;
    }
    const publicSearch = !worker && sameOriginApi && action === 'search';
    const cooling = publicSearch && searchDeniedUntil > Date.now();
    const direct = cooling ? [] : state.apiInstances.map(host => new URL(endpoint,host).href);
    const directFirst = directUntil > Date.now() || publicSearch;
    const routes = directFirst ? [...direct,sameOriginApi?.href] : [sameOriginApi?.href,...direct];
    // For interactive searches start the D1 lookup alongside the public API.
    // Keep live, custom endpoints and background queries on the sequential path.
    let parallel;
    if (preview && publicSearch && direct.length && !params.features) {
      const controller = new AbortController();
      const stop = () => controller.abort();
      signal.addEventListener('abort',stop,{once:true});
      parallel = {
        stop,
        result: trySource(sameOriginApi.href,controller.signal)
          .then(items => {
            if (items.catalog && items.length && !signal.aborted && !controller.signal.aborted) preview(items);
            return items;
          })
          .catch(()=>null)
          .finally(()=>signal.removeEventListener('abort',stop))
      };
    }
    let reserve = null, empty = null;
    for (const url of [worker?.href,...routes].filter(Boolean).slice(0,4)) {
      try {
        const items = parallel && url === sameOriginApi.href ? await parallel.result : await trySource(url);
        if (signal?.aborted) throw signal.reason;
        if (!items) continue;
        if (items.catalog) { diagnostics.record('fallback'); reserve = items; continue; }
        // A reachable but empty direct API can mask a useful fallback.
        if (!items.length) { empty = items; continue; }
        if (direct.includes(url) && sameOriginApi && !publicSearch) directUntil = Date.now() + 300000;
        if (url === sameOriginApi?.href) directUntil = 0;
        parallel?.stop();
        return save(items);
      } catch (error) {
        if (signal?.aborted) throw error;
        if (direct.includes(url)) {
          directUntil = 0;
          if (publicSearch && [403,429].includes(error.status)) searchDeniedUntil = Date.now() + 60000;
        }
      }
    }
    if (reserve?.length) return save(reserve);
    if (empty) return save(empty);
    if (reserve) return save(reserve);
    if (cached) return cached.items;
    if (publicSearch && searchDeniedUntil > Date.now()) throw new Error('Search provider unavailable');
    try {
      const list = await fetchJsonWithTimeout('https://api.invidious.io/instances.json?sort_by=health', Math.min(2000, Math.max(1, deadline - Date.now())), signal);
      for (const [domain, meta] of (Array.isArray(list) ? list : []).filter((entry) => Array.isArray(entry)).slice(0, 8)) {
        if (!meta?.api || meta.type !== 'https' || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(domain)) continue;
        const host = 'https://' + domain;
        try {
          const items = await trySource(new URL(endpoint, host).href);
          state.apiInstances = [host, ...DEFAULT_INVIDIOUS_POOL.filter((item) => item !== host)];
          return save(items);
        } catch (error) { if (signal?.aborted || error.name === 'NotAllowedError') throw error; }
      }
    } catch (error) { if (signal?.aborted || error.name === 'NotAllowedError') throw error; }
    throw new Error('Không kết nối được nguồn danh sách video');
  }

  function formatDuration(sec) {
    if (!sec || sec <= 0) return '';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  const AVATAR_HOST_ALLOW = /^(?:(?:[\w-]+\.)*chocolatemoo53\.com|yt3\.ggpht\.com|[\w-]+\.googleusercontent\.com|i\.ytimg\.com)$/i;
  const avatarCache = new Map();
  try {
    const savedAvatars = JSON.parse(readStorage('thotube_avatar_cache') || '{}');
    if (savedAvatars && typeof savedAvatars === 'object') {
      for (const [k, v] of Object.entries(savedAvatars).slice(0, 100)) {
        if (safeAvatarUrl({authorAvatar:v})) avatarCache.set(k, v);
      }
    }
  } catch (_) {}

  let avatarSaveTimer;
  function persistAvatarCache() {
    clearTimeout(avatarSaveTimer);
    avatarSaveTimer = setTimeout(flushAvatars, 300);
  }
  function flushAvatars() {
    try {
      const obj = {};
      for (const [k, v] of [...avatarCache.entries()].slice(-100)) obj[k] = v;
      writeStorage('thotube_avatar_cache', JSON.stringify(obj));
    } catch (_) {}
  }

  function safeAvatarUrl(raw) {
    const candidates = [];
    if (typeof raw?.authorAvatar === 'string') candidates.push({ url: raw.authorAvatar, width: 100 });
    if (Array.isArray(raw?.authorThumbnails)) {
      for (const t of raw.authorThumbnails) {
        if (t && typeof t.url === 'string') candidates.push({ url: t.url, width: Number(t.width) || 0 });
      }
    }
    const valid = [];
    for (const c of candidates) {
      try {
        const u = new URL(c.url);
        if (u.protocol === 'https:' && !u.username && !u.password && !u.port && AVATAR_HOST_ALLOW.test(u.hostname)) valid.push({ url: u.href, width: c.width });
      } catch (_) {}
    }
    if (!valid.length) return '';
    valid.sort((a, b) => a.width - b.width);
    return (valid.find((x) => x.width >= 72) || valid[valid.length - 1]).url;
  }

  function resolveChannelAvatar(raw) {
    const id = typeof raw?.authorId === 'string' && /^[\w-]{6,40}$/.test(raw.authorId) ? raw.authorId : '';
    const direct = safeAvatarUrl(raw);
    if (direct && id) {
      if (avatarCache.get(id) !== direct) {
        if (avatarCache.size >= 250) avatarCache.delete(avatarCache.keys().next().value);
        avatarCache.set(id, direct);
        persistAvatarCache();
      }
      return direct;
    }
    if (direct) return direct;
    return id ? (avatarCache.get(id) || '') : '';
  }

  function formatCompactVi(n) {
    if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')} Tỷ`;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')} Tr`;
    if (n >= 100_000) return `${Math.round(n / 1000)} N`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '').replace('.', ',')} N`;
    return `${Math.round(n)}`;
  }

  function extractConcurrentViewers(raw) {
    const cv = Number(raw?.concurrentViewers);
    if (Number.isFinite(cv) && cv > 0) return cv;
    for (const field of [raw?.viewCountText, raw?.viewText]) {
      if (typeof field !== 'string') continue;
      const m = field.trim().match(/^([\d,.]+)\s*(K|M|B|N|Tr|Tỷ)?\s*(?:people\s+)?(?:watching(?:\s+now)?|người đang xem)\b/i);
      if (!m) continue;
      const num = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(num) || num <= 0) continue;
      const mult = { k: 1e3, n: 1e3, m: 1e6, tr: 1e6, b: 1e9, tỷ: 1e9 }[(m[2] || '').toLowerCase()] || 1;
      return Math.round(num * mult);
    }
    return 0;
  }

  function formatViews(raw, isLive = false) {
    if (isLive) {
      const concurrent = extractConcurrentViewers(raw);
      return concurrent > 0 ? `${formatCompactVi(concurrent)} người đang xem` : 'Đang phát trực tiếp';
    }
    const n = Number(raw?.viewCount);
    if (Number.isFinite(n) && n > 0) {
      return `${formatCompactVi(n)} lượt xem`;
    }
    if (typeof raw?.viewText === 'string' && /^[\d,.]+\s*(?:N|Tr|Tỷ)?\s*lượt xem$/i.test(raw.viewText.trim())) {
      return raw.viewText.trim();
    }
    return '';
  }

  function formatPublishedTime(raw, isLive = false) {
    if (isLive) return '';
    const n = Number(raw?.published);
    const nowSec = Math.floor(Date.now() / 1000);
    if (Number.isFinite(n) && n > 0) {
      const sec = n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
      if (sec >= 1104537600 && sec <= nowSec + 300) {
        const diff = Math.max(0, nowSec - sec);
        const suspiciousZero = diff < 900 && (!Number(raw?.viewCount) || Number(raw?.viewCount) <= 0);
        if (!suspiciousZero && diff >= 60) {
          if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
          if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
          if (diff < 2592000) return `${Math.floor(diff / 86400)} ngày trước`;
          if (diff < 31536000) return `${Math.floor(diff / 2592000)} tháng trước`;
          return `${Math.floor(diff / 31536000)} năm trước`;
        }
      }
    }
    if (typeof raw?.publishedText === 'string') {
      const clean = raw.publishedText.trim();
      if (/^[1-9]\d*\s+(?:phút|giờ|ngày|tuần|tháng|năm)\s+trước$/i.test(clean)) return clean;
    }
    return '';
  }

  const VN_DIACRITIC_RX = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  const HOME_MUSIC_ENT_RX = /\b(mv|official|âm nhạc|nhạc|ca sĩ|hài|giải trí|acoustic|bolero|concert|live session|tập\s*\d+|remix|ballad|karaoke)\b/i;
  const MUSIC_RX = /\b(mv|official|âm nhạc|nhạc|ca khúc|playlist|remix|acoustic|ca sĩ|album|cover|audio|bolero|lyrics)\b/i;
  const KARAOKE_RX = /\b(karaoke|beat|tone nam|tone nữ|nhạc sống|song ca|instrumental)\b/i;

  function normalizeItem(raw) {
    if (!raw || typeof raw.videoId !== 'string' || !VIDEO_ID.test(raw.videoId)) return null;
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 500) : '';
    if (!title || isCommercialSpam(raw)) return null;
    const lengthSeconds = Number(raw.lengthSeconds || 0);
    // Only trust explicit live metadata flags; never infer live state from title text alone.
    const isLive = raw.liveNow === true || raw.isLive === true;
    const isReplay = false;
    const author = typeof raw.author === 'string' ? raw.author.trim().slice(0, 200) : '';
    const channelHandle = typeof raw.channelHandle === 'string' && /^@[\w.-]{2,80}$/.test(raw.channelHandle.trim())
      ? raw.channelHandle.trim()
      : (typeof raw.authorUrl === 'string' && raw.authorUrl.startsWith('/@') ? raw.authorUrl.slice(1, 81) : '');
    return {
      videoId: raw.videoId,
      title,
      author,
      authorId: typeof raw.authorId === 'string' ? raw.authorId : '',
      channelHandle,
      authorAvatar: resolveChannelAvatar(raw),
      isLive,
      isShort: raw.isShort === true || raw.type === 'shorts' || /#shorts\b/i.test(title),
      isReplay,
      lengthSeconds,
      viewCount: Number.isFinite(Number(raw.viewCount)) ? Number(raw.viewCount) : 0,
      concurrentViewers: isLive ? extractConcurrentViewers(raw) : 0,
      viewText: formatViews(raw, isLive),
      publishedText: formatPublishedTime(raw, isLive)
    };
  }

  function isCommercialSpam(item) {
    if (!item || !item.title) return true;
    if (item.isAd === true || item.isSponsored === true || /^(ad|sponsored|promoted)$/i.test(String(item.type).trim())) return true;
    const label = String(item.title).normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').trim();
    const folded = label.normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u0110\u0111]/g,'d');
    return SPAM_REGEX.test(label) || COMMERCIAL_SPAM_REGEX.test(label) || PROMO_LABEL.test(folded) ||
      /\b(?:chot don ngay|livestream ban hang|dat hang inbox|mua ngay keo lo)\b/i.test(folded);
  }

  function titleFingerprint(title) {
    return String(title || '')
      .toLowerCase()
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 72);
  }

  function dedupeItems(items) {
    const seenIds = new Set();
    const seenTitles = new Set();
    const out = [];
    for (const it of items) {
      if (!it || seenIds.has(it.videoId)) continue;
      seenIds.add(it.videoId);
      const fp = titleFingerprint(it.title);
      if (fp && fp.length >= 12 && seenTitles.has(fp)) continue;
      if (fp && fp.length >= 12) seenTitles.add(fp);
      out.push(it);
    }
    return out;
  }

  function readLocalWatchPrefs() {
    if (!state.personalizeFeed) return { enabled: false, channels: {}, tokens: {} };
    try {
      const parsed = JSON.parse(readStorage('thotube_watch_prefs') || '{}');
      return {
        enabled: true,
        channels: parsed.channels && typeof parsed.channels === 'object' ? parsed.channels : {},
        tokens: parsed.tokens && typeof parsed.tokens === 'object' ? parsed.tokens : {}
      };
    } catch (_) {
      return { enabled: true, channels: {}, tokens: {} };
    }
  }

  function recordLocalWatchPref(item) {
    if (!state.personalizeFeed || !item?.title) return;
    try {
      const prefs = readLocalWatchPrefs();
      const ch = (item.authorId || item.author || '').trim().slice(0, 80);
      if (ch) prefs.channels[ch] = Math.min(20, (prefs.channels[ch] || 0) + 1);
      const words = titleFingerprint(item.title).split(' ').filter((w) => w.length >= 3).slice(0, 6);
      for (const w of words) prefs.tokens[w] = Math.min(20, (prefs.tokens[w] || 0) + 1);
      const trimMap = (obj, cap) => Object.fromEntries(Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, cap));
      writeStorage('thotube_watch_prefs', JSON.stringify({
        channels: trimMap(prefs.channels, 25),
        tokens: trimMap(prefs.tokens, 35)
      }));
    } catch (_) {}
  }

  function clearLocalWatchPrefs() {
    writeStorage('thotube_watch_prefs', null);
  }

  function scoreFeedItem(item, category, prefs) {
    let score = 0;
    if (!item.isLive) {
      if (item.lengthSeconds >= 90) score += 45;
      else if (item.lengthSeconds > 0) score += 22;
      else if (item.viewCount > 0) score += 8;
      else score -= 35;
    }
    if (VN_DIACRITIC_RX.test(item.title) || VN_DIACRITIC_RX.test(item.author)) score += 22;
    if (item.viewCount > 0) score += Math.min(12, Math.log10(item.viewCount + 1) * 1.8);
    if (item.authorAvatar) score += 5;
    if (item.publishedText) score += 4;

    if (category === 'home' && HOME_MUSIC_ENT_RX.test(item.title)) score += 16;
    if (category === 'music') {
      if (MUSIC_RX.test(item.title) || (item.lengthSeconds >= 120 && item.lengthSeconds <= 660)) score += 28;
      else score -= 12;
    }
    if (category === 'karaoke' && KARAOKE_RX.test(item.title)) score += 32;
    if (category === 'bolero' && /bolero|trữ tình|nhạc vàng|sến/i.test(item.title)) score += 26;
    if (category === 'nhactre' && /nhạc trẻ|vpop|remix|lofi|top hit/i.test(item.title)) score += 24;

    if (prefs?.enabled) {
      const chKey = (item.authorId || item.author || '').trim();
      if (chKey && prefs.channels[chKey]) score += Math.min(18, prefs.channels[chKey] * 4);
      let tokBonus = 0;
      for (const w of titleFingerprint(item.title).split(' ')) {
        if (prefs.tokens[w]) tokBonus += Math.min(6, prefs.tokens[w] * 2);
      }
      score += Math.min(24, tokBonus);
    }
    return score;
  }

  function diversifyByChannel(sortedItems) {
    const remaining = [...sortedItems];
    const result = [];
    const counts = new Map();
    while (remaining.length) {
      const lastCh = result.length ? (result[result.length - 1].authorId || result[result.length - 1].author || '') : '';
      const lastBucket = result.length ? (result[result.length - 1]._feedBucket || '') : '';
      let pickIdx = remaining.findIndex((it) => {
        const ch = it.authorId || it.author || it.videoId;
        const diffBucket = !lastBucket || !it._feedBucket || it._feedBucket !== lastBucket;
        return ch !== lastCh && diffBucket && (counts.get(ch) || 0) < 2;
      });
      if (pickIdx < 0) {
        pickIdx = remaining.findIndex((it) => {
          const ch = it.authorId || it.author || it.videoId;
          return ch !== lastCh && (counts.get(ch) || 0) < 2;
        });
      }
      if (pickIdx < 0) {
        pickIdx = remaining.findIndex((it) => (it.authorId || it.author || it.videoId) !== lastCh);
      }
      if (pickIdx < 0) pickIdx = 0;
      const [picked] = remaining.splice(pickIdx, 1);
      const chKey = picked.authorId || picked.author || picked.videoId;
      counts.set(chKey, (counts.get(chKey) || 0) + 1);
      result.push(picked);
    }
    return result;
  }

  function allocateSmartFeed(rawItems, category = 'home', tastes = null) {
    const working = dedupeItems((Array.isArray(rawItems) ? rawItems : []).filter(it => it && !isCommercialSpam(it) &&
      !(prefs.hideShorts && it.isShort) && !(prefs.hideLive && category === 'home' && it.isLive)));
    if (!working.length) return [];

    if (category === 'live') {
      const liveOnly = working
        .filter((it) => it.isLive)
        .map((it, i) => ({ it, i, s: scoreFeedItem(it, 'live', tastes) }))
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .map((x) => x.it);
      return diversifyByChannel(liveOnly);
    }

    const validVod = working.filter((it) => !it.isLive && it.lengthSeconds > 0);
    const vodPool = validVod.length >= 4
      ? validVod
      : working.filter((it) => !it.isLive);
    const livePool = working.filter((it) => it.isLive);

    const sortWithScore = (arr) => arr
      .map((it, i) => ({ it, i, s: scoreFeedItem(it, category, tastes) }))
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((x) => x.it);

    const vodOrdered = diversifyByChannel(sortWithScore(vodPool));
    const liveOrdered = diversifyByChannel(sortWithScore(livePool));

    if (!vodOrdered.length) return liveOrdered;
    if (!liveOrdered.length) return vodOrdered;

    // Limit livestream presence to ~10% on Home (1 in ~10) and optional max 1 on other non-live categories.
    let maxLive = 0;
    if (category === 'home') {
      if (vodOrdered.length >= 9) maxLive = Math.max(1, Math.floor((vodOrdered.length / 9)));
      else if (vodOrdered.length >= 6) maxLive = 1;
    } else if (vodOrdered.length >= 9) {
      maxLive = 1;
    }
    const chosenLive = liveOrdered.slice(0, maxLive);
    if (!chosenLive.length) return vodOrdered;

    const mixed = [...vodOrdered];
    chosenLive.forEach((liveItem, idx) => {
      // Insert livestreams no earlier than slot 6, spaced ~10 apart, never adjacent to another livestream.
      let targetIdx = Math.min(mixed.length, 6 + idx * 10);
      while (targetIdx < mixed.length && (mixed[targetIdx]?.isLive || mixed[targetIdx - 1]?.isLive)) {
        targetIdx++;
      }
      if (!mixed[targetIdx - 1]?.isLive && !mixed[targetIdx]?.isLive) {
        mixed.splice(targetIdx, 0, liveItem);
      }
    });
    return mixed;
  }

  window.ThoTubeFeedEngine = {
    normalizeItem,
    isCommercialSpam,
    allocateSmartFeed
  };

  const CATEGORY_PARAMS = {
    home: ['trending', { region: 'VN' }],
    music: ['trending', { region: 'VN', type: 'Music' }],
    live: ['search', { q: 'trực tiếp việt nam', features: 'live' }],
    karaoke: ['search', { q: 'karaoke beat chuẩn' }],
    nhactre: ['search', { q: 'nhạc trẻ mới nhất' }],
    bolero: ['search', { q: 'bolero trữ tình' }]
  };

  function updateNav(category) {
    const shortcut = prefs.karaokeTab ? 'karaoke' : 'live';
    const tab = category === shortcut ? category : 'home';
    document.querySelectorAll('.nav-item[data-tab]').forEach((item) => {
      const active = item.dataset.tab === tab;
      item.classList.toggle('active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    document.querySelectorAll('.chip').forEach((chip) => {
      const active = chip.dataset.cat === category;
      chip.classList.toggle('active', active);
      if (active) {
        const bar = els.chipsBar;
        const dx = chip.getBoundingClientRect().left - bar.getBoundingClientRect().left;
        if (dx < 0 || dx + chip.offsetWidth > bar.clientWidth)
          bar.scrollLeft += dx - (bar.clientWidth - chip.offsetWidth) / 2;
      }
      chip.setAttribute('aria-pressed', String(active));
    });
  }

  // Home has no upstream cursor. Extend it with bounded, deduplicated recommendations.
  const moreTopics = ['du lịch và ẩm thực Việt Nam', 'hài Việt Nam mới nhất', 'âm nhạc Việt Nam mới nhất'];
  const homeExtra = [];
  let topicIndex = 0, loadingMore = false;
  function canExtendHome() {
    return feedView === 'home' && topicIndex < moreTopics.length && navigator.onLine !== false;
  }

  async function loadMoreCards() {
    const signal = feedAbortCtrl?.signal;
    if (!signal || signal.aborted || loadingMore || displayedView !== feedView ||
        els.feedSection.hasAttribute('aria-busy') || state.inAppFullscreen) return;
    if (renderedCount >= state.feedItems.length && canExtendHome()) {
      loadingMore = true;
      els.loadMoreBtn.disabled = true;
      els.loadMoreBtn.textContent = 'Đang tải…';
      try {
        const raw = await apiGet('search', { q: moreTopics[topicIndex] }, signal);
        if (signal.aborted) return;
        const seen = new Set(state.feedItems.map(it => it.videoId));
        const extra = allocateSmartFeed(raw.map(normalizeItem), 'home', readLocalWatchPrefs())
          .filter(it => !seen.has(it.videoId) && !it.isLive);
        topicIndex++;
        homeExtra.push(...extra);
        if (state.feedItems === FALLBACK_FEED) state.feedItems = [...state.feedItems];
        state.feedItems.push(...extra);
      } catch (_) {
        if (!signal.aborted) showToast('Chưa tải được video mới. Bấm Tải thêm để thử lại.');
        return;
      } finally {
        if (!signal.aborted) resetMoreButton();
      }
    }
    state.visibleCount = Math.max(state.visibleCount, renderedCount + 12);
    renderVideoFeed();
  }

  function resetMoreButton() {
    loadingMore = false;
    els.loadMoreBtn.disabled = false;
    els.loadMoreBtn.textContent = 'Tải thêm video';
  }

  function beginFeed(view) {
    resetMoreButton();
    feedAbortCtrl?.abort();
    if (viewPositions.size >= 40 && !viewPositions.has(displayedView)) viewPositions.delete(viewPositions.keys().next().value);
    viewPositions.set(displayedView, {
      scroll: state.currentVideo && !state.isMinimized ? state.savedScrollY : els.mainContent.scrollTop,
      count: Math.max(12, renderedCount)
    });
    feedView = view;
    state.visibleCount = viewPositions.get(view)?.count || 12;
    feedAbortCtrl = new AbortController();
    els.feedSection.setAttribute('aria-busy', 'true');
    return feedAbortCtrl.signal;
  }

  let retryFeed = false;
  function finishFeed(signal, items, message = '', retry = false) {
    if ((signal && signal.aborted) || signal !== feedAbortCtrl?.signal) return;
    retryFeed = retry || navigator.onLine === false;
    if (feedView === 'home' && homeExtra.length) {
      const seen = new Set(items.map(it => it.videoId));
      items = items.concat(homeExtra.filter(it => !seen.has(it.videoId)));
    }
    if (feedView === 'home' && prefs.hideLive) items = items.filter(it => !it.isLive);
    state.feedItems = items;
    displayedView = feedView;
    els.feedStatus.textContent = message;
    els.feedStatus.classList.toggle('hidden', !message);
    els.feedSection.removeAttribute('aria-busy');
    renderVideoFeed();
    const scroll = viewPositions.get(feedView)?.scroll || 0;
    if (state.currentVideo && !state.isMinimized) state.savedScrollY = scroll;
    else els.mainContent.scrollTop = scroll;
  }

  async function loadFeed(category) {
    if (!Object.hasOwn(CATEGORY_PARAMS, category)) category = 'home';
    state.category = category;
    if (state.dualOpen && category !== feedView) els.closeDualPaneBtn.click();
    const signal = beginFeed(category);
    updateNav(category);
    if (!state.feedItems.length && category === 'home') {
      state.feedItems = prefs.hideLive ? FALLBACK_FEED.filter(it => !it.isLive) : FALLBACK_FEED;
      renderVideoFeed();
    }
    const [action, params] = CATEGORY_PARAMS[category];
    const cached = apiCache.get(state.workerUrl + '|' + new URLSearchParams({ action, ...params }));
    let preview = null;
    const previewFeed = (pool) => {
      if (preview || signal.aborted) return;
      const items = allocateSmartFeed(pool, category, readLocalWatchPrefs());
      if (!items.length) return;
      finishFeed(signal, items);
      preview = state.feedItems;
    };
    if (cached && Date.now() - cached.time >= API_CACHE_MS) {
      previewFeed(cached.items.map(normalizeItem).filter(Boolean));
    }
    const supplement = async (queries, pool) => {
      const results = await Promise.allSettled(queries.map(async ([bucket, a, p]) => {
        const data = await apiGet(a, p, signal);
        const batch = data.map(normalizeItem).filter(Boolean).map(it => ({ ...it, _feedBucket: bucket }));
        if (batch.length && !signal.aborted) {
          if (!preview) previewFeed(pool.concat(batch));
          else if (preview.length < state.visibleCount && state.feedItems === preview) {
            const seen = new Set(preview.map(item => item.videoId));
            const extra = allocateSmartFeed(batch, category, readLocalWatchPrefs()).filter(item => !seen.has(item.videoId));
            preview.push(...extra.slice(0, state.visibleCount - preview.length));
            renderVideoFeed();
          }
        }
        return batch;
      }));
      return results.map(result => result.status === 'fulfilled' ? result.value : []);
    };
    try {
      const raw = await apiGet(action, params, signal);
      let pool = raw.map(normalizeItem).filter(Boolean);
      const validVodCount = pool.filter((it) => !it.isLive && it.lengthSeconds > 0).length;

      // Supplement Home / Music when upstream trending lacks verified VODs (e.g. returns 0s/live clips).
      if (category === 'home') {
        if (!raw.catalog && validVodCount < 8) {
          const extraQueries = [
            ['mv', 'search', { q: 'mv ca nhạc việt nam mới nhất' }],
            ['ent', 'search', { q: 'chương trình giải trí hài việt nam' }],
            ['bolero', 'search', { q: 'bolero trữ tình chọn lọc' }],
            ['live', 'search', { q: 'trực tiếp giải trí việt nam', features: 'live' }]
          ];
          if (validVodCount >= 2) previewFeed(pool);
          const buckets = await supplement(extraQueries, pool);
          if (signal.aborted) return;
          const maxLen = Math.max(0, ...buckets.map((b) => b.length));
          for (let i = 0; i < maxLen; i++) {
            for (const b of buckets) {
              if (b[i]) pool.push(b[i]);
            }
          }
        }
        // Guarantee regular non-live VODs lead Home even if all upstream endpoints return only livestreams.
        const vodCount = pool.filter((it) => !it.isLive && it.lengthSeconds > 0).length;
        if (vodCount < 2) {
          pool.push(...FALLBACK_FEED.filter((it) => !it.isLive));
        }
      } else if (!raw.catalog && category === 'music' && validVodCount < 6) {
        const extraQueries = [
          ['mv', 'search', { q: 'mv ca nhạc việt nam hay nhất' }],
          ['acoustic', 'search', { q: 'nhạc trẻ acoustic việt nam' }]
        ];
        if (validVodCount >= 2) previewFeed(pool);
        const buckets = await supplement(extraQueries, pool);
        if (signal.aborted) return;
        pool.push(...buckets.flat());
      }

      const items = allocateSmartFeed(pool, category, readLocalWatchPrefs());
      if (raw.catalog) items.forEach(it => { it.catalog = true; });
      if (signal.aborted) return;
      // Keep cards under the user's finger stable while slow supplemental sources finish.
      if (preview && state.feedItems === preview && (!cached || els.mainContent.scrollTop > 0)) {
        const seen = new Set(preview.map(item => item.videoId));
        preview.push(...items.filter(item => !seen.has(item.videoId)));
        renderVideoFeed();
        return;
      }
      if (items.length) return finishFeed(signal, items,
        raw.catalog ? 'Nguồn chính tạm gián đoạn. Đang dùng danh sách dự phòng.' : '', !!raw.catalog);
    } catch (_) {
      if (signal.aborted) return;
    }
    const fallback = category === 'live' ? FALLBACK_FEED.filter((item) => item.isLive) : FALLBACK_FEED;
    finishFeed(signal, fallback, 'Đang hiển thị gợi ý. Bạn có thể tìm kiếm hoặc dán link YouTube.', true);
  }

  const DEFAULT_SEARCH_SUGGESTIONS = [
    'karaoke nhạc sống',
    'nhạc trẻ remix',
    'bolero trữ tình',
    'trực tiếp giải trí',
    'nhạc thiếu nhi',
    'nhạc thư giãn không lời'
  ];
  const AVATAR_COLORS = ['#c026d3', '#dc2626', '#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#be123c'];

  function channelInitials(name) {
    const clean = String(name || 'TT').trim();
    if (!clean) return 'TT';
    const parts = clean.split(/\s+/).filter(Boolean);
    return (parts.length >= 2 ? parts[0][0] + parts[1][0] : clean.slice(0, 2)).toUpperCase();
  }

  function channelColor(name) {
    let hash = 0;
    const text = String(name || 'Tho Tube');
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  }

  function readSearchHistory() {
    try {
      const list = JSON.parse(readStorage('thotube_search_history'));
      if (Array.isArray(list)) {
        return list.filter((it) => it && typeof it.q === 'string' && it.q.trim()).slice(0, 12);
      }
    } catch (_) {}
    return [];
  }

  function saveSearchHistory(q, videoId = '') {
    const clean = String(q || '').trim().slice(0, 200);
    if (!clean || extractYouTubeId(clean)) return;
    const prev = readSearchHistory().filter((it) => it.q.toLowerCase() !== clean.toLowerCase());
    const next = [{ q: clean, videoId: VIDEO_ID.test(videoId) ? videoId : '' }, ...prev].slice(0, 12);
    writeStorage('thotube_search_history', JSON.stringify(next));
  }

  function renderSearchSuggestions(filterText = '') {
    const box = els.searchSuggestions;
    if (!box) return;
    box.replaceChildren();
    const raw = String(filterText || '').trim();
    const directId = extractYouTubeId(raw);
    if (directId) {
      const directBtn = document.createElement('button');
      directBtn.type = 'button';
      directBtn.className = 'search-direct-link';
      directBtn.innerHTML = '<span>▶ Phát ngay video từ link YouTube</span><span>Mở</span>';
      directBtn.onclick = () => {
        closeSearchMode();
        playYouTubeVideo({ videoId: directId, title: 'Video YouTube (' + directId + ')', author: 'Link trực tiếp', isLive: false });
      };
      box.append(directBtn);
    }

    const lower = raw.toLowerCase();
    const history = readSearchHistory();
    const rows = [];
    for (const entry of history) {
      if (!lower || entry.q.toLowerCase().includes(lower)) rows.push({ ...entry, isHistory: true });
    }
    for (const sug of DEFAULT_SEARCH_SUGGESTIONS) {
      if (rows.length >= 10) break;
      if ((!lower || sug.toLowerCase().includes(lower)) && !rows.some((r) => r.q.toLowerCase() === sug)) {
        rows.push({ q: sug, videoId: '', isHistory: false });
      }
    }

    for (const entry of rows.slice(0, 10)) {
      const row = document.createElement('div');
      row.className = 'search-row';

      const icon = document.createElement('span');
      icon.className = 'search-row-icon';
      icon.innerHTML = entry.isHistory
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'search-row-main';
      mainBtn.textContent = entry.q;
      mainBtn.onclick = () => {
        els.searchInput.value = entry.q;
        searchVideos(entry.q);
        els.searchInput.blur();
      };

      row.append(icon, mainBtn);
      if (entry.videoId && VIDEO_ID.test(entry.videoId)) {
        const thumb = document.createElement('img');
        thumb.className = 'search-row-thumb';
        thumb.alt = '';
        thumb.loading = 'lazy';
        thumb.src = 'https://i.ytimg.com/vi/' + entry.videoId + '/mqdefault.jpg';
        row.append(thumb);
      }

      const fillBtn = document.createElement('button');
      fillBtn.type = 'button';
      fillBtn.className = 'search-row-fill';
      fillBtn.setAttribute('aria-label', 'Điền vào ô tìm kiếm');
      fillBtn.textContent = '↖';
      fillBtn.onclick = () => {
        els.searchInput.value = entry.q;
        els.searchInput.focus();
        renderSearchSuggestions(entry.q);
      };
      row.append(fillBtn);
      box.append(row);
    }
  }

  function syncSearchTop() {
    if (!els.topBar) return;
    const bottom = Math.round(els.topBar.getBoundingClientRect().bottom);
    if (bottom > 0) document.documentElement.style.setProperty('--search-top', `${bottom}px`);
  }

  function openSearchMode() {
    document.body.classList.add('search-mode');
    els.closeSearchBtn?.classList.remove('hidden');
    els.searchBarWrap.classList.remove('hidden');
    syncSearchTop();
    els.searchSuggestions.classList.remove('hidden');
    renderSearchSuggestions(els.searchInput.value);
    els.searchInput.focus();
  }

  function closeSearchMode(clearQuery = false) {
    document.body.classList.remove('search-mode');
    els.closeSearchBtn?.classList.add('hidden');
    els.searchBarWrap.classList.add('hidden');
    els.searchSuggestions.classList.add('hidden');
    if (clearQuery) els.searchInput.value = '';
  }

  async function searchVideos(query) {
    const q = String(query || '').trim().slice(0, 200);
    els.searchSuggestions.classList.add('hidden');
    if (!q) return loadFeed('home');
    const id = extractYouTubeId(q);
    if (id) {
      feedAbortCtrl?.abort();
      els.feedSection.removeAttribute('aria-busy');
      return playYouTubeVideo({ videoId: id, title: 'Video YouTube (' + id + ')', author: 'Link trực tiếp', isLive: false });
    }

    if (state.dualOpen) els.closeDualPaneBtn.click();
    const signal = beginFeed('search:' + q);
    updateNav('search');
    try {
      let early;
      const raw = await apiGet('search', { q }, signal, matches => {
        const list = dedupeItems(matches.map(normalizeItem));
        if (!list.length || signal.aborted) return;
        list.forEach(it=>{it.catalog=true;});
        finishFeed(signal,list,'Đang tìm thêm kết quả…');
        early = state.feedItems;
      });
      if (signal.aborted) return;
      const items = dedupeItems(raw.map(normalizeItem));
      if (early && early === state.feedItems) {
        const seen = new Set(early.map(v=>v.videoId));
        if (!raw.catalog) early.push(...items.filter(v=>!seen.has(v.videoId)));
        saveSearchHistory(q,early[0].videoId);
        retryFeed = !!raw.catalog;
        els.feedStatus.textContent = raw.catalog ? 'Kết quả từ kho dự phòng. Bạn cũng có thể dán liên kết YouTube.' : '';
        els.feedStatus.classList.toggle('hidden',!raw.catalog);
        renderVideoFeed();
        return;
      }
      if (raw.catalog) items.forEach(it => { it.catalog = true; });
      if (items.length) saveSearchHistory(q, items[0].videoId);
      if (raw.catalog) return finishFeed(signal, items, items.length
        ? 'Kết quả từ kho dự phòng. Bạn cũng có thể dán liên kết YouTube.'
        : 'Kho dự phòng chưa có bài này. Thử dán liên kết YouTube hoặc tìm lại sau.', true);
      finishFeed(signal, items, items.length ? '' : 'Không tìm thấy kết quả cho “' + q + '”.');
    } catch (_) {
      finishFeed(signal, [], 'Tạm chưa tải được tìm kiếm. Bạn vẫn có thể dán link YouTube.', true);
      if (!signal.aborted) {
        const retryCard = document.createElement('div');
        retryCard.className = 'feed-retry-card';
        const msg = document.createElement('span');
        msg.textContent = 'Nguồn tìm kiếm phản hồi chậm. Nhấn thử lại hoặc dán trực tiếp link YouTube vào ô tìm kiếm.';
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn-primary-sm';
        retryBtn.textContent = 'Thử tải lại';
        retryBtn.onclick = () => searchVideos(q);
        retryCard.append(msg, retryBtn);
        els.videoGrid.append(retryCard);
      }
    }
  }

  function extractYouTubeId(input) {
    const trimmed = (input || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
      const u = new URL(trimmed);
      if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return null;
      if (u.hostname === 'youtu.be') {
        const id = u.pathname.split('/')[1];
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
      if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(u.hostname)) {
        const v = u.searchParams.get('v');
        if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
        const m = u.pathname.match(/\/(?:live|shorts|embed)\/([A-Za-z0-9_-]{11})(?:\/|$)/);
        if (m) return m[1];
      }
    } catch (_) {}
    return null;
  }

  function isInPlaylist(videoId) {
    return state.playlist.some((p) => p.videoId === videoId);
  }

  function togglePlaylistItem(item) {
    if (!item || !VIDEO_ID.test(item.videoId)) return false;
    const idx = state.playlist.findIndex((p) => p.videoId === item.videoId);
    if (idx >= 0) {
      state.playlist.splice(idx, 1);
      savePlaylist();
      showToast('Đã bỏ khỏi danh sách phát');
      return false;
    }
    state.playlist.unshift({ videoId: item.videoId, title: item.title, author: item.author, isLive: !!item.isLive });
    savePlaylist();
    showToast('Đã lưu vào danh sách phát');
    return true;
  }

  function syncBookmarkButton(btn, saved) {
    if (!btn) return;
    btn.classList.toggle('is-saved', saved);
    btn.setAttribute('aria-pressed', String(saved));
    btn.setAttribute('aria-label', saved ? 'Bỏ lưu khỏi danh sách' : 'Lưu vào danh sách');
    btn.innerHTML = saved
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
  }

  function openCardActionMenu(item, saveBtn) {
    const ytUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`;
    const saved = isInPlaylist(item.videoId);
    openSubModal(item.title, `
      <div class="card-menu-list">
        <button id="cmPlay" class="studio-action card-menu-btn" type="button">Phát ngay trong Tho Tube</button>
        <button id="cmDownload" class="studio-action card-menu-btn" type="button">Tải xuống / Download Center</button>
        <button id="cmSave" class="studio-action card-menu-btn" type="button">${saved ? 'Bỏ lưu khỏi Danh sách phát' : 'Lưu vào Danh sách phát'}</button>
        <button id="cmShare" class="studio-action card-menu-btn" type="button">Chia sẻ liên kết</button>
        <button id="cmCopy" class="studio-action card-menu-btn" type="button">Sao chép liên kết YouTube</button>
        <a id="cmOpenYt" class="studio-action approved-link card-menu-btn" href="${ytUrl}" target="_blank" rel="noopener noreferrer">Mở video trên YouTube</a>
      </div>
    `, () => {
      $('cmPlay').onclick = () => {
        els.subModal.classList.add('hidden');
        playYouTubeVideo(item);
      };
      $('cmDownload').onclick = () => openDownloadCenter(item);
      $('cmSave').onclick = () => {
        const nowSaved = togglePlaylistItem(item);
        syncBookmarkButton(saveBtn, nowSaved);
        els.subModal.classList.add('hidden');
      };
      $('cmShare').onclick = async () => {
        try {
          if (navigator.share) {
            await navigator.share({ title: item.title, url: ytUrl });
          } else {
            await navigator.clipboard.writeText(ytUrl);
            showToast('Đã sao chép liên kết để chia sẻ');
          }
        } catch (_) {}
        els.subModal.classList.add('hidden');
      };
      $('cmCopy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(ytUrl);
          showToast('Đã sao chép liên kết YouTube');
        } catch (_) {
          showToast(ytUrl);
        }
        els.subModal.classList.add('hidden');
      };
    });
  }

  let preferWorkerUntil = 0;
  const videoMetaCache = new Map();
  const pendingVideoMeta = new Map();
  const enrichQueue = [];
  let enrichActive = 0;

  let metaController = new AbortController();
  function fetchSingleVideoMeta(videoId) {
    const { signal } = metaController;
    if (!VIDEO_ID.test(videoId)) return Promise.resolve(null);
    const cached = videoMetaCache.get(videoId);
    if (cached && Date.now() - cached.time < cached.ttl) return Promise.resolve(cached.data);
    if (pendingVideoMeta.has(videoId)) return pendingVideoMeta.get(videoId);

    const p = (async () => {
      const sameOrigin = !state.workerUrl && location.protocol === 'https:' && (activatedBuild || location.hostname.endsWith('.workers.dev'))
        ? `${location.origin}/api/feed?action=video&id=${encodeURIComponent(videoId)}`
        : '';
      const worker = state.workerUrl ? `${state.workerUrl}?action=video&id=${encodeURIComponent(videoId)}` : '';
      const inv = `${state.apiInstances[0] || DEFAULT_INVIDIOUS_POOL[0]}/api/v1/videos/${encodeURIComponent(videoId)}?hl=vi`;
      const sources = (Date.now() >= preferWorkerUntil
        ? [worker, inv, sameOrigin] : [worker, sameOrigin, inv]).filter(Boolean);
      let reserve = null;
      const remember = (data,ttl) => {
        if (videoMetaCache.size >= 300) videoMetaCache.delete(videoMetaCache.keys().next().value);
        videoMetaCache.set(videoId,{time:Date.now(),data,ttl});
        return data;
      };
      for (const src of sources) {
        if (signal.aborted || navigator.onLine === false) return null;
        try {
          const raw = await fetchJsonWithTimeout(src, 3000, signal);
          if (raw?.videoId !== videoId) continue;
          const norm = normalizeItem(raw);
          if (norm) {
            if (raw.catalog && Date.now() >= preferWorkerUntil) { reserve = norm; continue; }
            if (src === inv) preferWorkerUntil = 0;
            return remember(norm,API_CACHE_MS);
          }
        } catch (err) {
          if (signal.aborted || err.name === 'NotAllowedError') return null;
          if (src === inv) preferWorkerUntil = Date.now() + 30000;
        }
      }
      return reserve && !signal.aborted ? remember(reserve,30000) : null;
    })().finally(() => {
      if (pendingVideoMeta.get(videoId) === p) pendingVideoMeta.delete(videoId);
    });

    pendingVideoMeta.set(videoId, p);
    return p;
  }

  function applyEnrichedMetaToCard(card, item, enriched) {
    if (!card.isConnected || !enriched) return;
    const nextLive = enriched.isLive || item.isLive;
    const nextConcurrent = nextLive ? (enriched.concurrentViewers || item.concurrentViewers || 0) : 0;
    const nextViewCount = enriched.viewCount || item.viewCount;
    Object.assign(item, {
      viewCount: nextViewCount,
      concurrentViewers: nextConcurrent,
      isLive: nextLive,
      viewText: formatViews({ viewCount: nextViewCount, concurrentViewers: nextConcurrent, viewText: enriched.viewText || item.viewText }, nextLive),
      publishedText: enriched.publishedText || item.publishedText,
      authorId: enriched.authorId || item.authorId,
      authorAvatar: enriched.authorAvatar || item.authorAvatar,
      channelHandle: enriched.channelHandle || item.channelHandle,
      lengthSeconds: enriched.lengthSeconds || item.lengthSeconds
    });
    const thumb = card.querySelector('.thumb-wrap');
    const duration = nextLive ? 'TRỰC TIẾP' : formatDuration(item.lengthSeconds);
    if (duration && thumb) {
      const badge = thumb.querySelector('.badge-live,.badge-duration') || document.createElement('span');
      badge.className = nextLive ? 'badge-live' : 'badge-duration';
      badge.textContent = duration;
      if (!badge.parentNode) thumb.append(badge);
    }
    const statsEl = card.querySelector('.video-card-stats');
    if (statsEl) {
      const statsParts = [item.isReplay ? 'Phát lại' : '', item.viewText, item.publishedText].filter(Boolean);
      statsEl.textContent = statsParts.join(' · ');
      statsEl.classList.toggle('hidden', !statsParts.length);
    }
    const avatarWrap = card.querySelector('.channel-avatar-wrap');
    if (avatarWrap) paintAvatar(avatarWrap,item);
  }

  function drainEnrichQueue() {
    if (document.hidden || navigator.onLine === false) return;
    while (enrichActive < (navigator.connection?.saveData ? 1 : 2) && enrichQueue.length) {
      const { card, item } = enrichQueue.shift();
      if (!card.isConnected) continue;
      metaObserver?.unobserve(card);
      enrichActive += 1;
      fetchSingleVideoMeta(item.videoId)
        .then((enriched) => applyEnrichedMetaToCard(card, item, enriched))
        .catch(() => {})
        .finally(() => {
          enrichActive -= 1;
          drainEnrichQueue();
        });
    }
  }

  const metaObserver = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const card = entry.target;
          const queued = enrichQueue.findIndex(task => task.card === card);
          if (!entry.isIntersecting) {
            if (queued >= 0) enrichQueue.splice(queued, 1);
            continue;
          }
          if (queued >= 0) continue;
          const item = card._thoItem;
          if (!item || FALLBACK_FEED.some((f) => f.videoId === item.videoId)) continue;
          if (!item.viewCount || (!item.publishedText && !item.isLive) || !item.authorAvatar) {
            enrichQueue.push({ card, item });
            drainEnrichQueue();
          }
        }
      }, { root: els.mainContent, rootMargin: '180px 0px' })
    : null;

  function paintAvatar(wrap,item,eager=false) {
    const url=safeAvatarUrl(item) || resolveChannelAvatar({authorId:item.authorId});
    if (!url || wrap.dataset.source===url) return;
    wrap.dataset.source=url;
    const img=new Image(38,38);
    img.alt='';
    img.className='channel-avatar-img';
    img.loading=eager?'eager':'lazy';
    img.decoding='async';
    img.referrerPolicy='no-referrer';
    let retries=0;
    img.onerror=()=>{
      if (wrap.dataset.source!==url) return;
      if (retries++===0 && navigator.onLine!==false) {
        setTimeout(()=>{ if (img.isConnected && wrap.dataset.source===url) img.src=url; },1200);
        return;
      }
      img.remove();
      delete wrap.dataset.source;
      if (navigator.onLine===false) return;
      if (item.authorAvatar===url) item.authorAvatar='';
      if (avatarCache.get(item.authorId)===url) {
        avatarCache.delete(item.authorId);
        persistAvatarCache();
      }
    };
    wrap.querySelector('img')?.remove();
    wrap.append(img);
    img.src=url;
  }

  const communityCache=new Map();
  async function communityPage(endpoint,cursor,signal) {
    const url=new URL('/api/v1/'+endpoint,DEFAULT_INVIDIOUS_POOL[0]);
    url.searchParams.set('hl','vi');
    if (cursor) url.searchParams.set('continuation',cursor);
    const cached=communityCache.get(url.href);
    if (cached && Date.now()-cached.at<120000) return cached.data;
    const data=await fetchJsonWithTimeout(url.href,8500,signal);
    if (!Array.isArray(data?.comments) && !Array.isArray(data?.videos)) throw new Error('Invalid list');
    if (!cursor) {
      if (communityCache.size>=6) communityCache.delete(communityCache.keys().next().value);
      communityCache.set(url.href,{at:Date.now(),data});
    }
    return data;
  }

  function openCommunity(item,channel=false) {
    if (!item || !VIDEO_ID.test(item.videoId)) return;
    const origin=document.activeElement;
    openSubModal(channel?'Video của kênh':'Bình luận',
      '<section class="community"><div class="community-name"></div><button type="button" class="community-link"></button><div class="community-list"></div></section>',()=>{
      const ctrl=new AbortController();
      const {signal}=ctrl;
      const root=els.subModalBody.querySelector('.community');
      const list=root.querySelector('.community-list');
      els.subModal.querySelector('.sub-sheet').scrollTop=0;
      const link=root.querySelector('.community-link');
      const channelId=/^UC[\w-]{22}$/;
      let id=item.authorId;
      root.querySelector('.community-name').textContent=channel?item.author:item.title;
      link.textContent=channel?'Mở trên YouTube ↗':'Viết bình luận trên YouTube ↗';
      link.onclick=e=>{
        if (!e.isTrusted) return;
        const path=channel && channelId.test(id)?'channel/'+id+'/videos':'watch?v='+item.videoId+(channel?'':'#comments');
        window.open('https://www.youtube.com/'+path,'_blank','noopener,noreferrer');
      };
      els.subModalBody.scrollTop=0;
      $('closeSubModalBtn').focus({preventScroll:true});
      function add(parent,tag,text,cls='') {
        const el=document.createElement(tag);
        if (tag==='button') el.type='button';
        el.className=cls;
        el.textContent=text;
        parent.append(el);
        return el;
      }
      const interrupted=new Set();
      function resumeThreads() {
        if (document.hidden || navigator.onLine===false || signal.aborted) return;
        for (const retry of [...interrupted]) retry();
      }
      window.addEventListener('online',resumeThreads,{signal});
      document.addEventListener('visibilitychange',resumeThreads,{signal});
      function thread(parent,replyToken='') {
        let cursor=replyToken;
        const seen=new Set();
        const status=add(parent,'div','','community-status');
        status.setAttribute('role','status');
        const more=add(parent,'button','Tải thêm','community-more');
        async function load() {
          if (more.disabled || signal.aborted || parent.hidden) return;
          interrupted.delete(load);
          const startedOffline=navigator.onLine===false;
          more.disabled=true;
          more.textContent='Đang tải…';
          status.textContent='';
          try {
            if (channel && !channelId.test(id)) {
              const meta=await fetchSingleVideoMeta(item.videoId);
              if (signal.aborted) return;
              id=meta?.authorId;
              if (!channelId.test(id)) throw new Error('Missing channel');
              item.authorId=id;
            }
            const data=await communityPage(channel?'channels/'+id+'/videos':'comments/'+item.videoId,cursor,signal);
            if (signal.aborted) return;
            if (data.videoId && data.videoId!==item.videoId) throw new Error('Mismatch');
            const rows=channel?data.videos:data.comments;
            if (!Array.isArray(rows)) throw new Error('Missing rows');
            const block=document.createDocumentFragment();
            for (const row of rows.slice(0,100)) {
              if (channel) {
                const video=normalizeItem(row);
                if (!video || seen.has(video.videoId)) continue;
                seen.add(video.videoId);
                const btn=add(block,'button','','community-video');
                const thumb=add(btn,'img','');
                thumb.alt=''; thumb.loading=seen.size<=4?'eager':'lazy'; thumb.referrerPolicy='no-referrer';
                thumb.src='https://i.ytimg.com/vi/'+video.videoId+'/mqdefault.jpg';
                add(btn,'span',video.title);
                btn.onclick=()=>{closeSubModal();playYouTubeVideo(video);};
                continue;
              }
              if (typeof row?.content!=='string' || !row.content.trim() || isCommercialSpam({title:row.content})) continue;
              const key=row.commentId || row.author+' '+row.content;
              if (seen.has(key)) continue;
              seen.add(key);
              const article=add(block,'article','');
              add(article,'b',String(row.author || 'Người xem').slice(0,120));
              add(article,'p',row.content.slice(0,5000));
              const replies=row.replies;
              if (!replyToken && typeof replies?.continuation==='string' && replies.continuation && replies.continuation.length<6000) {
                const toggle=add(article,'button','Xem phản hồi','community-replies');
                const nested=add(article,'div','','community-nested');
                nested.hidden=true;
                toggle.setAttribute('aria-expanded','false');
                toggle.onclick=()=>{
                  nested.hidden=!nested.hidden;
                  toggle.setAttribute('aria-expanded',String(!nested.hidden));
                  toggle.textContent=nested.hidden?'Xem phản hồi':'Thu gọn';
                  if (!nested.childNodes.length) thread(nested,replies.continuation);
                  else if (!nested.hidden) resumeThreads();
                };
              }
            }
            parent.insertBefore(block,status);
            const next=data.continuation;
            more.hidden=!(typeof next==='string' && next && next!==cursor && next.length<6000);
            cursor=more.hidden?'':next;
            more.textContent='Tải thêm';
            if (!seen.size) status.textContent=channel?'Chưa có video để hiển thị.':'Chưa có bình luận để hiển thị.';
          } catch (err) {
            if (signal.aborted) return;
            status.textContent=navigator.onLine===false?'Đang ngoại tuyến.':err.status===429?'Nguồn đang giới hạn lượt xem. Vui lòng thử lại sau.':'Chưa tải được nội dung. Bạn có thể mở trên YouTube.';
            more.textContent='Thử lại';
            if (!err.status && (startedOffline || navigator.onLine===false || err.name==='TypeError' || err.name==='TimeoutError')) {
              interrupted.add(load);
              if (startedOffline && navigator.onLine!==false) queueMicrotask(resumeThreads);
            }
          } finally { more.disabled=false; }
        }
        more.onclick=load;
        load();
      }
      thread(list);
      return ()=>{
        ctrl.abort();
        const target=state.inAppFullscreen ? els.exitFullscreenBtn : origin;
        if (target?.isConnected) target.focus({preventScroll:true});
      };
    });
  }

  function renderVideoFeed() {
    if (renderedFeed !== state.feedItems || renderedCount > state.visibleCount) {
      metaController.abort();
      metaController = new AbortController();
      pendingVideoMeta.clear();
      metaObserver?.disconnect();
      enrichQueue.length = 0;
      els.videoGrid.replaceChildren();
      renderedFeed = state.feedItems;
      renderedCount = 0;
    }
    const fragment = document.createDocumentFragment();
    for (const item of state.feedItems.slice(renderedCount, state.visibleCount)) {
      const card = document.createElement('article');
      card.className = 'video-card';
      card.innerHTML = `
        <div class="thumb-wrap" role="button" tabindex="0" aria-label="">
          <img alt="" width="480" height="270" />
        </div>
        <div class="video-card-body">
          <h3 class="video-card-title"></h3>
          <div class="video-card-footer">
            <span class="channel-avatar-wrap">
              <span class="channel-avatar" aria-hidden="true"></span>
            </span>
            <div class="video-card-channel-meta">
              <div class="video-card-channel"></div>
              <div class="video-card-stats"></div>
            </div>
            <div class="video-card-actions">
              <button class="vc-act-btn vc-like" type="button" aria-label="Thích trên YouTube" title="Mở YouTube để Thích">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v12M15 5.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88z"/></svg>
              </button>
              <button class="vc-act-btn vc-comment" type="button" aria-label="Bình luận" title="Bình luận">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
              </button>
              <button class="vc-act-btn vc-save" type="button"></button>
              <button class="vc-act-btn vc-more" type="button" aria-label="Thêm tùy chọn" title="Thêm tùy chọn">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="19" r="1.6"/></svg>
              </button>
            </div>
          </div>
        </div>
      `;
      const thumbWrap = card.querySelector('.thumb-wrap');
      thumbWrap.setAttribute('aria-label', 'Phát ' + item.title);
      const img = thumbWrap.querySelector('img');
      img.loading = renderedCount < 2 ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => { img.src = './icons/icon-192.png?v=2'; }, { once: true });
      img.src = 'https://i.ytimg.com/vi/' + item.videoId + '/hqdefault.jpg';
      const duration = item.isLive ? 'TRỰC TIẾP' : formatDuration(item.lengthSeconds);
      if (duration) {
        const badge = document.createElement('span');
        badge.className = item.isLive ? 'badge-live' : 'badge-duration';
        badge.textContent = duration;
        thumbWrap.append(badge);
      }

      const avatarWrap = card.querySelector('.channel-avatar-wrap');
      const fallbackAvatar = avatarWrap.querySelector('.channel-avatar');
      fallbackAvatar.textContent = channelInitials(item.author || item.title);
      fallbackAvatar.style.background = channelColor(item.author || item.videoId);
      paintAvatar(avatarWrap,item,renderedCount<3);

      const titleEl = card.querySelector('.video-card-title');
      titleEl.textContent = item.title;
      const channelText = item.channelHandle && item.author && !item.author.includes('@')
        ? `${item.author} (${item.channelHandle})`
        : (item.author || item.channelHandle || 'Tho Tube');
      card.querySelector('.video-card-channel').textContent = channelText;

      const statsEl = card.querySelector('.video-card-stats');
      const statsParts = [
        item.isReplay ? 'Phát lại' : '',
        item.viewText,
        item.publishedText
      ].filter(Boolean);
      statsEl.textContent = statsParts.join(' · ');
      statsEl.classList.toggle('hidden', !statsParts.length);

      const play = () => playYouTubeVideo(item);
      thumbWrap.onclick = play;
      thumbWrap.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); play(); } };
      titleEl.onclick = play;
      card.querySelector('.video-card-channel-meta').onclick = play;
      avatarWrap.setAttribute('role','button');
      avatarWrap.tabIndex=0;
      avatarWrap.retryAvatar=()=>paintAvatar(avatarWrap,item);
      avatarWrap.setAttribute('aria-label','Video của ' + (item.author || 'kênh'));
      avatarWrap.onclick = e => { e.stopPropagation(); openCommunity(item,true); };
      avatarWrap.onkeydown = e => {
        if (['Enter',' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); openCommunity(item,true); }
      };

      const ytUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`;
      card.querySelector('.vc-like').onclick = (e) => {
        e.stopPropagation();
        if (!e.isTrusted) return;
        window.open(ytUrl, '_blank', 'noopener,noreferrer');
        showToast('Mở trên YouTube để Thích video');
      };
      card.querySelector('.vc-comment').onclick = (e) => {
        e.stopPropagation();
        if (!e.isTrusted) return;
        if (item.isLive) {
          playYouTubeVideo(item);
          return;
        }
        openCommunity(item);
      };
      const saveBtn = card.querySelector('.vc-save');
      syncBookmarkButton(saveBtn, isInPlaylist(item.videoId));
      saveBtn.onclick = (e) => {
        e.stopPropagation();
        syncBookmarkButton(saveBtn, togglePlaylistItem(item));
      };
      card.querySelector('.vc-more').onclick = (e) => {
        e.stopPropagation();
        openCardActionMenu(item, saveBtn);
      };

      fragment.append(card);
      card._thoItem = item;
      if (!item.catalog && metaObserver && (!item.viewCount || (!item.publishedText && !item.isLive) || !item.authorAvatar)) {
        metaObserver.observe(card);
      }
      renderedCount += 1;
    }
    els.videoGrid.append(fragment);
    els.feedLoadMoreWrap.classList.toggle('hidden', renderedCount >= state.feedItems.length && !canExtendHome());
  }

  // ---- Video Player Lifecycle & Recovery ----
  function setBuffering(show) {
    els.playerBuffering.classList.toggle('hidden', !show);
  }

  function showPlayerError(msg, videoId) {
    diagnostics.record('player');
    cancelStallCheck();
    playingIntent=false;
    exitInAppFullscreen();
    setBuffering(false);
    els.playerErrorMsg.textContent = msg;
    els.retryPlayerBtn.classList.toggle('hidden', !videoId);
    els.openYtFallbackLink.classList.toggle('hidden', !videoId);
    els.openYtFallbackLink.href = videoId ? `https://m.youtube.com/watch?v=${encodeURIComponent(videoId)}` : 'https://m.youtube.com';
    els.playerErrorOverlay.classList.remove('hidden');
  }

  function clearPlayerOverlays() {
    setBuffering(false);
    els.playerErrorOverlay.classList.add('hidden');
  }

  function saveResumePosition(videoId, sec) {
    if (!videoId || state.currentVideo?.isLive) return;
    if (!Number.isFinite(sec) || sec < 5) return;
    try { localStorage.setItem(`thotube_resume_${videoId}`, String(Math.floor(sec))); } catch (_) {}
  }

  function getResumePosition(videoId) {
    if (!videoId || !prefs.resume) return 0;
    const value = Number(readStorage('thotube_resume_' + videoId));
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }

  let ytApiPromise;
  let ytPlayerReady = false;
  let ytRequest = 0;
  let ytIntent = null;
  let playbackWatchdog;
  let watchScroll = 0;

  function saveCurrentPosition() {
    if (state.playerMode !== 'yt' || !state.currentVideo || !ytPlayerReady) return;
    try {
      const videoId = state.currentVideo.videoId;
      if (state.ytPlayer.getPlayerState?.() === 0 && state.ytPlayer.getVideoData?.()?.video_id === videoId) {
        writeStorage('thotube_resume_' + videoId, null);
        return;
      }
      const active = state.ytPlayer.getVideoData?.()?.video_id;
      if (!active || active === videoId) saveResumePosition(videoId, state.ytPlayer.getCurrentTime());
    } catch (_) {}
  }

  function startResumeTracker() {
    if (!document.hidden && resumeTimer === null) resumeTimer = setInterval(saveCurrentPosition, 5000);
  }

  function stopResumeTracker() {
    clearInterval(resumeTimer);
    resumeTimer = null;
  }

  function syncMiniPlayback(playing) {
    els.miniPlayPauseBtn.innerHTML = playing
      ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
    els.miniPlayPauseBtn.setAttribute('aria-label', playing ? 'Tạm dừng' : 'Phát');
  }

  function ensureYtApiLoaded() {
    if (window.YT?.Player) return Promise.resolve();
    if (ytApiPromise) return ytApiPromise;

    ytApiPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const finish = (error) => {
        clearTimeout(timer);
        if (window.onYouTubeIframeAPIReady === onReady) delete window.onYouTubeIframeAPIReady;
        if (error) {
          script.remove();
          reject(error);
        } else {
          resolve();
        }
      };
      const onReady = () => finish();
      const fail = () => finish(new Error('Không tải được trình phát YouTube'));
      const timer = setTimeout(fail, 8000);
      window.onYouTubeIframeAPIReady = onReady;
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = fail;
      document.head.append(script);
    }).catch((error) => {
      ytApiPromise = null;
      throw error;
    });
    return ytApiPromise;
  }

  function queueYtIntent() {
    if (!ytIntent || !ytPlayerReady || state.playerMode !== 'yt') return;
    const player = state.ytPlayer;
    const { id, startSeconds, autoplay } = ytIntent;
    const options = { videoId: id, startSeconds };
    if (autoplay && !document.hidden) player.loadVideoById(options);
    else player.cueVideoById(options);
  }

  function isCurrentYtEvent(event) {
    if (state.playerMode !== 'yt' || !event?.target || event.target !== state.ytPlayer || !ytIntent) return false;
    const id = event.target.getVideoData?.()?.video_id;
    return !id || id === ytIntent.id;
  }

  async function mountYtPlayer(id, autoplay = true, recover = false) {
    const request = ++ytRequest;
    cancelStallCheck();
    playingIntent=recoveryTried=false;
    ytIntent = { id, startSeconds: state.currentVideo?.isLive ? 0 : getResumePosition(id), autoplay };
    clearPlayerOverlays();
    setBuffering(true);
    clearTimeout(playbackWatchdog);
    playbackWatchdog = setTimeout(() => {
      if (request === ytRequest && state.playerMode === 'yt') {
        showPlayerError('Trình phát chưa phản hồi. Hãy thử lại hoặc mở video trên YouTube.', id);
      }
    }, 12000);

    try {
      if (!window.YT?.Player) await ensureYtApiLoaded();
      if (request !== ytRequest || state.playerMode !== 'yt') return;
      if (recover && state.ytPlayer && !ytPlayerReady) {
        state.ytPlayer.destroy();
        state.ytPlayer = null;
      }
      if (state.ytPlayer) {
        queueYtIntent();
        return;
      }
      const initialIntent = ytIntent;
      const holder = document.createElement('div');
      els.ytPlayerMount.replaceChildren(holder);
      state.ytPlayer = new window.YT.Player(holder, {
        host: 'https://www.youtube.com',
        videoId: initialIntent.id,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 0, playsinline: 1, fs: 1, rel: 0, hl: 'vi', origin: location.origin, start: initialIntent.startSeconds },
        events: {
          onReady(event) {
            if (!event?.target || event.target !== state.ytPlayer) return;
            ytPlayerReady = true;
            const frame = event.target.getIframe?.();
            if (frame) {
              frame.title = 'Trình phát YouTube';
              frame.allowFullscreen = true;
            }
            if (state.playerMode !== 'yt') return;
            if (ytIntent !== initialIntent) queueYtIntent();
            else if (initialIntent.autoplay && !document.hidden) event.target.playVideo();
            else {
              clearTimeout(playbackWatchdog);
              clearPlayerOverlays();
            }
          },
          onStateChange(event) {
            if (!isCurrentYtEvent(event)) return;
            const st = event.data;
            diagnostics.record(({0:'ended',1:'play',2:'pause',3:'buffer'})[st]);
            if (st === 3) {
              checkStream();
              setBuffering(true);
              return;
            }
            if (![0, 1, 2, 5].includes(st)) return;
            cancelStallCheck();
            playingIntent=st===1;
            recoveryTried=false;
            clearTimeout(playbackWatchdog);
            clearPlayerOverlays();
            syncMiniPlayback(st === 1);
            if (st === 1) startResumeTracker();
            else {
              saveCurrentPosition();
              stopResumeTracker();
            }
            if (st === 0 && singQueue.length) {
              singNext();
              return;
            }
            if (st === 0 && state.playlist.some((p) => p.videoId === state.currentVideo?.videoId)) {
              playNextInPlaylist(true);
            }
            if (st === 1 || st === 5) {
              const rates = event.target.getAvailablePlaybackRates?.() || [];
              if (rates.includes(state.speed) && event.target.getPlaybackRate?.() !== state.speed) {
                event.target.setPlaybackRate(state.speed);
              }
            }
            const title = event.target.getVideoData?.()?.title;
            if (title && state.currentVideo.title.startsWith('Video YouTube')) {
              state.currentVideo.title = title;
              els.watchTitle.textContent = title;
              els.miniPlayerTitle.textContent = title;
            }
          },
          onAutoplayBlocked(event) {
            if (!isCurrentYtEvent(event)) return;
            clearTimeout(playbackWatchdog);
            clearPlayerOverlays();
            syncMiniPlayback(false);
          },
          onPlaybackRateChange(event) {
            if (!isCurrentYtEvent(event)) return;
            const rate = Number(event.data);
            if (Number.isFinite(rate) && rate > 0) {
              state.speed = rate;
              syncToolHighlights();
            }
          },
          onError(event) {
            if (!isCurrentYtEvent(event)) return;
            clearTimeout(playbackWatchdog);
            stopResumeTracker();
            syncMiniPlayback(false);
            diagnostics.record('youtube',event.data);
            const msg = [101, 150].includes(event.data)
              ? 'Chủ kênh không cho phép nhúng video này ngoài YouTube.'
              : 'Không thể phát video lúc này. Hãy thử lại hoặc mở trực tiếp trên YouTube.';
            showPlayerError(msg, ytIntent.id);
          }
        }
      });
    } catch (_) {
      if (request !== ytRequest || state.playerMode !== 'yt') return;
      clearTimeout(playbackWatchdog);
      showPlayerError('Không tải được trình phát YouTube. Hãy kiểm tra kết nối rồi thử lại.', id);
    }
  }

  function stopYouTube() {
    cancelStallCheck();
    playingIntent=false;
    ++ytRequest;
    ytIntent = null;
    clearTimeout(playbackWatchdog);
    stopResumeTracker();
    try { if (ytPlayerReady) state.ytPlayer.stopVideo(); } catch (_) {}
  }

  function setWatchLayout(minimized) {
    state.isMinimized = minimized;
    diagnostics.record(minimized?'mini':'normal');
    els.watchSection.classList.toggle('is-mini', minimized);
    els.miniPlayerBar.classList.toggle('hidden', !minimized);
    document.body.classList.toggle('has-mini-player', minimized);
    document.body.classList.toggle('watching', !minimized && !!state.currentVideo);
    els.collapsedLiveChatBar.classList.toggle('hidden', minimized || !state.liveChatCollapsed);
  }

  function setMediaMode(mode) {
    state.playerMode = mode;
    diagnostics.record(mode);
    $('localTools').classList.toggle('hidden',mode !== 'native');
    $('watchOfficial').classList.toggle('hidden',mode !== 'yt');
    if (mode !== 'yt') $('watchOfficial').removeAttribute('href');
    els.watchSection.dataset.mode = mode;
    els.ytPlayerMount.classList.toggle('hidden', mode !== 'yt');
    els.nativeVideoPlayer.classList.toggle('hidden', mode !== 'native' || state.audioOnly);
    els.watchPipBtn.classList.toggle('hidden', mode !== 'native' || state.audioOnly ||
      !(document.pictureInPictureEnabled || els.localPlayer.webkitSupportsPresentationMode?.('picture-in-picture')));
    els.playLocalBtn.classList.toggle('hidden', mode !== 'native');
    $('singBtn').textContent = mode === 'native' ? 'Thư viện' : 'Karaoke';
    els.watchSection.classList.toggle('hidden', mode === 'none');
    syncToolHighlights();
  }

  function syncToolHighlights() {
    const isNative = state.playerMode === 'native';
    $('localTools').querySelector('[data-tool="vocal"]').setAttribute('aria-pressed', String(isNative && state.vocalSuppress));
    $('localTools').querySelector('[data-tool="pitch"]').textContent = state.pitch ? 'Tông ' + (state.pitch > 0 ? '+' : '') + state.pitch : 'Tông';
    $('localTools').querySelector('[data-tool="speed"]').textContent = state.pitch || state.speed === 1 ? 'Tốc độ' : state.speed + '×';
    els.tilePitch?.classList.toggle('highlight', isNative && state.pitch !== 0);
    els.tileSpeed?.classList.toggle('highlight', state.playerMode !== 'none' && state.speed !== 1.0);
    els.tileEq?.classList.toggle('highlight', isNative && state.eqEnabled && (state.eqPreset !== 'Mặc định' || state.eqBands.some(Boolean)));
    els.tileVocal?.classList.toggle('highlight', isNative && state.vocalSuppress && Boolean(audioGraph.ctx));
  }

  function saveLocalPosition() {
    if (state.playerMode !== 'native' || !state.localFileKey) return;
    if (els.localPlayer.ended) {
      writeStorage(state.localFileKey, null);
      return;
    }
    const sec = els.localPlayer.currentTime;
    if (!Number.isFinite(sec) || sec < 3) return;
    try { localStorage.setItem(state.localFileKey, String(Math.floor(sec))); } catch (_) {}
  }

  function getLocalPosition(file) {
    if (!file) return 0;
    const key = `thotube_local_${file.name}_${file.size}`;
    state.localFileKey = key;
    if (!prefs.resume) return 0;
    const val = Number(readStorage(key));
    return Number.isFinite(val) && val > 3 ? val : 0;
  }

  let previousAudioType;
  function setMusicSession(enable) {
    try {
      const session = navigator.audioSession;
      if (!session) return;
      if (enable && previousAudioType === undefined) {
        previousAudioType = session.type || 'auto';
        session.type = 'playback';
      } else if (!enable && previousAudioType !== undefined) {
        session.type = previousAudioType;
        previousAudioType = undefined;
      }
    } catch (_) { previousAudioType = undefined; }
  }

  let streamTimer = 0, mediaGeneration = 0;
  function streamFailure() {
    clearTimeout(streamTimer);
    const el = els.localPlayer;
    if (!concerts.includes(state.activeNativeFile)) return;
    el.pause();
    setMusicSession(false);
    showPlayerError('Không tải được bản nhạc. Kiểm tra mạng, thử lại hoặc chọn bài khác.', null);
    els.retryPlayerBtn.classList.remove('hidden');
    if (state.isMinimized) showToast('Nhạc online bị gián đoạn. Mở trình phát để thử lại.');
  }
  function waitForStream() {
    if (!concerts.includes(state.activeNativeFile)) return;
    clearTimeout(streamTimer);
    const generation = mediaGeneration;
    streamTimer = setTimeout(() => {
      if (generation === mediaGeneration && els.localPlayer.readyState < 3) streamFailure();
    }, 12000);
  }

  function stopNativeVideo() {
    mediaGeneration++;
    clearTimeout(streamTimer);
    resetLoop();
    $('audioDeck').classList.add('hidden');
    els.localPlayer.controls = true;
    cancelAudioRecovery();
    saveLocalPosition();
    state.localFileKey = '';
    state.activeNativeBlob = null;
    state.activeNativeFile = null;
    try {
      els.localPlayer.pause();
      els.localPlayer.onloadedmetadata = null;
      els.localPlayer.removeAttribute('src');
      els.localPlayer.load();
    } catch (_) {}
    setMusicSession(false);
    state.audioOnly = false;
    els.watchSection.classList.remove('audio-only');
    if (state.activeMediaUrl) {
      try { if (state.activeMediaUrl.startsWith('blob:')) URL.revokeObjectURL(state.activeMediaUrl); } catch (_) {}
      state.activeMediaUrl = null;
    }
  }

  function enterWatch(item) {
    if (!history.state?.thotubeWatch) history.pushState({ thotubeWatch: true }, '');
    if (!state.currentVideo || state.isMinimized) state.savedScrollY = els.mainContent.scrollTop;
    state.currentVideo = item;
    watchScroll = 0;
    setWatchLayout(false);
    els.watchTitle.textContent = item.title;
    const online = state.playerMode === 'yt';
    els.watchLiveChatBtn.classList.toggle('hidden', !online || !item.isLive);
    const comments = $('watchComments');
    if (comments) {
      comments.classList.toggle('hidden',!online || !!item.isLive);
      comments.onclick = () => openCommunity(item);
    }
    const streaming = concerts.includes(state.activeNativeFile);
    els.watchDownloadBtn.classList.toggle('hidden', streaming);
    els.miniDownloadBtn.classList.toggle('hidden', streaming);
    els.watchSubline.textContent = streaming ? item.author + ' · Wikimedia Commons' : online ? 'YouTube · ' + (item.author || 'Video') : 'Tệp cá nhân · Không chèn quảng cáo';
    if (online) $('watchOfficial').href = 'https://www.youtube.com/watch?v=' + item.videoId;
    syncLocalQueue();
    els.miniPlayerTitle.textContent = item.title;
    els.miniPlayerSub.textContent = item.author || 'Tho Tube';
    els.mainContent.scrollTop = 0;
    syncMiniPlayback(false);
    if (matchMedia('(orientation: landscape) and (max-height: 600px)').matches) enterInAppFullscreen();
  }

  function playYouTubeVideo(item, { autoplay = true } = {}) {
    if (!item || typeof item.videoId !== 'string' || !VIDEO_ID.test(item.videoId)) return;
    const queued = singQueue.findIndex(v => v.videoId === item.videoId);
    if (queued >= 0) { singQueue.splice(queued, 1); renderQueue(); }
    ++localRequest;
    recordLocalWatchPref(item);
    if (state.playerMode === 'yt' && state.currentVideo?.videoId === item.videoId) {
      if (state.isMinimized) restorePlayer();
      return;
    }
    saveCurrentPosition();
    stopResumeTracker();
    stopNativeVideo();
    clearMediaSession();
    setMediaMode('yt');
    enterWatch({ ...item });
    els.playerStage.dataset.aspect = '16:9';
    els.miniPlayerThumb.src = 'https://i.ytimg.com/vi/' + item.videoId + '/mqdefault.jpg';
    if (item.isLive && !navigator.connection?.saveData) openLiveChat(item.videoId);
    else closeLiveChat();
    mountYtPlayer(item.videoId, autoplay);
  }

  // Local practice never changes the YouTube queue or loads a remote player.
  let loopStart = null, loopEnd = null;
  // Source credits and pinned file hashes are in activation/music.json.
  const concerts = [
    ["Air", "J. S. Bach", "/music/track1.mp3"],
    ["Bốn mùa · Mùa đông", "Antonio Vivaldi", "/music/track2.mp3"],
    ["Danse Bacchanale", "Camille Saint-Saëns", "/music/track3.mp3"],
    ["Suite số 1 · Chaconne", "Gustav Holst", "/music/track4.mp3"],
    ["Suite số 1 · Intermezzo", "Gustav Holst", "/music/track5.mp3"],
    ["Suite số 1 · March", "Gustav Holst", "/music/track6.mp3"]
  ].map(([title, author, stream], i) => Object.freeze({
    title, author, stream, fileName: 'commons-' + stream.split('/').pop(),
    ensemble: i < 2 ? 'Air Force Strings' : i === 2 ? 'US Air Force Band' : 'Heritage of America Band'
  }));

  function openConcerts() {
    openSubModal('Nhạc online', `
      <div class="concert-intro"><strong>Giai điệu cổ điển</strong>
        <p>6 bản miễn phí từ Wikimedia Commons. Chọn bài để nghe qua Wi-Fi hoặc 4G/5G.</p></div>
      <div id="concertList"></div>
      <p class="concert-note">Phát khi khóa màn hình tùy iOS. Không áp dụng cho YouTube.</p>`, () => {
      concerts.forEach((song, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'concert-track';
        button.setAttribute('aria-current', String(song === state.activeNativeFile));
        button.innerHTML = '<span class="concert-num"></span><span><strong></strong><small></small></span><span aria-hidden="true">▶</span>';
        button.firstElementChild.textContent = String(i+1).padStart(2, '0');
        button.querySelector('strong').textContent = song.title;
        button.querySelector('small').textContent = song.author + ' · ' + song.ensemble;
        button.onclick = () => {
          closeSubModal();
          if (state.activeNativeFile === song && !els.localPlayer.error) {
            if (state.isMinimized) restorePlayer();
            if (els.localPlayer.paused) playNative();
            return;
          }
          state.localQueue = concerts.slice();
          state.localQueueIndex = i;
          playLocalFile(song);
        };
        $('concertList').append(button);
      });
    });
  }

  let sessionFiles = [];
  const entryName = file => file?.title || file?.name?.replace(/\.[^.]+$/, '') || 'Tệp cá nhân';
  const localTime = value => fmtMediaDur(Math.floor(value)) || '0:00';

  function syncLoop() {
    const hasA = loopStart !== null;
    const active = loopEnd !== null;
    const button = $('practiceLoop');
    button.textContent = active ? 'Tắt lặp' : hasA ? 'Đặt B' : 'Lặp A–B';
    button.classList.toggle('marked', hasA);
    $('loopNote').classList.toggle('hidden', !hasA);
    $('loopNote').textContent = active
      ? 'Lặp từ ' + localTime(loopStart) + ' đến ' + localTime(loopEnd)
      : hasA ? 'A · ' + localTime(loopStart) + ' — Chọn B sau ít nhất 1 giây. Bấm lại ngay để hủy.' : '';
  }

  function resetLoop() {
    loopStart = loopEnd = null;
    syncLoop();
  }

  function markLoop() {
    const el = els.localPlayer;
    if (state.playerMode !== 'native' || !Number.isFinite(el.duration)) return showToast('Chờ tệp tải xong');
    if (loopEnd !== null) return resetLoop();
    if (loopStart === null) {
      if (el.duration - el.currentTime < 1) return showToast('Chọn điểm A sớm hơn');
      loopStart = el.currentTime;
    } else if (el.currentTime - loopStart < 1) {
      return resetLoop();
    } else {
      loopEnd = el.currentTime;
      el.currentTime = loopStart;
    }
    syncLoop();
  }

  function syncLocalQueue() {
    if (state.playerMode !== 'native') return;
    const size = state.localQueue.length, index = state.localQueueIndex;
    $('deckIndex').textContent = (concerts.includes(state.activeNativeFile) ? 'NHẠC ONLINE  ·  ' : 'NHẠC CỦA TÔI  ·  ') + (index+1) + ' / ' + size;
    $('deckTitle').textContent = state.currentVideo.title;
    $('deckPrev').disabled = $('deckNext').disabled = size < 2;
    const next = state.localQueue[index+1] || (state.localRepeat === 'all' && state.localQueue[0]);
    $('localNextTitle').textContent = state.localRepeat === 'one' ? 'Lặp một bài'
      : state.localShuffle && size > 1 ? 'Trộn bài' : next ? 'Tiếp · ' + entryName(next) : 'Chọn thêm bài';
    const audio = els.localPlayer;
    $('deckPlay').setAttribute('aria-label',audio.paused ? 'Phát' : 'Tạm dừng');
    $('deckPlay').querySelector('path').setAttribute('d',audio.paused ? 'M6 3v18l15-9z' : 'M5 4h5v16H5zM14 4h5v16h-5z');
  }

  function syncSeek() {
    if (state.playerMode !== 'native' || $('audioDeck').classList.contains('hidden')) return;
    const el = els.localPlayer;
    const duration = Number.isFinite(el.duration) ? el.duration : 0;
    const seek = $('deckSeek');
    seek.disabled = !duration;
    seek.max = String(duration || 1);
    seek.value = String(el.currentTime || 0);
    $('deckElapsed').textContent = localTime(el.currentTime);
    $('deckDuration').textContent = localTime(duration);
    seek.setAttribute('aria-valuetext', localTime(el.currentTime) + ' / ' + localTime(duration));
  }

  function wireLocalTools() {
    $('deckPrev').onclick = () => playLocalQueueStep(-1);
    $('deckNext').onclick = () => playLocalQueueStep(1);
    $('deckPlay').onclick = () => els.playLocalBtn.click();
    $('deckSeek').oninput = e => {
      const pos = Number(e.target.value);
      if (loopEnd !== null && (pos < loopStart || pos > loopEnd)) resetLoop();
      els.localPlayer.currentTime = pos;
      syncSeek();
    };
    $('localListBtn').onclick = () => concerts.includes(state.activeNativeFile) ? openConcerts() : openOfflineLibraryModal();
    $('practiceLoop').onclick = markLoop;
    for (const button of $('localTools').querySelectorAll('[data-tool]')) {
      button.onclick = () => handleFunctionAction(button.dataset.tool);
    }
  }

  function applyNativeRate() {
    const pitched = state.pitch !== 0;
    els.localPlayer.preservesPitch = !pitched;
    els.localPlayer.webkitPreservesPitch = !pitched;
    els.localPlayer.playbackRate = pitched ? Math.pow(2, state.pitch / 12) : state.speed;
  }

  let localRequest = 0;
  async function readLocalEntry(entry) {
    if (entry instanceof Blob || entry?.blob instanceof Blob) return entry;
    try {
      const record = entry?.id && await window.ThoTubeMedia.offlineStore.get(entry.id);
      if (record?.blob) return record;
    } catch (_) {}
    showToast('Không tìm thấy tệp đã lưu. Hãy chọn lại từ Tệp.');
    return null;
  }

  async function playLocalFile(entry, keepMini = false) {
    const request = ++localRequest;
    if (entry?.id && !entry.blob) entry = await readLocalEntry(entry);
    if (request !== localRequest) return;
    if (!entry) return;
    const blob = entry instanceof Blob ? entry : entry.blob;
    const streaming = concerts.includes(entry);
    if (!streaming && (!(blob instanceof Blob) || blob.size <= 0)) {
      showToast('Tệp không có dữ liệu hoặc đã bị hệ thống giải phóng. Hãy chọn lại từ Tệp.');
      return;
    }
    const rawName = entry.name || entry.fileName || entry.title || 'ThoTube-Media';
    const title = entry.title || rawName.replace(/\.[^.]+$/, '');
    const author = entry.author || 'Tệp trên iPhone';
    const pseudoFile = entry instanceof File ? entry : {
      name: entry.fileName || (title + '.' + (entry.format || 'mp3')),
      size: blob?.size || 0,
      lastModified: entry.createdAt || 0
    };
    saveCurrentPosition();
    stopYouTube();
    stopNativeVideo();
    if (state.dualOpen) els.closeDualPaneBtn.click();
    const url = streaming ? entry.stream : URL.createObjectURL(blob);
    state.activeMediaUrl = url;
    state.activeNativeBlob = streaming ? null : blob;
    state.activeNativeFile = entry;
    const resumeSec = getLocalPosition(pseudoFile);
    const staySmall = keepMini && state.isMinimized;
    state.audioOnly = streaming || blob.type.startsWith('audio/') ||
      (!blob.type.startsWith('video/') && /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(pseudoFile.name));
    els.watchSection.classList.toggle('audio-only', state.audioOnly);
    setMediaMode('native');
    enterWatch({
      videoId: null,
      offlineId: entry.id || null,
      title,
      author,
      thumbnail: entry.thumbnail || '',
      duration: entry.duration || 0,
      isLive: false
    });
    els.playerStage.dataset.aspect = '16:9';
    if (staySmall) minimizePlayer(false);
    els.miniPlayerThumb.src = entry.thumbnail || './icons/icon-192.png?v=2';
    closeLiveChat();
    clearPlayerOverlays();
    if (streaming) {
      $('audioDeck').classList.remove('hidden');
      setBuffering(true);
    }
    els.localPlayer.src = url;
    if (resumeSec > 0) {
      els.localPlayer.onloadedmetadata = () => {
        if (state.activeMediaUrl === url && state.playerMode === 'native' && Number.isFinite(els.localPlayer.duration) && resumeSec < els.localPlayer.duration - 3) {
          try { els.localPlayer.currentTime = resumeSec; } catch (_) {}
        }
      };
    }
    applyNativeRate();
    // Keep the native media path until an effect actually needs a graph.
    if (audioGraph.sources.has(els.localPlayer) || state.vocalSuppress || (state.eqEnabled && state.eqBands.some(Boolean))) {
      setupWebAudioForNativePlayer();
    }
    playNative();
    updateMediaSession(state.currentVideo.title, author || 'Tho Tube Audio');
  }

  let recoveryTimer = 0;
  function cancelAudioRecovery() {
    clearTimeout(recoveryTimer);
    recoveryTimer = 0;
  }

  function recoverAudio() {
    const ctx = audioGraph.ctx;
    const el = els.localPlayer;
    const url = state.activeMediaUrl;
    if (audioGraph.wiredEl !== el || !ctx || ctx.state === 'running' || el.paused || !url || state.playerMode !== 'native') {
      cancelAudioRecovery();
      return;
    }
    if (recoveryTimer) return;
    // A pending resume can outlive an interruption. Never restart a paused element.
    recoveryTimer = setTimeout(() => {
      recoveryTimer = 0;
      if (state.activeMediaUrl !== url || el.paused || ctx.state === 'running') return;
      el.pause();
      saveLocalPosition();
      updateMediaPositionState();
      if (!document.hidden) showToast('Bấm Phát để khôi phục âm thanh của tệp');
    }, 2000);
    ctx.resume().catch(() => {});
  }

  function playNative() {
    const url = state.activeMediaUrl;
    if (!url || state.playerMode !== 'native') return;
    if (concerts.includes(state.activeNativeFile)) {
      if (!els.playerErrorOverlay.classList.contains('hidden'))
        return playLocalFile(state.activeNativeFile, state.isMinimized);
      waitForStream();
    }
    if (state.audioOnly) setMusicSession(true);
    const generation = mediaGeneration;
    const playback = els.localPlayer.play();
    recoverAudio();
    return playback.catch(() => {
      if (generation === mediaGeneration && state.activeMediaUrl === url && els.localPlayer.paused) {
        if (concerts.includes(state.activeNativeFile)) {
          clearTimeout(streamTimer);
          setBuffering(false);
          if (els.localPlayer.error) streamFailure();
        }
        setMusicSession(false);
        syncMiniPlayback(false);
        updateMediaPositionState();
      }
    });
  }

  function minimizePlayer(saveScroll = true) {
    if (!state.currentVideo || state.isMinimized) return;
    if (saveScroll !== false) watchScroll = state.inAppFullscreen ? fullscreenScroll : els.mainContent.scrollTop;
    exitInAppFullscreen();
    setWatchLayout(true);
    els.mainContent.scrollTop = state.savedScrollY;
  }

  const phoneLandscape = matchMedia('(orientation: landscape) and (max-height: 600px)');

  function restorePlayer() {
    if (!state.currentVideo || !state.isMinimized) return;
    state.savedScrollY = els.mainContent.scrollTop;
    setWatchLayout(false);
    els.mainContent.scrollTop = watchScroll;
    if (phoneLandscape.matches) enterInAppFullscreen();
  }

  function closePlayer() {
    ++localRequest;
    const hadWatch = !!state.currentVideo && !state.isMinimized;
    saveCurrentPosition();
    saveLocalPosition();
    state.currentVideo = null;
    setMediaMode('none');
    stopYouTube();
    stopNativeVideo();
    clearMediaSession();
    closeLiveChat();
    clearPlayerOverlays();
    exitInAppFullscreen();
    setWatchLayout(false);
    if (hadWatch) els.mainContent.scrollTop = state.savedScrollY;
  }

  let fullscreenScroll = 0;

  function enterInAppFullscreen(rotate = false) {
    if (!state.currentVideo || state.isMinimized) return;
    if (!state.inAppFullscreen) fullscreenScroll = els.mainContent.scrollTop;
    state.inAppFullscreen = true;
    diagnostics.record('full');
    document.body.classList.add('in-app-fullscreen');
    document.body.classList.toggle('force-landscape', rotate);
    els.watchFullscreenBtn.setAttribute('aria-pressed', 'true');
    els.exitFullscreenBtn.classList.remove('hidden');
    if (els.subModal.classList.contains('hidden')) els.exitFullscreenBtn.focus({ preventScroll: true });
  }

  function exitInAppFullscreen() {
    if (!state.inAppFullscreen) return;
    state.inAppFullscreen = false;
    diagnostics.record('exit');
    document.body.classList.remove('in-app-fullscreen', 'force-landscape');
    els.watchFullscreenBtn.setAttribute('aria-pressed', 'false');
    els.exitFullscreenBtn.classList.add('hidden');
    els.mainContent.scrollTop = fullscreenScroll;
  }

  // ---- WebAudio DSP ----
  function setupWebAudioForNativePlayer() {
    const el = els.localPlayer;
    if (audioGraph.wiredEl === el && audioGraph.ctx) {
      recoverAudio();
      applyDspToGraph();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = audioGraph.ctx || new AC();
      if (!audioGraph.stateBound) {
        audioGraph.stateBound = true;
        ctx.addEventListener?.('statechange', () => {
          recoverAudio();
          diagnostics.record(ctx.state==='running'?'sound':'audio');
          const status = $('studioStatus');
          if (status && state.playerMode === 'native') {
            status.textContent = ctx.state === 'running' ? '' : 'Bộ xử lý âm thanh đang tạm dừng — bấm Phát để tiếp tục.';
          }
        });
      }
      let src = audioGraph.sources.get(el);
      if (!src) {
        src = ctx.createMediaElementSource(el);
        audioGraph.sources.set(el, src);
      }
      if (audioGraph.input) {
        audioGraph.src.disconnect();
        src.connect(audioGraph.input);
        audioGraph.wiredEl = el;
        audioGraph.src = src;
        recoverAudio();
        applyDspToGraph();
        return;
      }
      const subsonic = ctx.createBiquadFilter();
      subsonic.type = 'highpass';
      subsonic.frequency.value = 30;
      const filters = EQ_FREQS.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : (idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking');
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = state.eqBands[idx] || 0;
        return f;
      });
      audioGraph.input = subsonic;
      src.connect(subsonic);
      subsonic.connect(filters[0]);
      for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);

      const dryGain = ctx.createGain();
      const wetGain = ctx.createGain();
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const invR = ctx.createGain();
      const invL = ctx.createGain();
      invR.gain.value = -1;
      invL.gain.value = -1;

      const bassFilter = ctx.createBiquadFilter();
      bassFilter.type = 'lowpass';
      bassFilter.frequency.value = 180;
      const bassGain = ctx.createGain();
      bassGain.gain.value = 0.82;

      const lastFilter = filters[filters.length - 1];
      lastFilter.connect(dryGain);
      const headroom = ctx.createGain();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -4;
      compressor.knee.value = 6;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;
      dryGain.connect(headroom);
      headroom.connect(compressor);
      compressor.connect(ctx.destination);

      lastFilter.connect(splitter);
      splitter.connect(merger, 0, 0);
      splitter.connect(invR, 1);
      invR.connect(merger, 0, 0);

      splitter.connect(merger, 1, 1);
      splitter.connect(invL, 0);
      invL.connect(merger, 0, 1);

      lastFilter.connect(bassFilter);
      bassFilter.connect(bassGain);
      bassGain.connect(wetGain);
      merger.connect(wetGain);
      wetGain.connect(headroom);

      audioGraph.ctx = ctx;
      audioGraph.src = src;
      audioGraph.filters = filters;
      audioGraph.headroom = headroom;
      audioGraph.dryGain = dryGain;
      audioGraph.wetGain = wetGain;
      audioGraph.wiredEl = el;
      recoverAudio();
      applyDspToGraph();
    } catch (_) {}
  }

  function applyDspToGraph() {
    if (!audioGraph.ctx || audioGraph.wiredEl !== els.localPlayer) return;
    const time = audioGraph.ctx.currentTime;
    const gains = state.eqEnabled ? state.eqBands : EQ_FREQS.map(() => 0);
    audioGraph.filters.forEach((filter, i) => {
      filter.gain.cancelScheduledValues(time);
      filter.gain.setTargetAtTime(gains[i], time, 0.025);
    });
    const trim = Math.max(0, ...gains) + (state.vocalSuppress ? 6 : 0);
    audioGraph.headroom.gain.cancelScheduledValues(time);
    audioGraph.headroom.gain.setTargetAtTime(10 ** (-trim / 20), time, 0.025);
    if (audioGraph.dryGain && audioGraph.wetGain) {
      audioGraph.dryGain.gain.value = state.vocalSuppress ? 0 : 1;
      audioGraph.wetGain.gain.value = state.vocalSuppress ? 1 : 0;
    }
    syncToolHighlights();
  }

  function seekNativeBy(delta) {
    if (state.playerMode !== 'native' || !Number.isFinite(els.localPlayer.duration)) return;
    els.localPlayer.currentTime = Math.max(0, Math.min(els.localPlayer.duration, els.localPlayer.currentTime + delta));
    updateMediaPositionState();
  }

  function updateMediaPositionState() {
    if (!('mediaSession' in navigator) || state.playerMode !== 'native') return;
    const el = els.localPlayer;
    try { navigator.mediaSession.playbackState = el.paused || el.ended ? 'paused' : 'playing'; } catch (_) {}
    try {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        navigator.mediaSession.setPositionState({
          duration: el.duration,
          playbackRate: el.playbackRate || 1,
          position: Math.min(el.duration, Math.max(0, el.currentTime || 0))
        });
      }
    } catch (_) {}
  }

  function updateMediaSession(title, artist) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album: 'Tho Tube PWA',
        artwork: [{ src: './icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png' }]
      });
    } catch (_) {}
    const url = state.activeMediaUrl;
    const generation = mediaGeneration;
    const el = els.localPlayer;
    const actions = {
      play: playNative,
      pause: () => el.pause(),
      stop: () => { el.pause(); saveLocalPosition(); },
      seekbackward: d => seekNativeBy(-(d?.seekOffset || 10)),
      seekforward: d => seekNativeBy(d?.seekOffset || 10),
      seekto: d => {
        if (Number.isFinite(d?.seekTime) && Number.isFinite(el.duration)) {
          el.currentTime = Math.min(el.duration, Math.max(0, d.seekTime));
          updateMediaPositionState();
        }
      },
      previoustrack: state.localQueue.length > 1 ? () => playLocalQueueStep(-1) : null,
      nexttrack: state.localQueue.length > 1 ? () => playLocalQueueStep(1) : null
    };
    // WebKit can support only a subset. Never let one rejected action block the rest.
    for (const [action, handler] of Object.entries(actions)) {
      try {
        navigator.mediaSession.setActionHandler(action, handler && (details => {
          if (state.playerMode === 'native' && generation === mediaGeneration && url && state.activeMediaUrl === url) return handler(details);
        }));
      } catch (_) {}
    }
    try { navigator.mediaSession.setPositionState(); } catch (_) {}
    updateMediaPositionState();
  }

  function clearMediaSession() {
    const session = navigator.mediaSession;
    if (!session) return;
    try { session.metadata = null; } catch (_) {}
    try { session.playbackState = 'none'; } catch (_) {}
    try { session.setPositionState(); } catch (_) {}
    for (const act of ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack']) {
      try { session.setActionHandler(act, null); } catch (_) {}
    }
  }

  function playLocalQueueStep(step, fromAutoEnd = false) {
    if (!state.localQueue.length) return false;
    if (fromAutoEnd && state.localRepeat === 'one') {
      els.localPlayer.currentTime = 0;
      playNative();
      return true;
    }
    let nextIdx;
    if (state.localShuffle && state.localQueue.length > 1) {
      do {
        nextIdx = Math.floor(Math.random() * state.localQueue.length);
      } while (nextIdx === state.localQueueIndex);
    } else {
      const rawNext = state.localQueueIndex + step;
      if (fromAutoEnd && state.localRepeat === 'none' && (rawNext >= state.localQueue.length || rawNext < 0)) {
        return false;
      }
      nextIdx = (rawNext + state.localQueue.length) % state.localQueue.length;
    }
    state.localQueueIndex = nextIdx;
    playLocalFile(state.localQueue[nextIdx], true);
    return true;
  }

  function playNextInPlaylist(auto = false) {
    if (!state.playlist.length) return false;
    const curId = state.currentVideo?.videoId;
    const idx = state.playlist.findIndex((p) => p.videoId === curId);
    const nextIdx = idx >= 0 ? idx + 1 : 0;
    if (nextIdx >= state.playlist.length) {
      if (auto) return false;
      playYouTubeVideo(state.playlist[0]);
      return true;
    }
    playYouTubeVideo(state.playlist[nextIdx]);
    return true;
  }

  // ---- Live Chat ----
  function loadLiveChatIframe(videoId, force = false) {
    if (!VIDEO_ID.test(videoId)) return;
    const dark = state.theme === 'dark' ? 1 : 0;
    const isHttps = location.protocol === 'https:' && location.hostname;
    const externalUrl = `https://www.youtube.com/live_chat?v=${encodeURIComponent(videoId)}&is_popout=1&dark_theme=${dark}`;
    els.openLiveChatExternal.href = externalUrl;

    if (!isHttps) {
      els.liveChatFrame.src = 'about:blank';
      els.liveChatFallbackNote.classList.remove('hidden');
      return;
    }
    els.liveChatFallbackNote.classList.add('hidden');
    const src = `https://www.youtube.com/live_chat?v=${encodeURIComponent(videoId)}&embed_domain=${encodeURIComponent(location.hostname)}&dark_theme=${dark}`;
    if (force || els.liveChatFrame.src !== src) els.liveChatFrame.src = src;
  }

  function openLiveChat(videoId) {
    if (!videoId) {
      showToast('Hãy mở một video trực tiếp trước');
      return;
    }
    if (!state.currentVideo?.isLive) {
      showToast('Video này không phải livestream trực tiếp nên không có khung chat.');
      return;
    }
    state.liveChatOpen = true;
    state.liveChatCollapsed = false;
    els.liveChatPanel.classList.remove('hidden');
    els.collapsedLiveChatBar.classList.add('hidden');
    els.watchLiveChatLabel.textContent = 'Đang mở chat trực tiếp';
    loadLiveChatIframe(videoId);
  }

  function collapseLiveChat() {
    state.liveChatCollapsed = true;
    els.liveChatPanel.classList.add('hidden');
    els.collapsedLiveChatBar.classList.toggle('hidden', state.isMinimized);
    els.watchLiveChatLabel.textContent = 'Mở lại chat trực tiếp';
  }

  function closeLiveChat() {
    state.liveChatOpen = false;
    state.liveChatCollapsed = false;
    els.liveChatPanel.classList.add('hidden');
    els.collapsedLiveChatBar.classList.add('hidden');
    els.liveChatFrame.src = 'about:blank';
    els.watchLiveChatLabel.textContent = 'Thanh chat trực tiếp';
  }

  // ---- Dual Screen ----
  const singQueue = [];
  let singMode = '';
  function renderQueue() {
    const box = $('singQueue');
    box.replaceChildren();
    box.hidden = !singQueue.length;
    if (!singQueue.length) return;
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = 'Phát tiếp · ' + singQueue.length;
    next.onclick = singNext;
    const title = document.createElement('span');
    title.textContent = singQueue[0].title;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Bỏ';
    remove.setAttribute('aria-label', 'Bỏ bài kế tiếp');
    remove.onclick = () => { singQueue.shift(); renderQueue(); };
    box.append(next, title, remove);
  }
  function singNext() {
    const item = singQueue.shift();
    if (!item) return;
    renderQueue();
    playYouTubeVideo(item);
  }
  function chooseSingMode(mode) {
    singMode = mode;
    for (const button of $('singModes').children)
      button.setAttribute('aria-pressed', String(button.dataset.tone === mode));
    runDualSearch(els.dualSearchInput.value);
  }

  async function runDualSearch(query) {
    dualAbortCtrl?.abort();
    dualAbortCtrl = new AbortController();
    const { signal } = dualAbortCtrl;
    const base = singMode ? cleanLyricsQuery(query) : query;
    const q = [base.trim().slice(0, 170), singMode].filter(Boolean).join(' ') || 'karaoke';
    els.dualResults.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:6px 0;">Đang tìm...</div>';
    try {
      const list = await apiGet('search', { q }, signal);
      if (signal.aborted) return;
      const items = dedupeItems((Array.isArray(list) ? list : []).map(normalizeItem).filter(Boolean)).slice(0, 12);
      els.dualResults.textContent = list.catalog ? 'Nguồn dự phòng · Kết quả có thể hạn chế.' :
        items.length ? '' : 'Không có kết quả. Thử tên bài khác.';
      items.forEach((it) => {
        const row = document.createElement('div');
        row.className = 'dual-item';
        row.innerHTML = `
          <img src="https://i.ytimg.com/vi/${it.videoId}/mqdefault.jpg" alt="" />
          <div class="dual-item-meta">
            <div class="dual-item-title"></div>
            <div class="dual-item-sub"></div>
          </div>
          <button type="button" class="pill-btn-sm sing-add">+ Chờ</button>
        `;
        row.querySelector('.dual-item-title').textContent = it.title;
        row.querySelector('.dual-item-sub').textContent = it.author || 'YouTube';
        const play = row.querySelector('.dual-item-title');
        play.setAttribute('role','button');
        play.tabIndex = 0;
        play.onkeydown = e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); playYouTubeVideo(it); }
        };
        const add = row.querySelector('.sing-add');
        add.setAttribute('aria-label','Thêm vào hàng chờ · ' + it.title);
        add.onclick = event => {
          event.stopPropagation();
          if (state.currentVideo?.videoId === it.videoId || singQueue.some(v => v.videoId === it.videoId))
            return showToast('Bài này đang phát hoặc đã xếp hàng');
          singQueue.push(it);
          renderQueue();
          showToast('Đã thêm vào hàng chờ');
        };
        row.addEventListener('click', () => playYouTubeVideo(it));
        els.dualResults.appendChild(row);
      });
    } catch (_) {
      if (signal.aborted) return;
      els.dualResults.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:6px 0;">Không tìm được lúc này.</div>';
    }
  }

  // ---- Playlist ----
  function savePlaylist() {
    writeStorage('thotube_playlist', JSON.stringify(state.playlist));
    if (els.videoGrid) {
      const cards = els.videoGrid.querySelectorAll('.video-card');
      cards.forEach((card, i) => {
        const item = state.feedItems[i];
        if (item) syncBookmarkButton(card.querySelector('.vc-save'), isInPlaylist(item.videoId));
      });
    }
  }

  function addCurrentToPlaylist() {
    const cur = state.currentVideo;
    if (!cur || !cur.videoId) {
      showToast('Hãy mở một video YouTube trước khi lưu');
      return;
    }
    if (state.playlist.some((p) => p.videoId === cur.videoId)) {
      showToast('Bài này đã có trong danh sách');
      return;
    }
    state.playlist.unshift({ videoId: cur.videoId, title: cur.title, author: cur.author, isLive: !!cur.isLive });
    savePlaylist();
    showToast('Đã lưu vào danh sách phát');
  }

  // ---- Lyrics ----
  function stripVietnameseDiacritics(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  function cleanLyricsQuery(rawQuery) {
    return (rawQuery || '')
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/\b(karaoke|beat chuẩn|beat|nhạc sống|tone nam|tone nữ|song ca|lyric|lyrics|official|mv|full hd|4k|cover|remix|live|liên khúc|hòa âm)\b/gi, ' ')
      .replace(/[|•·–—/]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseSyncedLyrics(raw) {
    const rows = [];
    for (const line of String(raw || '').split('\n')) {
      const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
      if (!m) continue;
      const time = Number(m[1]) * 60 + Number(m[2]);
      const text = m[3].trim();
      if (Number.isFinite(time) && text) rows.push({ time, text });
    }
    return rows;
  }

  async function fetchLyrics(rawQuery) {
    lyricsAbortCtrl?.abort();
    lyricsAbortCtrl = new AbortController();
    const { signal } = lyricsAbortCtrl;
    const q = cleanLyricsQuery(rawQuery);
    const box = $('lyricsOutput');
    if (!box) return;
    if (!q) {
      box.textContent = 'Nhập tên bài hát để tìm lời.';
      return;
    }
    box.textContent = 'Đang tìm lời bài hát...';
    const candidates = [q];
    const ascii = stripVietnameseDiacritics(q);
    if (ascii && ascii !== q) candidates.push(ascii);
    const shortQ = q.split(/\s+/).slice(0, 4).join(' ');
    if (shortQ && !candidates.includes(shortQ)) candidates.push(shortQ);

    try {
      let item = null;
      for (const query of candidates) {
        const arr = await fetchJsonWithTimeout(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, 5000, signal);
        if (signal.aborted) return;
        if (Array.isArray(arr) && arr.length) {
          item = arr.find((r) => r.syncedLyrics || r.plainLyrics) || arr[0];
          break;
        }
      }
      if (!item) {
        box.textContent = `Không tìm thấy lời cho "${q}".`;
        return;
      }
      const synced = parseSyncedLyrics(item.syncedLyrics);
      const plain = item.plainLyrics || synced.map((r) => r.text).join('\n');
      if (!plain) {
        box.textContent = 'Chưa có lời bài hát.';
        return;
      }
      box.replaceChildren();
      const hdr = document.createElement('div');
      hdr.style.cssText = 'font-weight:700;margin-bottom:8px;';
      hdr.textContent = `${item.trackName}${item.artistName ? ' - ' + item.artistName : ''}${synced.length ? ' (Có lời đồng bộ)' : ''}`;
      const body = document.createElement('div');
      body.textContent = plain;
      box.append(hdr, body);
    } catch (_) {
      if (!signal.aborted) {
        box.replaceChildren();
        const errTxt = document.createElement('div');
        errTxt.textContent = 'Không tải được lời bài hát do kết nối chậm hoặc mất mạng.';
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn-glass-sm';
        retry.style.marginTop = '8px';
        retry.textContent = 'Thử lại';
        retry.onclick = () => fetchLyrics(rawQuery);
        box.append(errTxt, retry);
      }
    }
  }

  // ---- Modals & Functions ----
  let subModalCleanup = null;

  function closeSubModal() {
    lyricsAbortCtrl?.abort();
    if (subModalCleanup) {
      try { subModalCleanup(); } catch (_) {}
      subModalCleanup = null;
    }
    els.subModal.classList.add('hidden');
  }

  function openSubModal(title, html, onMount) {
    lyricsAbortCtrl?.abort();
    if (subModalCleanup) {
      try { subModalCleanup(); } catch (_) {}
      subModalCleanup = null;
    }
    els.subModal.classList.toggle('audio-studio', title === 'Audio Studio');
    els.subModalTitle.textContent = title;
    els.subModalBody.innerHTML = html;
    els.subModal.classList.remove('hidden');
    const maybeCleanup = onMount?.();
    if (typeof maybeCleanup === 'function') subModalCleanup = maybeCleanup;
  }

  function syncSleepTimer() {
    state.sleepSecondsLeft = Math.max(0, Math.ceil((sleepDeadline - Date.now()) / 1000));
    const label = $('sleepStatusTxt');
    if (label) label.textContent = state.sleepSecondsLeft
      ? 'Sẽ tự dừng sau ' + Math.floor(state.sleepSecondsLeft / 60) + 'p ' + state.sleepSecondsLeft % 60 + 's'
      : 'Chưa bật hẹn giờ';
    if (!sleepDeadline || state.sleepSecondsLeft) return;
    sleepDeadline = 0;
    clearInterval(state.sleepTimerId);
    state.sleepTimerId = null;
    state.sleepMinutes = 0;
    els.tileSleep.classList.remove('highlight');
    if (state.playerMode === 'yt') state.ytPlayer?.pauseVideo?.();
    if (state.playerMode === 'native') els.localPlayer.pause();
    showToast('Đã hết giờ hẹn tắt Tho Tube');
  }

  function openAudioStudio() {
    const supported = Boolean(window.AudioContext || window.webkitAudioContext);
    const local = state.playerMode === 'native';
    openSubModal('Audio Studio', !supported || !local ? `
      <p class="studio-note">${supported ? 'EQ dành cho tệp nhạc hoặc video trên thiết bị. Trình phát YouTube nhúng giữ âm thanh gốc.' : 'Trình duyệt này chưa hỗ trợ xử lý âm thanh.'}</p>
      ${supported ? '<button type="button" class="studio-action" id="studioFile">Chọn tệp trên máy</button>' : ''}
    ` : `
      <div class="studio-actions">
        <label><input id="studioEnabled" type="checkbox"> Bật EQ</label>
        <button type="button" id="studioReset">Đặt lại</button>
        <button type="button" id="studioSave">Lưu tùy chỉnh</button>
      </div>
      ${EQ_LABELS.map((label, i) => `
        <label class="studio-band"><span>${label}</span>
          <input class="studio-range" type="range" min="-12" max="12" step="1">
          <output></output>
        </label>`).join('')}
      <div class="studio-presets">
        ${[...Object.keys(STUDIO_PRESETS), 'Tùy chỉnh'].map((name,i) => `<button type="button" data-preset="${i}">${name}</button>`).join('')}
      </div>
      <p id="studioStatus" class="studio-note" aria-live="polite"></p>
    `, () => {
      const choose = $('studioFile');
      if (choose) choose.onclick = () => els.localAudioInput.click();
      if (!supported || !local) return;
      const sliders = [...els.subModalBody.querySelectorAll('.studio-range')];
      const buttons = [...els.subModalBody.querySelectorAll('[data-preset]')];
      const names = [...Object.keys(STUDIO_PRESETS), 'Tùy chỉnh'];
      let saved;
      try { saved = JSON.parse(localStorage.getItem('thotube_eq_custom')); } catch (_) {}
      if (!Array.isArray(saved) || saved.length !== 6 || !saved.every(x => Number.isInteger(x) && Math.abs(x) <= 12)) {
        saved = [...STUDIO_PRESETS['Mặc định']];
      }
      function sync() {
        sliders.forEach((slider, i) => {
          slider.value = state.eqBands[i];
          slider.setAttribute('aria-label', EQ_LABELS[i]);
          const gain = state.eqBands[i];
          const percent = (gain + 12) * 100 / 24;
          slider.style.setProperty('--fill-start', Math.min(percent,50)+'%');
          slider.style.setProperty('--fill-end', Math.max(percent,50)+'%');
          slider.nextElementSibling.value = (gain > 0 ? '+' : '') + gain + ' dB';
        });
        buttons.forEach((button,i) => button.setAttribute('aria-pressed', String(names[i] === state.eqPreset)));
        $('studioEnabled').checked = state.eqEnabled;
        const needsGraph = state.vocalSuppress || (state.eqEnabled && state.eqBands.some(Boolean));
        if (needsGraph && audioGraph.wiredEl !== els.localPlayer) setupWebAudioForNativePlayer();
        $('studioStatus').textContent = !needsGraph || audioGraph.ctx ? '' : 'Không thể mở bộ xử lý âm thanh trên trình duyệt này.';
        applyDspToGraph();
      }
      function select(name) {
        state.eqPreset = name;
        state.eqBands = [...(name === 'Tùy chỉnh' ? saved : STUDIO_PRESETS[name])];
        sync();
      }
      sliders.forEach((slider,i) => slider.oninput = () => {
        state.eqPreset = 'Tùy chỉnh';
        state.eqBands[i] = Number(slider.value);
        sync();
      });
      buttons.forEach((button,i) => button.onclick = () => select(names[i]));
      $('studioEnabled').onchange = event => { state.eqEnabled = event.target.checked; sync(); };
      $('studioReset').onclick = () => select('Mặc định');
      $('studioSave').onclick = () => {
        saved = [...state.eqBands];
        try {
          localStorage.setItem('thotube_eq_custom', JSON.stringify(saved));
          select('Tùy chỉnh');
          $('studioStatus').textContent = 'Đã lưu cấu hình EQ.';
        } catch (_) {
          $('studioStatus').textContent = 'Không thể lưu cấu hình trên thiết bị này.';
        }
      };
    });
    els.closeSubModalBtn.focus({preventScroll:true});
  }

  function escText(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtMediaDur(sec) {
    const s = Math.round(Number(sec) || 0);
    if (s <= 0) return '';
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
      : `${m}:${String(rem).padStart(2, '0')}`;
  }

  function openDownloadCenter(itemOverride, defaultTab = 'mp4') {
    const mt = window.ThoTubeMedia;
    if (!mt) {
      showToast('Công cụ Download Center chưa sẵn sàng.');
      return;
    }
    const target = itemOverride || state.currentVideo || null;
    const isYt = !!(target?.videoId && /^[A-Za-z0-9_-]{11}$/.test(target.videoId));
    const isNativeActive = !isYt && state.playerMode === 'native' && state.activeNativeBlob instanceof Blob;
    const thumb = target?.thumbnail || (isYt ? `https://i.ytimg.com/vi/${target.videoId}/mqdefault.jpg` : './icons/icon-192.png?v=2');
    const durText = target?.duration ? fmtMediaDur(target.duration) : (isNativeActive && Number.isFinite(els.localPlayer.duration) ? fmtMediaDur(els.localPlayer.duration) : '');
    const sourceBadge = isYt
      ? 'YouTube · Lưu ngoại tuyến chính thức'
      : isNativeActive
        ? `Tệp cục bộ (${mt.formatBytes(state.activeNativeBlob.size)}) · Cho phép xuất MP3 / Lưu Tệp`
        : 'Liên kết HTTPS hợp lệ hoặc tệp thiết bị';

    openSubModal('Download Center', `
      <div class="dc-source-card">
        <img class="dc-source-thumb" src="${escText(thumb)}" alt="" />
        <div class="dc-source-meta">
          <div class="dc-source-title" id="dcSourceTitle"></div>
          <div class="dc-source-sub" id="dcSourceSub"></div>
          <div class="dc-source-badge" id="dcSourceBadge"></div>
        </div>
      </div>
      <div class="dc-tabs" role="tablist" aria-label="Download Center">
        <button class="dc-tab" type="button" role="tab" data-dc-tab="mp4">Tải MP4</button>
        <button class="dc-tab" type="button" role="tab" data-dc-tab="mp3">Xuất MP3</button>
        <button class="dc-tab" type="button" role="tab" data-dc-tab="queue">Tiến trình (<span id="dcQueueCount">${mt.downloadManager.jobs.length}</span>)</button>
        <button class="dc-tab" type="button" role="tab" data-dc-tab="offline">Đã tải</button>
      </div>

      <div class="dc-panel" data-dc-panel="mp4">
        <p class="sub-muted-note" style="margin:0;">Hỗ trợ tải luồng MP4/Audio từ liên kết HTTPS công khai mà bạn sở hữu hoặc có quyền tải. Đối với YouTube, ThoTube mở phương thức lưu chính thức và không vượt DRM.</p>
        <label for="approvedUrl">Liên kết HTTPS trực tiếp (MP4 / M4A / MP3 / WAV)</label>
        <input id="approvedUrl" class="sub-input" type="url" inputmode="url" maxlength="2048" autocomplete="off" placeholder="https://example.com/video-720p.mp4" />
        <div class="dc-action-row">
          <button id="dcStartDownloadBtn" class="btn-primary-sm hidden" type="button">Tải & Lưu ngoại tuyến</button>
          <a id="approvedOpen" class="studio-action approved-link hidden" target="_blank" rel="noopener noreferrer" download>Mở / Tải xuống</a>
        </div>
        <p id="approvedHint" class="sub-muted-note" style="margin:0;" aria-live="polite"></p>
        ${isNativeActive ? `<button id="dcSavePlayingNativeBtn" class="btn-glass-sm" type="button">Lưu tệp đang phát vào Tệp (iPhone)</button>` : ''}
        <a id="officialOffline" class="studio-action approved-link" target="_blank" rel="noopener noreferrer">
          Mở phương thức lưu của YouTube
        </a>
      </div>

      <div class="dc-panel hidden" data-dc-panel="mp3">
        <p class="sub-muted-note" style="margin:0;">Tách âm thanh và mã hóa MP3 thực tế trực tiếp trên thiết bị (LAME MP3 Encoder, giữ thẻ ID3 tên bài hát & nghệ sĩ). Giới hạn an toàn: ≤ 120 MB / 30 phút.</p>
        <div class="dc-field-grid">
          <div>
            <label for="dcMp3Title">Tên bài hát (ID3)</label>
            <input id="dcMp3Title" class="sub-input" type="text" maxlength="120" placeholder="Tên bài hát" />
          </div>
          <div>
            <label for="dcMp3Artist">Nghệ sĩ / Kênh (ID3)</label>
            <input id="dcMp3Artist" class="sub-input" type="text" maxlength="100" placeholder="Nghệ sĩ" />
          </div>
        </div>
        <div>
          <label>Chất lượng MP3</label>
          <div class="dc-bitrate-row" id="dcBitrateRow">
            ${mt.ALLOWED_BITRATES.map((br) => `<button type="button" class="btn-glass-sm dc-br-btn" data-br="${br}" aria-pressed="${br === 192 ? 'true' : 'false'}">${br} kbps</button>`).join('')}
          </div>
        </div>
        ${isNativeActive ? `<button id="dcConvertCurrentBtn" class="btn-primary-sm" type="button">Xuất MP3 từ tệp đang phát (${mt.formatBytes(state.activeNativeBlob.size)})</button>` : ''}
        <button id="dcPickConvertBtn" class="studio-action" type="button">Chọn tệp MP4 / M4A / WAV từ thiết bị để xuất MP3</button>
        <input id="dcConvertFileInput" class="sr-only-input" type="file" accept="audio/*,video/mp4,video/quicktime,.mp3,.m4a,.aac,.wav,.mp4,.mov" />
        <label for="dcMp3UrlInput">Hoặc tải & chuyển đổi từ URL HTTPS hợp lệ</label>
        <div class="ctrl-row" style="gap:8px;">
          <input id="dcMp3UrlInput" class="sub-input" style="flex:1;" type="url" inputmode="url" maxlength="2048" autocomplete="off" placeholder="https://example.com/song.mp4" />
          <button id="dcStartUrlMp3Btn" class="btn-glass-sm" type="button">Xuất MP3</button>
        </div>
        <p id="dcMp3Hint" class="sub-muted-note" style="margin:0;" aria-live="polite"></p>
      </div>

      <div class="dc-panel hidden" data-dc-panel="queue">
        <div id="dcQueueList" class="dc-list"></div>
      </div>

      <div class="dc-panel hidden" data-dc-panel="offline">
        <div id="dcStorageInfo" class="sub-muted-note"></div>
        <div id="dcOfflineList" class="dc-list"></div>
      </div>
    `, () => {
      $('dcSourceTitle').textContent = target?.title || 'Chưa chọn video — dùng liên kết HTTPS hoặc tệp cục bộ';
      $('dcSourceSub').textContent = [target?.author || 'Tho Tube', durText].filter(Boolean).join(' · ');
      $('dcSourceBadge').textContent = sourceBadge;
      $('dcMp3Title').value = target?.title || '';
      $('dcMp3Artist').value = target?.author || '';

      let selectedBitrate = 192;
      let activeTab = defaultTab;

      const setTab = (tabName) => {
        activeTab = tabName;
        els.subModalBody.querySelectorAll('.dc-tab').forEach((btn) => {
          const on = btn.dataset.dcTab === tabName;
          btn.classList.toggle('active', on);
          btn.setAttribute('aria-selected', String(on));
        });
        els.subModalBody.querySelectorAll('.dc-panel').forEach((panel) => {
          panel.classList.toggle('hidden', panel.dataset.dcPanel !== tabName);
        });
        if (tabName === 'queue') renderQueue();
        if (tabName === 'offline') renderOffline();
      };

      els.subModalBody.querySelectorAll('.dc-tab').forEach((btn) => {
        btn.onclick = () => setTab(btn.dataset.dcTab);
      });

      const approvedInput = $('approvedUrl');
      const approvedOpen = $('approvedOpen');
      const startDlBtn = $('dcStartDownloadBtn');
      const hint = $('approvedHint');
      const vidId = target?.videoId;
      $('officialOffline').href = /^[A-Za-z0-9_-]{11}$/.test(vidId || '')
        ? 'https://www.youtube.com/watch?v=' + vidId
        : 'https://support.google.com/youtube/answer/11977233?hl=vi';

      const syncApprovedInput = () => {
        approvedOpen.classList.add('hidden');
        approvedOpen.removeAttribute('href');
        startDlBtn.classList.add('hidden');
        hint.textContent = '';
        const raw = approvedInput.value.trim();
        if (!raw) return;
        const check = mt.validateMediaUrl(raw);
        if (!check.ok) {
          hint.textContent = check.restricted ? 'Dùng phương thức lưu trực tiếp trong YouTube.' : check.reason;
          return;
        }
        approvedOpen.href = check.url;
        approvedOpen.classList.remove('hidden');
        startDlBtn.classList.remove('hidden');
      };
      approvedInput.addEventListener('input', syncApprovedInput);

      startDlBtn.onclick = () => {
        const check = mt.validateMediaUrl(approvedInput.value.trim());
        if (!check.ok) {
          hint.textContent = check.reason;
          return;
        }
        const ext = mt.inferExtension(check.url) || 'mp4';
        mt.downloadManager.startUrlDownload({
          url: check.url,
          title: ($('dcMp3Title').value || target?.title || 'ThoTube Video').trim(),
          author: ($('dcMp3Artist').value || target?.author || 'Tho Tube').trim(),
          thumbnail: thumb,
          format: ext,
          quality: ext === 'mp4' ? 'MP4 Gốc' : ext.toUpperCase(),
          duration: Number(target?.duration || 0)
        });
        setTab('queue');
      };

      const savePlayingBtn = $('dcSavePlayingNativeBtn');
      if (savePlayingBtn) {
        savePlayingBtn.onclick = async () => {
          const ext = mt.inferExtension(state.activeNativeFile?.name || state.activeNativeFile?.fileName || '', state.activeNativeBlob?.type) || 'mp3';
          const fname = mt.sanitizeFileName(target?.title || 'ThoTube-Audio', ext);
          const mode = await mt.saveBlobToDevice(state.activeNativeBlob, fname);
          if (mode !== 'cancelled') showToast(`Đã xuất tệp: ${fname}`);
        };
      }

      els.subModalBody.querySelectorAll('.dc-br-btn').forEach((btn) => {
        btn.onclick = () => {
          selectedBitrate = Number(btn.dataset.br) || 192;
          els.subModalBody.querySelectorAll('.dc-br-btn').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
        };
      });

      const convCurBtn = $('dcConvertCurrentBtn');
      if (convCurBtn) {
        convCurBtn.onclick = () => {
          mt.downloadManager.startLocalConvert({
            blob: state.activeNativeBlob,
            bitrate: selectedBitrate,
            title: ($('dcMp3Title').value || target?.title || 'ThoTube Audio').trim(),
            artist: ($('dcMp3Artist').value || target?.author || 'Tho Tube').trim(),
            duration: Number.isFinite(els.localPlayer.duration) ? els.localPlayer.duration : Number(target?.duration || 0),
            thumbnail: thumb
          });
          setTab('queue');
        };
      }

      const pickConvInput = $('dcConvertFileInput');
      $('dcPickConvertBtn').onclick = () => pickConvInput.click();
      pickConvInput.onchange = () => {
        const file = pickConvInput.files?.[0];
        pickConvInput.value = '';
        if (!file) return;
        const baseTitle = file.name.replace(/\.[^.]+$/, '');
        mt.downloadManager.startLocalConvert({
          blob: file,
          bitrate: selectedBitrate,
          title: ($('dcMp3Title').value || baseTitle).trim(),
          artist: ($('dcMp3Artist').value || 'Tệp trên iPhone').trim(),
          thumbnail: thumb
        });
        setTab('queue');
      };

      $('dcStartUrlMp3Btn').onclick = () => {
        const raw = $('dcMp3UrlInput').value.trim();
        const mp3Hint = $('dcMp3Hint');
        const check = mt.validateMediaUrl(raw);
        if (!check.ok) {
          mp3Hint.textContent = check.reason;
          return;
        }
        mp3Hint.textContent = '';
        mt.downloadManager.startUrlDownload({
          url: check.url,
          convertToMp3: true,
          bitrate: selectedBitrate,
          title: ($('dcMp3Title').value || target?.title || 'ThoTube Audio').trim(),
          author: ($('dcMp3Artist').value || target?.author || 'Tho Tube').trim(),
          thumbnail: thumb,
          format: 'mp3',
          quality: `${selectedBitrate} kbps`
        });
        setTab('queue');
      };

      const STATUS_LABELS = {
        queued: 'Đang chờ',
        downloading: 'Đang tải xuống',
        converting: 'Đang xuất MP3',
        completed: 'Hoàn thành',
        failed: 'Thất bại',
        cancelled: 'Đã hủy'
      };

      const renderQueue = () => {
        const countEl = $('dcQueueCount');
        if (countEl) countEl.textContent = String(mt.downloadManager.jobs.length);
        const list = $('dcQueueList');
        if (!list) return;
        if (!mt.downloadManager.jobs.length) {
          list.innerHTML = '<div class="sub-muted-note">Chưa có tác vụ tải hoặc chuyển đổi nào.</div>';
          return;
        }
        list.innerHTML = '';
        for (const job of mt.downloadManager.jobs) {
          const card = document.createElement('div');
          card.className = 'dc-job-card';
          const pct = Number.isFinite(job.percent) ? job.percent : 0;
          const speedTxt = job.bytesPerSec > 0 ? ` · ${mt.formatBytes(job.bytesPerSec)}/s` : '';
          const etaTxt = Number.isFinite(job.etaSec) && job.etaSec > 0 ? ` · ~${job.etaSec}s` : '';
          const sizeTxt = job.total > 0
            ? `${mt.formatBytes(job.received)} / ${mt.formatBytes(job.total)}`
            : (job.received > 0 ? mt.formatBytes(job.received) : '');
          card.innerHTML = `
            <div class="dc-job-top">
              <div class="dc-job-title"></div>
              <span class="dc-status-pill"></span>
            </div>
            <div class="dc-job-sub"></div>
            <div class="dc-progress"><div class="dc-progress-bar" style="width:${Math.max(0, Math.min(100, pct))}%"></div></div>
            <div class="dc-job-err sub-muted-note"></div>
            <div class="dc-job-actions"></div>
          `;
          card.querySelector('.dc-job-title').textContent = job.title;
          card.querySelector('.dc-status-pill').textContent = `${STATUS_LABELS[job.status] || job.status} ${pct}%`;
          card.querySelector('.dc-job-sub').textContent = [String(job.format || '').toUpperCase(), job.quality, sizeTxt].filter(Boolean).join(' · ') + speedTxt + etaTxt;
          const errEl = card.querySelector('.dc-job-err');
          errEl.textContent = job.error || '';
          errEl.classList.toggle('hidden', !job.error);
          const acts = card.querySelector('.dc-job-actions');

          if (job.status === 'downloading' || job.status === 'converting') {
            const bCancel = document.createElement('button');
            bCancel.type = 'button'; bCancel.className = 'pill-btn-sm danger'; bCancel.textContent = 'Hủy';
            bCancel.onclick = () => mt.downloadManager.cancel(job.id);
            acts.appendChild(bCancel);
          } else {
            if (job.status === 'completed' && job.offlineId) {
              const bPlay = document.createElement('button');
              bPlay.type = 'button'; bPlay.className = 'pill-btn-sm'; bPlay.textContent = 'Phát';
              bPlay.onclick = async () => {
                const rec = await mt.offlineStore.get(job.offlineId);
                if (!rec) { showToast('Không tìm thấy tệp ngoại tuyến.'); return; }
                const all = await mt.offlineStore.list();
                state.localQueue = all;
                state.localQueueIndex = Math.max(0, all.findIndex((x) => x.id === rec.id));
                closeSubModal();
                playLocalFile(rec);
              };
              const bSave = document.createElement('button');
              bSave.type = 'button'; bSave.className = 'pill-btn-sm'; bSave.textContent = 'Lưu Tệp';
              bSave.onclick = async () => {
                const rec = await mt.offlineStore.get(job.offlineId);
                if (!rec?.blob) { showToast('Không tìm thấy tệp.'); return; }
                const fname = job.fileName || mt.sanitizeFileName(rec.title, rec.format);
                const mode = await mt.saveBlobToDevice(rec.blob, fname);
                if (mode !== 'cancelled') showToast(`Đã xuất tệp: ${fname}`);
              };
              acts.append(bPlay, bSave);
            }
            if ((job.status === 'failed' || job.status === 'cancelled') && job.retryFn) {
              const bRetry = document.createElement('button');
              bRetry.type = 'button'; bRetry.className = 'pill-btn-sm'; bRetry.textContent = 'Thử lại';
              bRetry.onclick = () => mt.downloadManager.retry(job.id);
              acts.appendChild(bRetry);
            }
            const bDel = document.createElement('button');
            bDel.type = 'button'; bDel.className = 'pill-btn-sm danger'; bDel.textContent = 'Xóa';
            bDel.onclick = () => mt.downloadManager.remove(job.id);
            acts.appendChild(bDel);
          }
          list.appendChild(card);
        }
      };

      const renderOffline = async () => {
        const infoEl = $('dcStorageInfo');
        const listEl = $('dcOfflineList');
        if (!listEl) return;
        listEl.innerHTML = '<div class="sub-muted-note">Đang đọc kho ngoại tuyến...</div>';
        try {
          const [items, est] = await Promise.all([mt.offlineStore.list(), mt.offlineStore.estimate()]);
          if (infoEl) {
            infoEl.textContent = est.quota
              ? `Bộ nhớ ứng dụng: ${mt.formatBytes(est.usage)} / ${mt.formatBytes(est.quota)} · ${items.length} tệp ngoại tuyến`
              : `${items.length} tệp ngoại tuyến đang lưu`;
          }
          if (!items.length) {
            listEl.innerHTML = '<div class="sub-muted-note">Chưa có tệp nào được lưu trong Download Center.</div>';
            return;
          }
          listEl.innerHTML = '';
          for (const rec of items) {
            const card = document.createElement('div');
            card.className = 'dc-job-card';
            card.innerHTML = `
              <div class="dc-job-top">
                <div class="dc-job-title"></div>
                <span class="dc-status-pill"></span>
              </div>
              <div class="dc-job-sub"></div>
              <div class="dc-job-actions"></div>
            `;
            card.querySelector('.dc-job-title').textContent = rec.title;
            card.querySelector('.dc-status-pill').textContent = String(rec.format || '').toUpperCase();
            card.querySelector('.dc-job-sub').textContent = [rec.author, rec.quality, mt.formatBytes(rec.size), fmtMediaDur(rec.duration)].filter(Boolean).join(' · ');
            const acts = card.querySelector('.dc-job-actions');

            const bPlay = document.createElement('button');
            bPlay.type = 'button'; bPlay.className = 'pill-btn-sm'; bPlay.textContent = 'Phát';
            bPlay.onclick = () => {
              state.localQueue = items;
              state.localQueueIndex = Math.max(0, items.findIndex((x) => x.id === rec.id));
              closeSubModal();
              playLocalFile(rec);
            };
            acts.appendChild(bPlay);

            if (rec.format !== 'mp3') {
              const bMp3 = document.createElement('button');
              bMp3.type = 'button'; bMp3.className = 'pill-btn-sm'; bMp3.textContent = 'Xuất MP3';
              bMp3.onclick = async () => {
                const source = await readLocalEntry(rec);
                if (!source || !bMp3.isConnected) return;
                mt.downloadManager.startLocalConvert({
                  blob: source.blob,
                  bitrate: selectedBitrate,
                  title: rec.title,
                  artist: rec.author,
                  duration: rec.duration || 0,
                  thumbnail: rec.thumbnail || ''
                });
                setTab('queue');
              };
              acts.appendChild(bMp3);
            }

            const bSave = document.createElement('button');
            bSave.type = 'button'; bSave.className = 'pill-btn-sm'; bSave.textContent = 'Lưu Tệp';
            bSave.onclick = async () => {
              const fname = mt.sanitizeFileName(rec.title, rec.format || 'mp3');
              const source = await readLocalEntry(rec);
              if (!source) return;
              const mode = await mt.saveBlobToDevice(source.blob, fname);
              if (mode !== 'cancelled') showToast(`Đã xuất tệp: ${fname}`);
            };
            const bDel = document.createElement('button');
            bDel.type = 'button'; bDel.className = 'pill-btn-sm danger'; bDel.textContent = 'Xóa';
            bDel.onclick = async () => {
              await mt.offlineStore.remove(rec.id);
              renderOffline();
            };
            acts.append(bSave, bDel);
            listEl.appendChild(card);
          }
        } catch (err) {
          listEl.innerHTML = '<div class="sub-muted-note">Không thể đọc kho ngoại tuyến trên trình duyệt này.</div>';
        }
      };

      let completedCount = mt.downloadManager.jobs.filter(job => job.status === 'completed').length;
      const unsub = mt.downloadManager.subscribe(() => {
        const countEl = $('dcQueueCount');
        if (countEl) countEl.textContent = String(mt.downloadManager.jobs.length);
        if (activeTab === 'queue') renderQueue();
        const completed = mt.downloadManager.jobs.filter(job => job.status === 'completed').length;
        if (activeTab === 'offline' && completed !== completedCount) renderOffline();
        completedCount = completed;
      });

      setTab(defaultTab);
      return unsub;
    });
  }

  function openOfflineLibraryModal() {
    const mt = window.ThoTubeMedia;
    openSubModal('Nhạc của tôi', `
      <div class="library-intro"><strong>Hát từ tệp cá nhân</strong>
      <span>Chọn một hoặc nhiều bài từ ứng dụng Tệp. ThoTube không chèn quảng cáo vào tệp của bạn.</span></div>
      <div class="ctrl-row" style="gap:8px;">
        <button id="offPickFilesBtn" class="btn-primary-sm" type="button" style="flex:1;">+ Chọn tệp từ iPhone</button>
        <button id="offOpenDcBtn" class="btn-glass-sm" type="button">Download Center</button>
      </div>
      <div class="ctrl-row" style="gap:8px;">
        <button id="offShuffleBtn" class="btn-glass-sm" type="button" style="flex:1;"></button>
        <button id="offRepeatBtn" class="btn-glass-sm" type="button" style="flex:1;"></button>
      </div>
      <div class="ctrl-row" style="gap:8px;">
        <input id="offSearchInput" class="sub-input" style="flex:1;" type="search" maxlength="100" placeholder="Tìm tên bài hát hoặc video..." />
      </div>
      <div class="dc-tabs" id="offFilterRow">
        <button type="button" class="dc-tab active" data-off-filter="all">Tất cả</button>
        <button type="button" class="dc-tab" data-off-filter="audio">Nhạc</button>
        <button type="button" class="dc-tab" data-off-filter="video">Video</button>
        <button type="button" class="dc-tab" data-off-filter="queue">Hàng chờ</button>
      </div>
      <div id="offListWrap" class="dc-list"></div>
      <div class="notice-box" style="margin-top:4px;">
        MP3, M4A, AAC, WAV, MP4 và MOV tùy thiết bị. Chọn “Lưu offline” để nghe lại. Hãy giữ tệp gốc vì iOS có thể dọn bộ nhớ ứng dụng. Phát nền và khóa màn hình phụ thuộc iOS.
      </div>
    `, () => {
      let filterKind = 'all';
      const syncPlaybackModes = () => {
        syncLocalQueue();
        const repeatLabels = { none: 'Lặp: Tắt', all: 'Lặp: Danh sách', one: 'Lặp: 1 bài' };
        const shBtn = $('offShuffleBtn');
        const rpBtn = $('offRepeatBtn');
        shBtn.textContent = state.localShuffle ? 'Trộn bài: Bật' : 'Trộn bài: Tắt';
        shBtn.setAttribute('aria-pressed', String(state.localShuffle));
        rpBtn.textContent = repeatLabels[state.localRepeat] || repeatLabels.none;
        rpBtn.setAttribute('aria-pressed', String(state.localRepeat !== 'none'));
      };

      $('offPickFilesBtn').onclick = () => els.localAudioInput.click();
      $('offOpenDcBtn').onclick = () => openDownloadCenter(state.currentVideo, 'offline');
      $('offShuffleBtn').onclick = () => { state.localShuffle = !state.localShuffle; syncPlaybackModes(); };
      $('offRepeatBtn').onclick = () => {
        const order = ['none', 'all', 'one'];
        state.localRepeat = order[(order.indexOf(state.localRepeat) + 1) % order.length];
        syncPlaybackModes();
      };
      let debounce, catalogPromise, renderId = 0;
      const refresh = () => {
        catalogPromise = null;
        renderList();
      };
      $('offSearchInput').addEventListener('input', () => {
        clearTimeout(debounce);
        debounce = setTimeout(renderList, 170);
      });
      $('offFilterRow').querySelectorAll('[data-off-filter]').forEach((btn) => {
        btn.onclick = () => {
          filterKind = btn.dataset.offFilter;
          $('offFilterRow').querySelectorAll('[data-off-filter]').forEach((b) => b.classList.toggle('active', b === btn));
          renderList();
        };
      });

      const detectEntryKind = (entry) => {
        if (entry.kind === 'video' || entry.kind === 'audio') return entry.kind;
        const n = String(entry.name || entry.type || '').toLowerCase();
        return n.includes('video') || /\.(mp4|mov|m4v)$/.test(n) ? 'video' : 'audio';
      };

      const renderList = async () => {
        const wrap = $('offListWrap');
        if (!wrap) return;
        const fold = text => stripVietnameseDiacritics(text).trim().toLowerCase();
        const query = fold($('offSearchInput')?.value);
        let saved = [];
        if (mt?.offlineStore) {
          const sequence = ++renderId;
          try {
            catalogPromise ||= mt.offlineStore.list();
            saved = await catalogPromise;
          } catch (_) { catalogPromise = null; }
          if (sequence !== renderId || !wrap.isConnected) return;
        }
        const sessionItems = sessionFiles;
        const queueIndex = entry => state.localQueue.findIndex(it => it === entry || (it.id && it.id === entry.id));
        const combined = [
          ...sessionItems.map((file, idx) => ({ source: 'session', index: idx, entry: file, title: file.name.replace(/\.[^.]+$/, ''), author: 'Tệp vừa chọn', kind: detectEntryKind(file), size: file.size, format: (file.name.split('.').pop() || '').toUpperCase() })),
          ...saved.map((rec, idx) => ({ source: 'idb', index: idx, entry: rec, title: rec.title, author: rec.author || 'Đã lưu ngoại tuyến', kind: detectEntryKind(rec), size: rec.size, format: String(rec.format || '').toUpperCase(), duration: rec.duration || 0 }))
        ].filter((row) => {
          if (filterKind === 'queue') {
            if (queueIndex(row.entry) < 0) return false;
          } else if (filterKind !== 'all' && row.kind !== filterKind) return false;
          if (query && !fold(row.title).includes(query) && !fold(row.author).includes(query)) return false;
          return true;
        });

        if (filterKind === 'queue') combined.sort((a,b) => queueIndex(a.entry) - queueIndex(b.entry));
        if (!combined.length) {
          wrap.innerHTML = '<div class="sub-muted-note">Chưa có tệp phù hợp. Bấm "+ Chọn tệp từ iPhone" để mở nhiều bài MP3, M4A, WAV hoặc MP4.</div>';
          return;
        }
        wrap.innerHTML = '';
        for (const row of combined) {
          const isCurrent = state.playerMode === 'native' && (state.activeNativeFile === row.entry ||
            (row.entry.id && row.entry.id === state.activeNativeFile?.id));
          const card = document.createElement('div');
          card.className = 'dc-job-card' + (isCurrent ? ' active' : '');
          card.innerHTML = `
            <div class="dc-job-top">
              <div class="dc-job-title"></div>
              <span class="dc-status-pill"></span>
            </div>
            <div class="dc-job-sub"></div>
            <div class="dc-job-actions"></div>
          `;
          card.querySelector('.dc-job-title').textContent = (isCurrent ? '▶ ' : '') + row.title;
          card.querySelector('.dc-status-pill').textContent = `${row.kind === 'video' ? 'Video' : 'Nhạc'} · ${row.format || 'MEDIA'}`;
          card.querySelector('.dc-job-sub').textContent = [row.author, mt ? mt.formatBytes(row.size) : '', fmtMediaDur(row.duration)].filter(Boolean).join(' · ');
          const acts = card.querySelector('.dc-job-actions');

          const bPlay = document.createElement('button');
          bPlay.type = 'button'; bPlay.className = 'pill-btn-sm'; bPlay.textContent = 'Phát';
          bPlay.onclick = () => {
            if (filterKind !== 'queue') {
              state.localQueue = combined.filter(it=>it.source === row.source).map(it=>it.entry);
            }
            state.localQueueIndex = queueIndex(row.entry);
            closeSubModal();
            playLocalFile(row.entry);
          };
          acts.appendChild(bPlay);

          if (state.playerMode === 'native' && !isCurrent) {
            const next = document.createElement('button');
            next.type = 'button';
            next.className = 'pill-btn-sm queue-next';
            next.textContent = 'Hát tiếp';
            next.onclick = () => {
              if (state.playerMode !== 'native') return;
              const prior = queueIndex(row.entry);
              if (prior === state.localQueueIndex) return;
              if (prior >= 0) {
                state.localQueue.splice(prior,1);
                if (prior < state.localQueueIndex) state.localQueueIndex--;
              }
              state.localQueue.splice(state.localQueueIndex+1,0,row.entry);
              state.localShuffle = false;
              if (state.localRepeat === 'one') state.localRepeat = 'none';
              syncPlaybackModes();
              updateMediaSession(state.currentVideo.title,state.currentVideo.author);
              renderList();
              showToast('Tiếp theo · ' + row.title);
            };
            acts.appendChild(next);
          }

          if (row.source === 'session' && mt?.offlineStore) {
            const bKeep = document.createElement('button');
            bKeep.type = 'button'; bKeep.className = 'pill-btn-sm'; bKeep.textContent = 'Lưu offline';
            bKeep.onclick = async () => {
              bKeep.disabled = true;
              try {
                await mt.offlineStore.save({
                  id: 'local_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                  title: row.title,
                  author: 'Tệp trên iPhone',
                  kind: row.kind,
                  format: mt.inferExtension(row.entry.name, row.entry.type) || 'mp3',
                  quality: 'Gốc',
                  blob: row.entry
                });
                showToast('Đã lưu vào thư viện ngoại tuyến');
                refresh();
              } catch (err) {
                bKeep.disabled = false;
                showToast(err?.message || 'Không thể lưu ngoại tuyến');
              }
            };
            acts.appendChild(bKeep);
          }

          if (row.source === 'idb' && mt?.offlineStore) {
            const bSave = document.createElement('button');
            bSave.type = 'button'; bSave.className = 'pill-btn-sm'; bSave.textContent = 'Lưu Tệp';
            bSave.onclick = async () => {
              const fname = mt.sanitizeFileName(row.title, row.entry.format || 'mp3');
              const source = await readLocalEntry(row.entry);
              if (source) await mt.saveBlobToDevice(source.blob, fname);
            };
            const bDel = document.createElement('button');
            bDel.type = 'button'; bDel.className = 'pill-btn-sm danger'; bDel.textContent = 'Xóa';
            bDel.onclick = async () => {
              await mt.offlineStore.remove(row.entry.id);
              const i = queueIndex(row.entry);
              if (i >= 0 && i !== state.localQueueIndex) {
                state.localQueue.splice(i,1);
                if (i < state.localQueueIndex) state.localQueueIndex--;
                syncLocalQueue();
                if (state.playerMode === 'native') updateMediaSession(state.currentVideo.title,state.currentVideo.author);
              }
              refresh();
            };
            acts.append(bSave, bDel);
          }
          wrap.appendChild(card);
        }
      };

      syncPlaybackModes();
      renderList();
      const known = new Set(mt?.downloadManager.jobs.filter(job => job.status === 'completed').map(job => job.id));
      const unsubscribe = mt?.downloadManager.subscribe((jobs) => {
        if (jobs.some(job => job.status === 'completed' && !known.has(job.id))) {
          for (const job of jobs) if (job.status === 'completed') known.add(job.id);
          refresh();
        }
      });
      // Auto-advance and lock-screen controls can change tracks with the list open.
      const queuePlayer = els.localPlayer;
      queuePlayer.addEventListener('loadedmetadata', renderList);
      return () => {
        queuePlayer.removeEventListener('loadedmetadata', renderList);
        clearTimeout(debounce);
        renderId++;
        unsubscribe?.();
      };
    });
  }

  function handleFunctionAction(fn) {
    els.functionsModal.classList.add('hidden');
    switch (fn) {
      case 'diagnostics': return diagnostics.open();
      case 'pitch': {
        const canPitch = state.playerMode === 'native';
        openSubModal('Đổi tone bài hát (-6 .. +6)', `
          <div class="ctrl-row">
            <button id="pitchDown" class="btn-glass-sm" type="button"${canPitch ? '' : ' disabled'}>− 1 Tone</button>
            <strong id="pitchVal">${canPitch ? (state.pitch > 0 ? `+${state.pitch}` : state.pitch) : '0'}</strong>
            <button id="pitchUp" class="btn-glass-sm" type="button"${canPitch ? '' : ' disabled'}>+ 1 Tone</button>
          </div>
          ${canPitch ? '<button id="pitchReset" class="btn-glass-sm" type="button">Về tone gốc (0)</button>' : '<button id="pitchPickFile" class="studio-action" type="button">Chọn tệp nhạc trên iPhone</button>'}
          <div class="notice-box">
            ${canPitch
              ? 'Đổi tông cho tệp cục bộ dùng phương pháp thay đổi tốc độ lấy mẫu (resampling), nên nhịp điệu (tempo) sẽ thay đổi tương ứng.'
              : 'Chỉ hỗ trợ đổi tone khi phát <b>Nhạc Tệp iPhone</b>. Trình phát YouTube nhúng không cho phép chỉnh cao độ âm thanh.'}
          </div>
        `, () => {
          if (!canPitch) {
            $('pitchPickFile').onclick = () => els.localAudioInput.click();
            return;
          }
          const updatePitch = (p) => {
            state.pitch = Math.max(-6, Math.min(6, p));
            applyNativeRate();
            const actualRatio = els.localPlayer.playbackRate;
            if (!Number.isFinite(actualRatio) || actualRatio <= 0) return;
            $('pitchVal').textContent = state.pitch > 0 ? `+${state.pitch}` : `${state.pitch}`;
            syncToolHighlights();
          };
          $('pitchDown').onclick = () => updatePitch(state.pitch - 1);
          $('pitchUp').onclick = () => updatePitch(state.pitch + 1);
          $('pitchReset').onclick = () => updatePitch(0);
        });
        break;
      }

      case 'speed': {
        const ytRates = state.playerMode === 'yt' && ytPlayerReady
          ? (state.ytPlayer?.getAvailablePlaybackRates?.() || [0.5, 0.75, 1, 1.25, 1.5, 2])
          : null;
        const speedOptions = state.playerMode === 'yt'
          ? (ytRates?.length ? ytRates : [0.5, 0.75, 1, 1.25, 1.5, 2])
          : [0.5, 0.75, 0.9, 1.0, 1.15, 1.25, 1.5, 2.0];
        const liveSpeed = state.playerMode === 'yt' && ytPlayerReady
          ? (state.ytPlayer?.getPlaybackRate?.() || state.speed)
          : (state.playerMode === 'native' ? (state.pitch !== 0 ? 1.0 : els.localPlayer.playbackRate || state.speed) : state.speed);
        openSubModal('Tốc độ phát', `
          <div class="preset-grid">
            ${speedOptions.map((sp) =>
              `<button class="btn-glass-sm sp-opt${sp === liveSpeed ? ' active-opt' : ''}" data-sp="${sp}" type="button"${state.playerMode === 'none' ? ' disabled' : ''}>${sp}x</button>`
            ).join('')}
          </div>
          <div class="sub-muted-note">Đang áp dụng: <strong id="speedLabel">${liveSpeed}x</strong>${state.playerMode === 'none' ? ' (Mở video hoặc tệp để chỉnh)' : ''}</div>
        `, () => {
          document.querySelectorAll('.sp-opt').forEach((b) => {
            b.onclick = () => {
              const target = Number(b.dataset.sp);
              if (state.playerMode === 'yt') {
                const rates = state.ytPlayer?.getAvailablePlaybackRates?.() || [];
                if (!ytPlayerReady || !rates.includes(target)) {
                  return showToast('Video YouTube này không hỗ trợ tốc độ ' + target + 'x.');
                }
                state.ytPlayer.setPlaybackRate(target);
                const applied = state.ytPlayer.getPlaybackRate?.();
                state.speed = Number.isFinite(applied) ? applied : target;
              } else if (state.playerMode === 'native') {
                state.pitch = 0;
                state.speed = target;
                applyNativeRate();
                const applied = els.localPlayer.playbackRate;
                if (Math.abs(applied - target) > 0.05) {
                  return showToast('Trình phát không áp dụng được tốc độ ' + target + 'x.');
                }
                state.speed = applied;
                updateMediaPositionState();
              } else {
                return;
              }
              $('speedLabel').textContent = `${state.speed}x`;
              document.querySelectorAll('.sp-opt').forEach((opt) => opt.classList.toggle('active-opt', Number(opt.dataset.sp) === state.speed));
              syncToolHighlights();
              showToast(`Tốc độ: ${state.speed}x`);
            };
          });
        });
        break;
      }

      case 'eq':
        openAudioStudio();
        break;

      case 'lyrics':
        openSubModal('Lời bài hát', `
          <div class="ctrl-row">
            <input id="lyricsSearchInput" class="sub-input" type="text" value="${escapeHtml(state.currentVideo?.title || '')}" placeholder="Nhập tên bài hát..." enterkeyhint="search" />
            <button id="lyricsSearchBtn" class="btn-primary-sm" type="button">Tìm</button>
          </div>
          <div id="lyricsOutput" class="lyrics-box">Đang tìm...</div>
        `, () => {
          const inp = $('lyricsSearchInput');
          $('lyricsSearchBtn').onclick = () => fetchLyrics(inp.value);
          inp.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              fetchLyrics(inp.value);
              inp.blur();
            }
          });
          fetchLyrics(inp.value);
        });
        break;

      case 'livechat':
        if (!state.currentVideo?.videoId) {
          loadFeed(tab);
          showToast('Đã chuyển sang danh sách Livestream có chat trực tiếp');
        } else if (!state.currentVideo.isLive) {
          showToast('Video này không phải livestream trực tiếp nên không có khung chat.');
        } else {
          openLiveChat(state.currentVideo.videoId);
        }
        break;

      case 'theme':
        toggleTheme();
        showToast(state.theme === 'dark' ? 'Giao diện Tối' : 'Giao diện Sáng');
        break;

      case 'dubbing':
        openSubModal('Bản âm thanh / Ngôn ngữ', `
          <p class="sub-muted-note" style="margin:0;">Giao diện và chat đang đặt ưu tiên <b>Tiếng Việt (vi)</b>. YouTube IFrame API không cung cấp quyền chuyển luồng âm thanh từ bên ngoài — nếu video hỗ trợ nhiều ngôn ngữ, hãy bấm <b>⚙️ Cài đặt → Bản âm thanh</b> trực tiếp trên trình phát.</p>
          <p class="sub-muted-note" style="margin:0;">Với <b>Nhạc Tệp iPhone</b> (MP4/M4A nhiều rãnh âm thanh), trình phát gốc Safari tự hiển thị mục chọn ngôn ngữ nếu tệp có sẵn.</p>
        `);
        break;

      case 'playlist':
        openSubModal(`Danh sách phát (${state.playlist.length})`, `
          <div class="ctrl-row">
            <button id="addNowBtn" class="btn-primary-sm" type="button">+ Thêm bài đang phát</button>
            <button id="playNextPlBtn" class="btn-glass-sm" type="button">Phát bài tiếp</button>
          </div>
          <div class="ctrl-row" style="gap:8px;">
            <button id="togglePersonalizeBtn" class="btn-glass-sm" type="button" style="flex:1;"></button>
            <button id="clearWatchPrefsBtn" class="btn-glass-sm" type="button">Xóa lịch sử đề xuất</button>
          </div>
          <div id="plItems" style="display:flex;flex-direction:column;gap:8px;"></div>
        `, () => {
          const syncPersonalizeBtn = () => {
            const btn = $('togglePersonalizeBtn');
            if (!btn) return;
            btn.textContent = state.personalizeFeed
              ? 'Đề xuất theo lịch sử máy: Bật'
              : 'Đề xuất theo lịch sử máy: Tắt';
            btn.setAttribute('aria-pressed', String(state.personalizeFeed));
          };
          $('togglePersonalizeBtn').onclick = () => {
            state.personalizeFeed = !state.personalizeFeed;
            writeStorage('thotube_personalize', state.personalizeFeed ? '1' : null);
            syncPersonalizeBtn();
            showToast(state.personalizeFeed
              ? 'Đã bật đề xuất cục bộ (chỉ lưu trên thiết bị)'
              : 'Đã tắt đề xuất theo lịch sử xem');
          };
          $('clearWatchPrefsBtn').onclick = () => {
            clearLocalWatchPrefs();
            showToast('Đã xóa lịch sử sở thích cục bộ trên máy');
          };
          syncPersonalizeBtn();
          const renderPl = () => {
            els.subModalTitle.textContent = `Danh sách phát (${state.playlist.length})`;
            const wrap = $('plItems');
            if (!state.playlist.length) {
              wrap.innerHTML = '<div class="sub-muted-note">Chưa có bài hát nào được lưu.</div>';
              return;
            }
            wrap.innerHTML = '';
            state.playlist.forEach((it, idx) => {
              const isPlaying = state.currentVideo?.videoId === it.videoId;
              const row = document.createElement('div');
              row.className = 'ctrl-row pl-row' + (isPlaying ? ' active' : '');
              row.innerHTML = `
                <div style="flex:1;min-width:0;cursor:pointer;">
                  <div class="pl-title" style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
                  <div class="pl-sub sub-muted-note" style="font-size:11px;"></div>
                </div>
                <button class="pill-btn-sm danger" type="button">Xóa</button>
              `;
              row.querySelector('.pl-title').textContent = (isPlaying ? '▶ ' : '') + it.title;
              row.querySelector('.pl-sub').textContent = it.author || 'Tho Tube';
              row.firstElementChild.onclick = () => {
                els.subModal.classList.add('hidden');
                playYouTubeVideo(it);
              };
              row.querySelector('button').onclick = () => {
                state.playlist.splice(idx, 1);
                savePlaylist();
                renderPl();
              };
              wrap.appendChild(row);
            });
          };
          $('addNowBtn').onclick = () => {
            addCurrentToPlaylist();
            renderPl();
          };
          $('playNextPlBtn').onclick = () => {
            if (!playNextInPlaylist(false)) showToast('Danh sách phát đang trống');
            else els.subModal.classList.add('hidden');
          };
          renderPl();
        });
        break;

      case 'vocal':
        if (state.playerMode === 'native' && audioGraph.wiredEl !== els.localPlayer) setupWebAudioForNativePlayer();
        if (state.playerMode !== 'native' || !audioGraph.ctx) {
          state.vocalSuppress = false;
          syncToolHighlights();
          showToast('Giảm giọng (triệt tiêu trung tâm L−R) chỉ hoạt động với Nhạc Tệp iPhone.');
          break;
        }
        state.vocalSuppress = !state.vocalSuppress;
        applyDspToGraph();
        showToast(state.vocalSuppress ? 'Đã bật giảm giọng trung tâm (L − R)' : 'Đã tắt giảm giọng hát');
        break;

      case 'download':
        openDownloadCenter(state.currentVideo, 'mp4');
        break;

      case 'localfile':
        openOfflineLibraryModal();
        break;

      case 'sleep':
        openSubModal('Hẹn giờ tắt video', `
          <div class="preset-grid">
            ${[0, 15, 30, 45, 60, 90].map((m) =>
              `<button class="btn-glass-sm slp-btn" data-m="${m}" type="button">${m === 0 ? 'Tắt hẹn giờ' : `${m} phút`}</button>`
            ).join('')}
          </div>
          <div id="sleepStatusTxt" style="font-size:13px;color:#f59e0b;font-weight:600;"></div>
          <p class="sub-muted-note" style="margin:0;">Lưu ý iOS: Nếu khóa màn hình lâu, hệ thống có thể tạm ngưng bộ đếm JavaScript và sẽ tự đồng bộ dừng ngay khi mở lại ứng dụng.</p>
        `, () => {
          syncSleepTimer();
          document.querySelectorAll('.slp-btn').forEach((button) => {
            button.onclick = () => {
              const minutes = Number(button.dataset.m);
              clearInterval(state.sleepTimerId);
              state.sleepMinutes = minutes;
              sleepDeadline = minutes ? Date.now() + minutes * 60_000 : 0;
              els.tileSleep.classList.toggle('highlight', minutes > 0);
              if (minutes) state.sleepTimerId = setInterval(syncSleepTimer, 1000);
              syncSleepTimer();
              showToast(minutes ? 'Hẹn tắt sau ' + minutes + ' phút' : 'Đã tắt hẹn giờ');
            };
          });
        });
        break;

      case 'dual':
        state.dualOpen = !state.dualOpen;
        els.dualPane.classList.toggle('hidden', !state.dualOpen);
        els.tileDual.classList.toggle('highlight', state.dualOpen);
        if (state.dualOpen) {
          runDualSearch(els.dualSearchInput.value || 'karaoke');
          els.dualPane.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        } else dualAbortCtrl?.abort();
        break;

      case 'lock':
        els.childLockOverlay.classList.remove('hidden');
        showToast('Đã khóa cảm ứng trong app. Giữ nút mở khóa 1.4s');
        break;
    }
  }

  function openSettingsModal() {
    openSubModal(`Tho Tube Premium · ${APP_VERSION}`, `
      <section class="v4-options">
        <h3>Giao diện và phát video</h3>
        <div id="preferenceRows"></div>
        <h3>Sao lưu cài đặt</h3>
        <p>Chỉ lưu các tùy chọn trên và chế độ sáng tối. Tệp không chứa lịch sử hay dữ liệu cá nhân.</p>
        <div class="ctrl-row">
          <button id="exportPrefs" class="btn-glass-sm" type="button">Xuất tệp</button>
          <button id="importPrefs" class="btn-glass-sm" type="button">Nhập tệp</button>
          <input id="prefFile" hidden type="file" accept=".json,application/json">
        </div>
      </section>
      <details><summary>Hướng dẫn cài đặt và nguồn video</summary>
      <div style="font-size:12.5px;line-height:1.5;color:#d1d5db;">
        <b>1. Cài làm app chính thức trên iPhone (không cần máy tính, không hết hạn 7 ngày):</b><br/>
        Mở link Tho Tube PWA bằng <b>Safari</b> → bấm nút <b>Chia sẻ (□↑)</b> → chọn <b>Thêm vào Màn hình chính</b>.
      </div>
      <div style="font-size:12.5px;color:#d1d5db;margin-top:4px;">
        <b>2. Cloudflare Worker API (tùy chọn):</b><br/>
        Dán URL Worker riêng nếu muốn tìm kiếm ổn định không phụ thuộc server công cộng:
      </div>
      <input id="workerUrlInput" class="sub-input" type="url" value="${escapeHtml(state.workerUrl)}" placeholder="https://thotube-api.ten-ban.workers.dev" />
      <div class="ctrl-row">
        <button id="saveWorkerBtn" class="btn-primary-sm" type="button">Lưu cài đặt</button>
        <button id="clearWorkerBtn" class="btn-glass-sm" type="button">Mặc định</button>
      </div>
      </details>
    `, () => {
      wirePreferences();
      $('saveWorkerBtn').onclick = () => {
        const input = $('workerUrlInput').value.trim();
        const url = workerOrigin(input);
        if (input && !url) return showToast('Nhập URL HTTPS hợp lệ, không kèm tham số.');
        state.workerUrl = url;
        apiCache.clear();
        writeStorage('thotube_worker_url', url);
        els.subModal.classList.add('hidden');
        showToast('Đã lưu cài đặt API');
        loadFeed(state.category);
      };
      $('clearWorkerBtn').onclick = () => {
        state.workerUrl = '';
        writeStorage('thotube_worker_url', null);
        apiCache.clear();
        loadFeed(state.category);
        $('workerUrlInput').value = '';
        showToast('Đã khôi phục nguồn mặc định');
      };
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---- Event Wiring ----
  function openDonate() {
    const qr = els.donateModal.querySelector('img[data-src]');
    if (qr && !qr.hasAttribute('src')) qr.src = qr.dataset.src;
    els.donateModal.classList.remove('hidden');
  }

  function guardExternalLink(event) {
    const link = event.target.closest?.('a[target="_blank" i]');
    if (!link) return;
    if (event.isTrusted && link.protocol === 'https:' && !link.username && !link.password) {
      if (['watchOfficial','cmOpenYt','openYtFallbackLink','openLiveChatExternal','officialOffline'].includes(link.id) &&
          ['www.youtube.com','m.youtube.com','support.google.com'].includes(link.host)) return;
      if (link.id === 'approvedOpen') {
        const checked = window.ThoTubeMedia?.validateMediaUrl($('approvedUrl')?.value);
        if (checked?.ok && checked.url === link.href) return;
      }
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function wireEvents() {
    wireLocalTools();
    document.addEventListener('click', guardExternalLink, true);
    document.addEventListener('auxclick', guardExternalLink, true);
    document.addEventListener('visibilitychange', drainEnrichQueue);
    window.addEventListener('online', drainEnrichQueue);
    els.applyUpdateBtn.onclick = () => {
      if ((!state.waitingWorker && !nextRelease) || state.applyingUpdate) return;
      if (window.ThoTubeMedia?.downloadManager.jobs.some(job => ['queued','downloading','converting'].includes(job.status))) {
        showToast('Chờ tải hoặc chuyển đổi tệp hoàn tất trước khi cập nhật.');
        return;
      }
      if (state.playerMode === 'native') {
        showToast('Đóng tệp đang phát trước khi cập nhật.');
        return;
      }
      state.applyingUpdate = true;
      els.applyUpdateBtn.disabled = true;
      if (nextRelease) {
        rememberSession();
        location.reload();
        return;
      }
      state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => {
        state.applyingUpdate = false;
        els.applyUpdateBtn.disabled = false;
      }, 7000);
    };
    els.dismissUpdateBtn.onclick = () => els.updateBanner.classList.add('hidden');

    els.brandHomeBtn.onclick = () => {
      closeSearchMode(true);
      if (state.currentVideo && !state.isMinimized) minimizePlayer();
      loadFeed('home');
    };

    els.closeSearchBtn.onclick = () => {
      closeSearchMode(true);
      if (feedView.startsWith('search:')) loadFeed('home');
    };

    els.toggleSearchBtn.onclick = () => {
      if (els.searchBarWrap.classList.contains('hidden')) {
        openSearchMode();
      } else if (!els.searchSuggestions.classList.contains('hidden') && els.searchInput.value.trim()) {
        searchVideos(els.searchInput.value);
        els.searchInput.blur();
      } else {
        closeSearchMode();
      }
    };

    els.clearSearchBtn.onclick = () => {
      els.searchInput.value = '';
      els.searchSuggestions.classList.remove('hidden');
      renderSearchSuggestions('');
      els.searchInput.focus();
    };

    els.searchInput.addEventListener('focus', () => {
      if (document.body.classList.contains('search-mode')) {
        els.searchSuggestions.classList.remove('hidden');
        renderSearchSuggestions(els.searchInput.value);
      }
    });

    els.searchInput.addEventListener('input', () => {
      if (!els.searchSuggestions.classList.contains('hidden')) {
        renderSearchSuggestions(els.searchInput.value);
      }
    });

    els.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchVideos(els.searchInput.value);
        els.searchInput.blur();
      }
    });

    els.toggleThemeHeaderBtn.onclick = toggleTheme;

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.onclick = () => {
        closeSearchMode();
        if (chip.id === 'musicShortcut') return openConcerts();
        if (chip.id === 'libraryShortcut') return openOfflineLibraryModal();
        loadFeed(chip.dataset.cat);
      };
    });

    els.loadMoreBtn.onclick = loadMoreCards;
    let pendingScroll = false;
    const main = els.mainContent;
    main.addEventListener('scroll', () => {
      if (pendingScroll || loadingMore || els.feedLoadMoreWrap.classList.contains('hidden')) return;
      pendingScroll = true;
      requestAnimationFrame(() => {
        pendingScroll = false;
        if (main.scrollTop > 0 && main.scrollHeight - main.scrollTop - main.clientHeight < 480 &&
            els.feedLoadMoreWrap.getClientRects().length) loadMoreCards();
      });
    }, { passive: true });

    $('watchOfficial').onclick = event => {
      if (!event.isTrusted || state.playerMode !== 'yt' || !state.currentVideo?.videoId) return;
      const url = new URL('https://www.youtube.com/watch');
      url.searchParams.set('v',state.currentVideo.videoId);
      try {
        const sec = Math.floor(state.ytPlayer?.getCurrentTime?.());
        if (!state.currentVideo.isLive && Number.isFinite(sec) && sec > 0) url.searchParams.set('t',sec+'s');
        state.ytPlayer?.pauseVideo?.();
      } catch (_) {}
      event.currentTarget.href = url.href;
    };
    els.retryPlayerBtn.onclick = () => {
      if (concerts.includes(state.activeNativeFile)) return playLocalFile(state.activeNativeFile);
      if (state.currentVideo?.videoId) {
        mountYtPlayer(state.currentVideo.videoId, true, true);
      }
    };

    els.minimizeWatchBtn.onclick = minimizePlayer;
    let dragTitle = null;
    els.watchTitle.onpointerdown = e => {
      if (!prefs.swipe || !e.isPrimary) return;
      dragTitle = {x:e.clientX, y:e.clientY, id:e.pointerId};
      els.watchTitle.setPointerCapture(e.pointerId);
    };
    els.watchTitle.onpointercancel = () => { dragTitle = null; };
    els.watchTitle.onpointerup = e => {
      if (!dragTitle || dragTitle.id !== e.pointerId) return;
      const dy = e.clientY - dragTitle.y;
      if (dy > 56 && dy > Math.abs(e.clientX - dragTitle.x) * 1.5) minimizePlayer();
      dragTitle = null;
    };
    els.closeWatchBtn.onclick = closePlayer;
    els.miniPlayerInfo.onclick = restorePlayer;
    els.miniCloseBtn.onclick = closePlayer;
    els.miniPlayPauseBtn.onclick = () => {
      if (state.playerMode === 'yt' && state.ytPlayer) {
        try {
          const st = state.ytPlayer.getPlayerState();
          if (st === 1) state.ytPlayer.pauseVideo();
          else state.ytPlayer.playVideo();
        } catch (_) {}
      } else if (state.playerMode === 'native') {
        if (els.localPlayer.paused) playNative();
        else els.localPlayer.pause();
      }
    };

    phoneLandscape.addEventListener('change', (event) => {
      if (event.matches) enterInAppFullscreen();
      else if (!document.body.classList.contains('force-landscape')) exitInAppFullscreen();
    });
    els.watchFullscreenBtn.onclick = () => enterInAppFullscreen();
    els.watchRotateBtn.onclick = () => {
      if (matchMedia('(orientation: landscape)').matches) {
        enterInAppFullscreen(false);
        return;
      }
      enterInAppFullscreen(true);
      // CSS rotation is reversible even in a standalone PWA with portrait lock.
    };

    // VisualViewport sync for iPhone Safari dynamic toolbar & orientation changes
    let vpRaf = 0;
    const syncViewportMetrics = () => {
      cancelAnimationFrame(vpRaf);
      vpRaf = requestAnimationFrame(() => {
        const vv = window.visualViewport;
        const w = vv ? vv.width : window.innerWidth;
        const h = vv ? vv.height : window.innerHeight;
        document.documentElement.style.setProperty('--vvw', `${Math.round(w)}px`);
        document.documentElement.style.setProperty('--vvh', `${Math.round(h)}px`);
        if (matchMedia('(orientation: landscape)').matches && document.body.classList.contains('force-landscape')) {
          document.body.classList.remove('force-landscape');
        }
        if (document.body.classList.contains('search-mode')) syncSearchTop();
        applySavedFloatingPos();
      });
    };
    window.visualViewport?.addEventListener('resize', syncViewportMetrics);
    window.addEventListener('resize', syncViewportMetrics);
    window.addEventListener('orientationchange', syncViewportMetrics);

    // Aspect ratio mode toggle: FIT -> FILL -> ZOOM
    const aspectModes = ['fit', 'fill', 'zoom'];
    let aspectIdx = 0;
    const aspectBtn = $('watchAspectModeBtn');
    const applyAspectMode = (mode) => {
      document.body.classList.remove('video-fit', 'video-fill', 'video-zoom');
      document.body.classList.add(`video-${mode}`);
      if (aspectBtn) aspectBtn.textContent = `Tỷ lệ: ${mode.toUpperCase()}`;
    };
    applyAspectMode('fit');
    if (aspectBtn) {
      aspectBtn.onclick = () => {
        aspectIdx = (aspectIdx + 1) % aspectModes.length;
        const mode = aspectModes[aspectIdx];
        applyAspectMode(mode);
        showToast(mode === 'fit' ? 'Hiển thị vừa khung (FIT)' : mode === 'fill' ? 'Lấp đầy màn hình (FILL)' : 'Phóng to (ZOOM)');
      };
    }

    // Double-tap +-10s seek on native player
    let lastTapTime = 0;
    els.nativeVideoPlayer.addEventListener('touchend', (e) => {
      if (state.playerMode !== 'native' || !Number.isFinite(els.localPlayer.duration)) return;
      const now = Date.now();
      if (now - lastTapTime < 280) {
        const rect = els.localPlayer.getBoundingClientRect();
        const x = (e.changedTouches?.[0]?.clientX ?? rect.width / 2) - rect.left;
        const delta = x < rect.width / 2 ? -10 : 10;
        els.localPlayer.currentTime = Math.max(0, Math.min(els.localPlayer.duration, els.localPlayer.currentTime + delta));
        showToast(delta < 0 ? '« Tua lùi 10s' : 'Tua tới 10s »');
        lastTapTime = 0;
      } else {
        lastTapTime = now;
      }
    }, { passive: true });

    // Draggable Floating ThoTube Logo only when detached from bottomNav
    function applySavedFloatingPos() {
      const btn = els.floatingMenuBtn;
      if (!btn) return;
      if (btn.closest('#bottomNav')) {
        btn.style.transform = '';
        return;
      }
      const key = matchMedia('(orientation: landscape)').matches ? 'thotube_float_l' : 'thotube_float_p';
      try {
        const saved = JSON.parse(localStorage.getItem(key) || 'null');
        if (saved && Number.isFinite(saved.dx) && Number.isFinite(saved.dy)) {
          btn.style.transform = `translate3d(${saved.dx}px, ${saved.dy}px, 0)`;
        } else {
          btn.style.transform = '';
        }
      } catch (_) {}
    }
    (() => {
      const btn = els.floatingMenuBtn;
      if (!btn || btn.closest('#bottomNav')) return;
      let startX = 0, startY = 0, baseX = 0, baseY = 0, curX = 0, curY = 0, moved = false;
      const keyFor = () => matchMedia('(orientation: landscape)').matches ? 'thotube_float_l' : 'thotube_float_p';
      btn.addEventListener('pointerdown', (e) => {
        startX = e.clientX;
        startY = e.clientY;
        moved = false;
        try {
          const saved = JSON.parse(localStorage.getItem(keyFor()) || 'null');
          baseX = saved?.dx || 0;
          baseY = saved?.dy || 0;
        } catch (_) { baseX = 0; baseY = 0; }
        curX = baseX;
        curY = baseY;
        btn.setPointerCapture?.(e.pointerId);
      });
      btn.addEventListener('pointermove', (e) => {
        if (!startX && !startY) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (Math.hypot(dx, dy) > 6) moved = true;
        if (!moved) return;
        curX = Math.max(-(window.innerWidth - 68), Math.min(8, baseX + dx));
        curY = Math.max(-(window.innerHeight - 140), Math.min(48, baseY + dy));
        btn.style.transform = `translate3d(${curX}px, ${curY}px, 0)`;
      });
      btn.addEventListener('pointerup', () => {
        if (moved) {
          try { localStorage.setItem(keyFor(), JSON.stringify({ dx: Math.round(curX), dy: Math.round(curY) })); } catch (_) {}
          btn.dataset.justDragged = '1';
          setTimeout(() => { delete btn.dataset.justDragged; }, 80);
        }
        startX = 0;
        startY = 0;
      });
    })();
    syncViewportMetrics();
    els.exitFullscreenBtn.onclick = () => {
      exitInAppFullscreen();
      els.watchFullscreenBtn.focus({ preventScroll: true });
    };
    els.playLocalBtn.onclick = () => {
      if (state.playerMode !== 'native') return;
      if (els.localPlayer.paused) playNative();
      else els.localPlayer.pause();
    };
    els.watchPipBtn.onclick = async () => {
      const video = els.localPlayer;
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else if (video.requestPictureInPicture) await video.requestPictureInPicture();
        else if (video.webkitSupportsPresentationMode?.('picture-in-picture')) {
          video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
        }
      } catch (_) { showToast('Không thể mở cửa sổ nổi cho tệp này.'); }
    };

    function onMedia(event, handler) {
      for (const el of [els.nativeVideoPlayer, els.nativeAudioPlayer]) {
        el.addEventListener(event, () => {
          if (el === els.localPlayer && state.activeMediaUrl && state.playerMode === 'native') handler();
        });
      }
    }
    // Native video events: aspect ratio, buffering, background position & errors
    onMedia('loadedmetadata', () => {
      const vw = els.localPlayer.videoWidth;
      const vh = els.localPlayer.videoHeight;
      if (state.playerMode !== 'native') return;
      const audioOnly = state.audioOnly;
      $('audioDeck').classList.toggle('hidden', !audioOnly);
      els.localPlayer.controls = !audioOnly;
      if (audioOnly) els.watchPipBtn.classList.add('hidden');
      syncSeek();
      syncLocalQueue();
      if (vw && vh) {
        els.playerStage.dataset.aspect = vh > vw ? '9:16' : (vw / vh < 1.5 ? '4:3' : '16:9');
      }
      updateMediaPositionState();
    });
    onMedia('waiting', () => { setBuffering(true); waitForStream(); });
    for (const event of ['playing', 'pause', 'ended']) {
      onMedia(event, () => {
        if (state.playerMode !== 'native') return;
        setBuffering(false);
        clearTimeout(streamTimer);
        const playing = event === 'playing';
        if (playing) recoverAudio();
        else if (els.localPlayer.paused) cancelAudioRecovery();
        els.playLocalBtn.textContent = playing ? '⏸ Tạm dừng' : '▶ Phát tệp';
        syncMiniPlayback(playing);
        syncLocalQueue();
        updateMediaPositionState();
        if (event === 'pause') saveLocalPosition();
        if (event === 'ended') {
          if (loopEnd !== null) {
            els.localPlayer.currentTime = loopStart;
            playNative();
          } else playLocalQueueStep(1, true);
        }
      });
    }
    let lastPosSave = 0;
    onMedia('timeupdate', () => {
      if (state.playerMode !== 'native') return;
      const now = Date.now();
      const el = els.localPlayer;
      if (loopEnd !== null && !el.paused && !el.seeking && el.currentTime >= loopEnd) el.currentTime = loopStart;
      syncSeek();
      if (now - lastPosSave > 4000) {
        lastPosSave = now;
        saveLocalPosition();
        updateMediaPositionState();
      }
    });
    onMedia('seeked', updateMediaPositionState);
    onMedia('ratechange', updateMediaPositionState);
    onMedia('error', () => {
      if (concerts.includes(state.activeNativeFile)) return streamFailure();
      if (state.playerMode === 'native' && state.activeMediaUrl) showPlayerError('Không thể phát tệp này. Hãy dùng MP3, M4A, AAC, WAV hoặc MP4 trên iPhone.', null);
    });

    els.watchLiveChatBtn.onclick = () => {
      if (state.liveChatOpen && !state.liveChatCollapsed) {
        collapseLiveChat();
      } else if (state.currentVideo?.videoId) {
        openLiveChat(state.currentVideo.videoId);
      }
    };

    els.reloadLiveChatBtn.onclick = () => {
      if (state.currentVideo?.videoId) loadLiveChatIframe(state.currentVideo.videoId, true);
    };
    els.collapseLiveChatBtn.onclick = collapseLiveChat;
    els.collapsedLiveChatBar.onclick = () => {
      if (state.currentVideo?.videoId) openLiveChat(state.currentVideo.videoId);
    };

    els.watchSavePlaylistBtn.onclick = addCurrentToPlaylist;
    els.watchLyricsBtn.onclick = () => handleFunctionAction('lyrics');
    $('singBtn').onclick = () => {
      if (state.playerMode === 'native') return openOfflineLibraryModal();
      els.dualSearchInput.value = cleanLyricsQuery(state.currentVideo?.title || '').slice(0, 160);
      if (!state.dualOpen) {
        state.dualOpen = true;
        els.dualPane.classList.remove('hidden');
        els.tileDual.classList.add('highlight');
      }
      chooseSingMode('karaoke');
      els.dualPane.scrollIntoView({block:'start'});
    };
    for (const button of $('singModes').children)
      button.onclick = () => chooseSingMode(button.dataset.tone);
    els.watchDualBtn.onclick = () => handleFunctionAction('dual');
    if (els.watchDownloadBtn) els.watchDownloadBtn.onclick = () => openDownloadCenter(state.currentVideo, 'mp4');
    if (els.miniDownloadBtn) els.miniDownloadBtn.onclick = () => openDownloadCenter(state.currentVideo, 'mp4');

    els.dualSearchBtn.onclick = () => runDualSearch(els.dualSearchInput.value);
    els.dualSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runDualSearch(els.dualSearchInput.value);
    });
    els.closeDualPaneBtn.onclick = () => {
      dualAbortCtrl?.abort();
      state.dualOpen = false;
      els.dualPane.classList.add('hidden');
      els.tileDual.classList.remove('highlight');
    };

    els.floatingMenuBtn.onclick = () => {
      if (els.floatingMenuBtn.dataset.justDragged) return;
      els.functionsModal.classList.remove('hidden');
    };
    els.closeFunctionsBtn.onclick = () => els.functionsModal.classList.add('hidden');
    els.modalQuickSearchBtn.onclick = () => {
      els.functionsModal.classList.add('hidden');
      openSearchMode();
    };
    els.toggleBgInfoBtn.onclick = () => showToast('Phát nền tùy thuộc iOS, loại tệp và trình phát. YouTube có thể tạm dừng khi khóa máy.');

    document.querySelectorAll('.fn-tile').forEach((tile) => {
      tile.onclick = () => handleFunctionAction(tile.dataset.fn);
    });

    els.openDonateFromSheet.onclick = () => {
      els.functionsModal.classList.add('hidden');
      openDonate();
    };
    els.openSettingsFromSheet.onclick = () => {
      els.functionsModal.classList.add('hidden');
      openSettingsModal();
    };

    els.closeDonateBtn.onclick = () => els.donateModal.classList.add('hidden');
    els.closeDonateBtn2.onclick = () => els.donateModal.classList.add('hidden');
    const handle = $('studioHandle');
    let swipeStart = null;
    handle.addEventListener('pointerdown', event => {
      swipeStart = event.clientY;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointercancel', () => { swipeStart = null; });
    handle.addEventListener('pointerup', event => {
      if (swipeStart !== null && event.clientY - swipeStart > 48) els.closeSubModalBtn.click();
      swipeStart = null;
    });

    els.closeSubModalBtn.onclick = closeSubModal;

    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target !== bd) return;
        if (bd === els.subModal) closeSubModal();
        else bd.classList.add('hidden');
      });
    });

    document.querySelectorAll('.copy-pill').forEach((btn) => {
      btn.onclick = async () => {
        const val = btn.dataset.copy;
        try {
          await navigator.clipboard.writeText(val);
          showToast(`Đã sao chép: ${val}`);
        } catch (_) {
          showToast(val);
        }
      };
    });

    document.querySelectorAll('.nav-item[data-tab]').forEach((item) => {
      item.onclick = () => {
        const tab = item.dataset.tab;
        if (tab === 'home') {
          closeSearchMode();
          if (state.currentVideo && !state.isMinimized) minimizePlayer();
          loadFeed('home');
        } else if (tab === 'live' || tab === 'karaoke') {
          closeSearchMode();
          if (state.currentVideo && !state.isMinimized) minimizePlayer();
          loadFeed(tab);
        } else if (tab === 'playlist') {
          handleFunctionAction('playlist');
        } else if (tab === 'donate') {
          openDonate();
        }
      };
    });

    window.addEventListener('popstate', () => {
      if (state.inAppFullscreen) exitInAppFullscreen();
      else if (state.currentVideo && !state.isMinimized) minimizePlayer();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      if (state.inAppFullscreen) {
        exitInAppFullscreen();
      } else if (!els.functionsModal.classList.contains('hidden')) {
        els.functionsModal.classList.add('hidden');
      } else if (!els.subModal.classList.contains('hidden')) {
        closeSubModal();
      } else if (!els.donateModal.classList.contains('hidden')) {
        els.donateModal.classList.add('hidden');
      } else if (state.currentVideo && !state.isMinimized) {
        minimizePlayer();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        saveCurrentPosition();
        stopResumeTracker();
        saveLocalPosition();
        return;
      }
      syncSleepTimer();
      if (state.playerMode === 'native') {
        cancelAudioRecovery();
        recoverAudio();
        updateMediaPositionState();
      } else if (state.playerMode === 'yt' && ytPlayerReady && state.ytPlayer.getPlayerState?.() === 1) {
        startResumeTracker();
      }
    });
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      syncSleepTimer();
      if (state.playerMode === 'yt' && ytPlayerReady) {
        if (state.ytPlayer.getPlayerState?.()===1) startResumeTracker();
        else checkStream(3500);
        return;
      }
      if (state.playerMode !== 'native') return;
      cancelAudioRecovery();
      recoverAudio();
      updateMediaPositionState();
    });
    window.addEventListener('pagehide', () => {
      cancelStallCheck();
      stopResumeTracker();
      saveCurrentPosition();
      saveLocalPosition();
    });

    let holdTimer = null;
    const startHold = () => {
      if (holdTimer) return;
      els.unlockHoldBtn.classList.add('holding');
      holdTimer = setTimeout(() => {
        holdTimer = null;
        els.unlockHoldBtn.classList.remove('holding');
        els.childLockOverlay.classList.add('hidden');
        showToast('Đã mở khóa màn hình');
      }, 1400);
    };
    const cancelHold = () => {
      clearTimeout(holdTimer);
      holdTimer = null;
      els.unlockHoldBtn.classList.remove('holding');
    };
    els.unlockHoldBtn.addEventListener('pointerdown', startHold);
    els.unlockHoldBtn.addEventListener('pointerup', cancelHold);
    els.unlockHoldBtn.addEventListener('pointercancel', cancelHold);
    els.unlockHoldBtn.addEventListener('touchstart', startHold, { passive: true });
    els.unlockHoldBtn.addEventListener('touchend', cancelHold);
    els.unlockHoldBtn.addEventListener('touchcancel', cancelHold);
    els.unlockHoldBtn.addEventListener('mouseleave', cancelHold);

    els.localAudioInput.addEventListener('change', (e) => {
      const files = [...(e.target.files || [])];
      if (files.length) {
        sessionFiles = files;
        state.localQueue = files.slice();
        state.localQueueIndex = 0;
        playLocalFile(files[0]);
        if (els.subModal.classList.contains('audio-studio') && !els.subModal.classList.contains('hidden')) openAudioStudio();
        else if (!els.subModal.classList.contains('hidden')) closeSubModal();
      }
      e.target.value = '';
    });
  }

  // Only predefined labels and bounded integer codes may cross the report boundary.
  const diagnostics = (() => {
    const key='thotube_diagnostics_v1', limit=120, duration=15*60000, lifetime=86400000;
    const labels={
      start:'Bắt đầu',stop:'Dừng ghi',reload:'Mở lại ứng dụng',online:'Có mạng',offline:'Mất mạng',
      change:'Kết nối thay đổi',hidden:'Ứng dụng bị ẩn',visible:'Ứng dụng hiện lại',
      hide:'Rời trang',restore:'Khôi phục trang',wide:'Màn hình ngang',tall:'Màn hình dọc',
      full:'Toàn màn hình',exit:'Thoát toàn màn hình',mini:'Thu nhỏ',normal:'Mở trình phát',
      yt:'YouTube',native:'Tệp cá nhân',none:'Không mở video',play:'Đang phát',pause:'Tạm dừng',
      buffer:'Chờ tải',stuck:'Vị trí phát không tiến trong 8 giây',recover:'Thử tiếp tục phát',
      ended:'Hết bài',player:'Lỗi trình phát',youtube:'Mã lỗi YouTube',media:'Mã lỗi tệp',
      audio:'Bộ xử lý âm thanh bị gián đoạn',sound:'Bộ xử lý âm thanh hoạt động',
      feed:'API danh sách',comments:'API bình luận',channel:'API kênh',metadata:'API video',lyrics:'API lời bài hát',
      timeout:'Quá thời gian chờ',connection:'Yêu cầu thất bại',fallback:'Danh sách dự phòng',
      js:'Lỗi ứng dụng',reject:'Tác vụ không hoàn tất',standalone:'Mở từ màn hình chính',browser:'Trình duyệt'
    };
    const allowed=name=>typeof name==='string' && Object.hasOwn(labels,name);
    const validCode=n=>Number.isInteger(n) && n>=0 && n<=599;
    let log=null, timer, monitor, previous, sync;
    function read(){
      try {
        const v=JSON.parse(sessionStorage.getItem(key));
        if (!v) return;
        if (v.version!==APP_VERSION || !Number.isSafeInteger(v.start) || v.start>Date.now() ||
            Date.now()-v.start>=lifetime || typeof v.active!=='boolean' || !Array.isArray(v.rows) ||
            v.rows.length>limit || !v.rows.every(r=>Array.isArray(r) && r.length===3 &&
              Number.isInteger(r[0]) && r[0]>=0 && r[0]<=900 && allowed(r[1]) && validCode(r[2]))) {
          sessionStorage.removeItem(key); return;
        }
        log={version:APP_VERSION,start:v.start,active:v.active,rows:v.rows};
      } catch {}
    }
    function persist(){
      try {
        if (log) sessionStorage.setItem(key,JSON.stringify(log));
        else sessionStorage.removeItem(key);
      } catch {}
    }
    function arm(){
      clearTimeout(timer);clearInterval(monitor);previous=null;
      $('diagTile')?.classList.toggle('diag-active',!!log?.active);
      $('floatingMenuBtn')?.classList.toggle('diag-active',!!log?.active);
      if (log) {
        timer=setTimeout(()=>{timer=0;expire();if(log && !timer) arm();},Math.max(1,log.start+(log.active?duration:lifetime)-Date.now()));
        if (log.active) monitor=setInterval(probe,4000);
      }
      sync?.();
    }
    function expire(){
      if (!log) return;
      const age=Date.now()-log.start;
      if (age<0 || age>=lifetime) log=null;
      else if (log.active && age>=duration) log.active=false;
      else return;
      persist();arm();
    }
    function record(name,code=0){
      if (!log?.active) return;
      expire();
      if (!log?.active || !allowed(name)) return;
      if (['play','pause','buffer','ended','native','yt','none'].includes(name)) previous=null;
      const sec=Math.max(0,Math.min(900,Math.floor((Date.now()-log.start)/1000)));
      const n=validCode(code)?code:0, last=log.rows.at(-1);
      if (last && last[0]===sec && last[1]===name && last[2]===n) return;
      log.rows.push([sec,name,n]);
      if (log.rows.length>limit) log.rows.shift();
      persist();
    }
    function probe(){
      expire();
      if (!log?.active || document.hidden) { previous=null; return; }
      try {
        const yt=state.playerMode==='yt';
        const el=yt?state.ytPlayer:els.localPlayer;
        const running=yt?el?.getPlayerState?.()===1:state.playerMode==='native' && !el.paused && !el.ended && !el.seeking;
        if (!running) { previous=null; return; }
        const pos=yt?el.getCurrentTime():el.currentTime;
        if (!Number.isFinite(pos)) return;
        if (!previous || previous.el!==el || previous.pos!==pos) previous={el,pos,at:Date.now()};
        else if (!previous.warned && Date.now()-previous.at>=8000) {
          previous.warned=true;record('stuck');
        }
      } catch { previous=null; }
    }
    function snapshot(){
      record(navigator.onLine===false?'offline':'online');
      record(document.hidden?'hidden':'visible');
      record(matchMedia('(orientation: landscape)').matches?'wide':'tall');
      record(navigator.standalone || matchMedia('(display-mode: standalone)').matches?'standalone':'browser');
      record(state.playerMode);
      if (state.playerMode==='native') record(els.localPlayer.paused?'pause':'play');
      if (state.playerMode==='yt') {
        try {record(({1:'play',2:'pause',3:'buffer'})[state.ytPlayer?.getPlayerState?.()]);} catch {}
      }
    }
    function api(url,err){
      if (!log?.active) return;
      const path=String(url).split('?')[0];
      const group=path.includes('/comments/')?'comments':path.includes('/channels/')?'channel':
        path.includes('lrclib.net')?'lyrics':path.includes('/videos/') || String(url).includes('action=video')?'metadata':'feed';
      record(group,err?.status);
      if (!err?.status) record(err?.name==='TimeoutError'?'timeout':'connection');
    }
    function init(){
      read();expire();arm();
      if (log?.active) { record('reload');snapshot(); }
      for (const name of ['online','offline','pagehide','pageshow','error','unhandledrejection']) {
        window.addEventListener(name,e=>{
          expire();
          if (name==='pageshow' && !e.persisted) return;
          if (name==='pagehide' || name==='pageshow') previous=null;
          record(({pagehide:'hide',pageshow:'restore',error:'js',unhandledrejection:'reject'})[name] || name);
        });
      }
      document.addEventListener('visibilitychange',()=>{
        previous=null;expire();record(document.hidden?'hidden':'visible');
      });
      navigator.connection?.addEventListener?.('change',()=>record('change'));
      matchMedia('(orientation: landscape)').addEventListener('change',e=>record(e.matches?'wide':'tall'));
      for (const [event,name] of Object.entries({playing:'play',pause:'pause',waiting:'buffer',ended:'ended',error:'media'})) {
        for (const el of [els.nativeAudioPlayer,els.nativeVideoPlayer]) el.addEventListener(event,()=>{
          if (el===els.localPlayer && state.playerMode==='native' && state.activeMediaUrl) record(name,event==='error'?els.localPlayer.error?.code:0);
        });
      }
    }
    function report(){
      return ['ThoTube Premium '+APP_VERSION+' • Chẩn đoán lỗi',
        'Thời gian tính từ lúc bật ghi. Mã số sau API là trạng thái HTTP.',
        ...log.rows.map(([s,name,code])=>'+'+s+'s  '+labels[name]+(code?' ('+code+')':''))].join('\n');
    }
    function open(){
      expire();
      openSubModal('Chẩn đoán lỗi',`
        <section class="diag">
          <div class="diag-head"><b id="diagStatus"></b><p id="diagHint"></p></div>
          <p>Chỉ ghi trạng thái phát, mạng, màn hình và mã lỗi. Không ghi âm, tên tệp, nội dung hoặc liên kết. Không tự gửi báo cáo.</p>
          <button id="diagToggle" type="button"></button>
          <div id="diagResult" hidden>
            <label for="diagPreview">Xem trước báo cáo</label>
            <textarea id="diagPreview" readonly spellcheck="false"></textarea>
            <button type="button" id="diagShare">Chia sẻ báo cáo</button>
            <div class="diag-row"><button type="button" id="diagSave">Lưu tệp .txt</button><button type="button" id="diagCopy">Sao chép</button></div>
          </div>
          <button id="diagClear" type="button">Xóa nhật ký</button>
          <div role="status" id="diagNotice"></div>
          <small>Giữ tối đa 120 sự kiện trong thẻ này. Nhật ký hết hạn sau 24 giờ. Tệp đã xuất do bạn quản lý.</small>
        </section>`,()=>{
        els.subModalBody.scrollTop=0;
        els.subModal.querySelector('.sub-sheet').scrollTop=0;
        const preview=$('diagPreview'), notice=$('diagNotice'),toggle=$('diagToggle');
        const share=$('diagShare'),clear=$('diagClear');
        const file=()=>new File([preview.value],'ThoTube-'+APP_VERSION+'-bao-cao.txt',{type:'text/plain'});
        sync=()=>{
          const active=!!log?.active;
          $('diagStatus').textContent=active?'Đang ghi · tối đa 15 phút':log?'Đã dừng · '+log.rows.length+' sự kiện':'Chưa ghi nhật ký';
          $('diagHint').textContent=active?'Đóng bảng này và thao tác để gặp lại lỗi. Sau đó quay lại đây để dừng ghi.':log?'Kiểm tra nội dung bên dưới rồi chọn cách gửi cho người hỗ trợ.':'Bắt đầu ghi trước khi thử lại thao tác gặp lỗi.';
          toggle.hidden=!!log && !active;
          toggle.textContent=active?'Dừng và xem báo cáo':'Bắt đầu ghi';
          clear.hidden=!log;
          $('diagResult').hidden=active || !log;
          share.hidden=typeof navigator.share!=='function';
          preview.value=log && !active?report():'';
          notice.textContent='';
        };
        sync();
        toggle.onclick=()=>{
          if (log?.active) {record('stop');if(log) log.active=false;}
          else if (!log) {
            log={version:APP_VERSION,start:Date.now(),rows:[],active:true};
            record('start');snapshot();
          }
          persist();arm();
        };
        clear.onclick=()=>{log=null;persist();arm();notice.textContent='Đã xóa nhật ký trong ứng dụng.';};
        share.onclick=async()=>{
          expire();if (!preview.value) return;
          try {
            const files=[file()];
            await navigator.share(navigator.canShare?.({files})?{files}:{text:preview.value});
          } catch(e) {
            if (e.name!=='AbortError') notice.textContent='Không thể chia sẻ. Hãy lưu tệp hoặc sao chép.';
          }
        };
        $('diagSave').onclick=()=>{
          expire();if (!preview.value) return;
          const f=file(),a=document.createElement('a');
          a.href=URL.createObjectURL(f);a.download=f.name;
          document.body.append(a);a.click();a.remove();
          setTimeout(()=>URL.revokeObjectURL(a.href),60000);
        };
        $('diagCopy').onclick=async()=>{
          expire();if (!preview.value) return;
          try { await navigator.clipboard.writeText(preview.value);notice.textContent='Đã sao chép báo cáo.'; }
          catch {preview.focus();preview.select();notice.textContent='Chạm giữ để sao chép nội dung.';}
        };
        return ()=>{sync=null;preview.value='';};
      });
    }
    return {init,open,record,api};
  })();

  // ---- Init ----
  diagnostics.init();
  if (navigator.connection?.saveData || navigator.deviceMemory <= 2) {
    document.documentElement.classList.add('reduce-effects');
  }
  initServiceWorker();
  initNetworkStatus();
  applyPreferences();
  wireEvents();
  restoreSession();
})();
