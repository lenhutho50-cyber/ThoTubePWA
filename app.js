(() => {
  'use strict';

  const APP_VERSION = '2.0.0';
  const DEFAULT_INVIDIOUS_POOL = ['https://yt.chocolatemoo53.com'];
  const EQ_FREQS = [60, 230, 910, 3600, 7500, 14000];
  const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '7.5kHz', '14kHz'];
  const SPAM_REGEX = /\b(xổ số|kqxs|soi cầu|lô đề|tài xỉu|nổ hũ|bắn cá|cá độ)\b/i;

  const FALLBACK_FEED = [
    { videoId: 'jfKfPfyJRdk', title: 'lofi hip hop radio - beats to relax/study to', author: 'Lofi Girl', isLive: true, lengthSeconds: 0, viewText: 'Đang phát trực tiếp' },
    { videoId: '4xDzrJKXOOY', title: 'synthwave radio - chill synth / retro beats', author: 'Lofi Girl', isLive: true, lengthSeconds: 0, viewText: 'Đang phát trực tiếp' },
    { videoId: '5qap5aO4i9A', title: 'Nhạc Thư Giãn Không Lời Piano & Acoustic', author: 'Chill Vibes VN', isLive: false, lengthSeconds: 3600, viewText: '' },
    { videoId: 'DWcJFNfaw9c', title: 'Relaxing Guitar & Ambient Music Mix', author: 'Acoustic Garden', isLive: false, lengthSeconds: 2420, viewText: '' }
  ];

  const state = {
    theme: localStorage.getItem('thotube_theme') || 'dark',
    category: 'home',
    currentVideo: null,
    playerMode: 'none', // 'yt' | 'native'
    isMinimized: false,
    inAppFullscreen: false,
    speed: 1.0,
    pitch: 0,
    eqPreset: 'Mặc định',
    eqBands: [0, 0, 0, 0, 0, 0],
    vocalSuppress: false,
    liveChatOpen: false,
    liveChatCollapsed: false,
    dualOpen: false,
    sleepMinutes: 0,
    sleepSecondsLeft: 0,
    sleepTimerId: null,
    playlist: loadJson('thotube_playlist', []),
    workerUrl: (localStorage.getItem('thotube_worker_url') || '').trim(),
    apiInstances: [...DEFAULT_INVIDIOUS_POOL],
    ytReady: false,
    ytPlayer: null,
    pendingYtId: null,
    feedItems: [],
    visibleCount: 12,
    savedScrollY: 0,
    activeBlobUrl: null,
    waitingWorker: null,
    reloadingForUpdate: false
  };

  let feedAbortCtrl = null;
  let resumeTimer = null;

  const audioGraph = {
    ctx: null,
    src: null,
    filters: [],
    dryGain: null,
    wetGain: null,
    wiredEl: null
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    offlineBanner: $('offlineBanner'),
    updateBanner: $('updateBanner'),
    applyUpdateBtn: $('applyUpdateBtn'),
    dismissUpdateBtn: $('dismissUpdateBtn'),
    iosInstallBanner: $('iosInstallBanner'),
    dismissInstallBanner: $('dismissInstallBanner'),
    brandHomeBtn: $('brandHomeBtn'),
    searchBarWrap: $('searchBarWrap'),
    searchInput: $('searchInput'),
    clearSearchBtn: $('clearSearchBtn'),
    toggleSearchBtn: $('toggleSearchBtn'),
    toggleThemeHeaderBtn: $('toggleThemeHeaderBtn'),
    chipsBar: $('chipsBar'),
    mainContent: $('mainContent'),
    watchSection: $('watchSection'),
    playerStage: $('playerStage'),
    ytPlayerMount: $('ytPlayerMount'),
    nativeVideoPlayer: $('nativeVideoPlayer'),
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
    watchRotateBtn: $('watchRotateBtn'),
    watchPipBtn: $('watchPipBtn'),
    watchSavePlaylistBtn: $('watchSavePlaylistBtn'),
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
    tileTheme: $('tileTheme'),
    tileVocal: $('tileVocal'),
    tileSleep: $('tileSleep'),
    tileDual: $('tileDual')
  };

  function loadJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || '') || fallback;
    } catch (_) {
      return fallback;
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2400);
  }

  function applyTheme(theme) {
    state.theme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('thotube_theme', state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = state.theme === 'dark' ? '#0f0f0f' : '#ffffff';
    els.tileTheme.classList.toggle('highlight', state.theme === 'dark');
    if (state.liveChatOpen && state.currentVideo?.videoId) {
      loadLiveChatIframe(state.currentVideo.videoId);
    }
  }

  // ---- Service Worker & Auto-Update Lifecycle ----
  function initServiceWorker() {
    if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      if (reg.waiting) {
        state.waitingWorker = reg.waiting;
        els.updateBanner.classList.remove('hidden');
      }
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            state.waitingWorker = nw;
            els.updateBanner.classList.remove('hidden');
          }
        });
      });
    }).catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (state.reloadingForUpdate) return;
      state.reloadingForUpdate = true;
      window.location.reload();
    });
  }

  function initNetworkStatus() {
    const sync = () => {
      els.offlineBanner.classList.toggle('hidden', navigator.onLine !== false);
    };
    window.addEventListener('online', () => {
      sync();
      showToast('Đã kết nối lại mạng');
    });
    window.addEventListener('offline', sync);
    sync();
  }

  function checkIosInstallBanner() {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = window.navigator.standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches;
    const dismissed = localStorage.getItem('thotube_install_dismissed') === '1';
    if (isIos && !isStandalone && !dismissed) {
      els.iosInstallBanner.classList.remove('hidden');
    }
  }

  // ---- API Helpers with AbortController ----
  async function fetchJsonWithTimeout(url, timeoutMs = 5500, externalSignal = null) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(timer);
        throw new DOMException('Aborted', 'AbortError');
      }
      externalSignal.addEventListener('abort', () => ctrl.abort(), { once: true });
    }
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function apiGet(action, params = {}, signal = null) {
    if (state.workerUrl) {
      const qs = new URLSearchParams({ action, ...params }).toString();
      return await fetchJsonWithTimeout(`${state.workerUrl.replace(/\/$/, '')}?${qs}`, 7000, signal);
    }

    let path = '';
    if (action === 'trending') {
      path = `/api/v1/trending?region=${encodeURIComponent(params.region || 'VN')}${params.type ? `&type=${encodeURIComponent(params.type)}` : ''}`;
    } else if (action === 'search') {
      path = `/api/v1/search?q=${encodeURIComponent(params.q || '')}&region=VN${params.features ? `&features=${encodeURIComponent(params.features)}` : ''}`;
    }

    for (const base of state.apiInstances) {
      try {
        return await fetchJsonWithTimeout(`${base}${path}`, 5000, signal);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
      }
    }

    try {
      const list = await fetchJsonWithTimeout('https://api.invidious.io/instances.json?sort_by=health', 5000, signal);
      const candidates = list
        .filter(([, meta]) => meta && meta.api && meta.type === 'https')
        .slice(0, 8)
        .map(([domain]) => `https://${domain}`);
      for (const base of candidates) {
        try {
          const data = await fetchJsonWithTimeout(`${base}${path}`, 4000, signal);
          if (!state.apiInstances.includes(base)) state.apiInstances.unshift(base);
          return data;
        } catch (e) {
          if (e.name === 'AbortError') throw e;
        }
      }
    } catch (e) {
      if (e.name === 'AbortError') throw e;
    }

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

  function formatViews(raw) {
    if (raw.viewText) return raw.viewText;
    if (raw.viewCountText) return raw.viewCountText;
    const n = Number(raw.viewCount);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace('.0', '')} Tr lượt xem`;
    if (n >= 1000) return `${Math.round(n / 1000)} N lượt xem`;
    return `${n} lượt xem`;
  }

  function normalizeItem(raw) {
    if (!raw || !raw.videoId) return null;
    const title = String(raw.title || '').trim();
    if (!title || SPAM_REGEX.test(title)) return null;
    const isLive = raw.liveNow === true || raw.isLive === true || (raw.lengthSeconds === 0 && /trực tiếp|live/i.test(title));
    return {
      videoId: raw.videoId,
      title,
      author: raw.author || '',
      isLive,
      lengthSeconds: Number(raw.lengthSeconds || 0),
      viewText: formatViews(raw),
      publishedText: raw.publishedText || ''
    };
  }

  function dedupeItems(items) {
    const seen = new Set();
    return items.filter((it) => {
      if (!it || seen.has(it.videoId)) return false;
      seen.add(it.videoId);
      return true;
    });
  }

  function renderSkeletonFeed(count = 6) {
    els.videoGrid.innerHTML = '';
    els.feedLoadMoreWrap.classList.add('hidden');
    for (let i = 0; i < count; i++) {
      const sk = document.createElement('div');
      sk.className = 'skeleton-card';
      sk.innerHTML = '<div class="skeleton-thumb"></div><div class="skeleton-line"></div><div class="skeleton-line short"></div>';
      els.videoGrid.appendChild(sk);
    }
  }

  async function loadFeed(category) {
    if (feedAbortCtrl) feedAbortCtrl.abort();
    feedAbortCtrl = new AbortController();
    const signal = feedAbortCtrl.signal;

    state.category = category;
    state.visibleCount = 12;
    document.querySelectorAll('.chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.cat === category);
    });
    els.feedStatus.classList.add('hidden');
    renderSkeletonFeed(6);

    try {
      let rawList = [];
      if (category === 'home') {
        rawList = await apiGet('trending', { region: 'VN' }, signal);
      } else if (category === 'music') {
        rawList = await apiGet('trending', { region: 'VN', type: 'Music' }, signal);
      } else if (category === 'live') {
        rawList = await apiGet('search', { q: 'trực tiếp việt nam', features: 'live' }, signal);
      } else if (category === 'karaoke') {
        rawList = await apiGet('search', { q: 'karaoke beat chuẩn' }, signal);
      } else if (category === 'nhactre') {
        rawList = await apiGet('search', { q: 'nhạc trẻ mới nhất' }, signal);
      } else if (category === 'bolero') {
        rawList = await apiGet('search', { q: 'bolero trữ tình' }, signal);
      }
      const items = dedupeItems((Array.isArray(rawList) ? rawList : []).map(normalizeItem).filter(Boolean));

      if (items.length > 0) {
        state.feedItems = items;
        els.feedStatus.classList.add('hidden');
        renderVideoFeed();
        return;
      }
      throw new Error('Empty feed');
    } catch (err) {
      if (err.name === 'AbortError') return;
      state.feedItems = category === 'live' ? FALLBACK_FEED.filter((x) => x.isLive) : FALLBACK_FEED;
      els.feedStatus.textContent = 'Đang hiển thị gợi ý nhanh (bấm 🔍 tìm bất kỳ bài nào hoặc dán link YouTube).';
      els.feedStatus.classList.remove('hidden');
      renderVideoFeed();
    }
  }

  async function searchVideos(query) {
    const q = (query || '').trim();
    if (!q) {
      await loadFeed('home');
      return;
    }
    const directId = extractYouTubeId(q);
    if (directId) {
      playYouTubeVideo({ videoId: directId, title: `Video YouTube (${directId})`, author: 'Link trực tiếp', isLive: false });
      return;
    }

    if (feedAbortCtrl) feedAbortCtrl.abort();
    feedAbortCtrl = new AbortController();
    const signal = feedAbortCtrl.signal;

    state.visibleCount = 12;
    els.feedStatus.classList.add('hidden');
    renderSkeletonFeed(6);

    try {
      const res = await apiGet('search', { q }, signal);
      const items = dedupeItems((Array.isArray(res) ? res : []).map(normalizeItem).filter(Boolean));
      state.feedItems = items;
      if (items.length) {
        els.feedStatus.classList.add('hidden');
        renderVideoFeed();
      } else {
        els.feedStatus.textContent = `Không tìm thấy kết quả cho "${q}".`;
        els.feedStatus.classList.remove('hidden');
        renderVideoFeed();
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      state.feedItems = [];
      els.feedStatus.textContent = `Tạm chưa tải được tìm kiếm cho "${q}". Hãy thử dán trực tiếp link video YouTube vào ô tìm kiếm.`;
      els.feedStatus.classList.remove('hidden');
      renderVideoFeed();
    }
  }

  function extractYouTubeId(input) {
    const trimmed = (input || '').trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
    try {
      const u = new URL(trimmed);
      if (u.hostname.includes('youtu.be')) {
        const id = u.pathname.replace('/', '').slice(0, 11);
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
      if (u.hostname.includes('youtube.com')) {
        const v = u.searchParams.get('v');
        if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
        const m = u.pathname.match(/\/(?:live|shorts|embed)\/([A-Za-z0-9_-]{11})/);
        if (m) return m[1];
      }
    } catch (_) {}
    return null;
  }

  function renderVideoFeed() {
    els.videoGrid.innerHTML = '';
    const slice = state.feedItems.slice(0, state.visibleCount);
    slice.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'video-card';
      const badge = item.isLive
        ? '<span class="badge-live">TRỰC TIẾP</span>'
        : (item.lengthSeconds > 0 ? `<span class="badge-duration">${formatDuration(item.lengthSeconds)}</span>` : '');
      const subParts = [item.author, item.viewText, item.publishedText].filter(Boolean).join(' · ');
      card.innerHTML = `
        <div class="thumb-wrap">
          <img loading="lazy" src="https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg" alt="" />
          ${badge}
        </div>
        <div class="video-info">
          <h3 class="video-card-title"></h3>
          <div class="video-card-meta"></div>
        </div>
      `;
      card.querySelector('.video-card-title').textContent = item.title;
      card.querySelector('.video-card-meta').textContent = subParts || 'Tho Tube';
      card.addEventListener('click', () => playYouTubeVideo(item));
      els.videoGrid.appendChild(card);
    });
    els.feedLoadMoreWrap.classList.toggle('hidden', state.visibleCount >= state.feedItems.length);
  }

  // ---- Video Player Lifecycle & Recovery ----
  function setBuffering(show) {
    els.playerBuffering.classList.toggle('hidden', !show);
  }

  function showPlayerError(msg, videoId) {
    setBuffering(false);
    els.playerErrorMsg.textContent = msg;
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
    if (!videoId) return 0;
    try { return Math.max(0, Number(localStorage.getItem(`thotube_resume_${videoId}`) || 0)); } catch (_) { return 0; }
  }

  function startResumeTracker() {
    clearInterval(resumeTimer);
    resumeTimer = setInterval(() => {
      if (state.playerMode === 'yt' && state.currentVideo?.videoId && !state.currentVideo.isLive) {
        try {
          const t = state.ytPlayer?.getCurrentTime?.();
          saveResumePosition(state.currentVideo.videoId, t);
        } catch (_) {}
      }
    }, 5000);
  }

  function ensureYtApiLoaded() {
    if (window.YT && window.YT.Player) {
      state.ytReady = true;
      return;
    }
    if (document.getElementById('yt-iframe-api-script')) return;
    window.onYouTubeIframeAPIReady = () => {
      state.ytReady = true;
      if (state.pendingYtId) {
        const vid = state.pendingYtId;
        state.pendingYtId = null;
        mountYtPlayer(vid);
      }
    };
    const tag = document.createElement('script');
    tag.id = 'yt-iframe-api-script';
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }

  function mountYtPlayer(videoId) {
    clearPlayerOverlays();
    setBuffering(true);
    if (!window.YT || !window.YT.Player) {
      state.pendingYtId = videoId;
      ensureYtApiLoaded();
      return;
    }
    const startSec = state.currentVideo?.isLive ? 0 : getResumePosition(videoId);
    if (state.ytPlayer && typeof state.ytPlayer.loadVideoById === 'function') {
      state.ytPlayer.loadVideoById({ videoId, startSeconds: startSec });
      try { state.ytPlayer.setPlaybackRate(state.speed); } catch (_) {}
      return;
    }
    state.ytPlayer = new window.YT.Player('ytPlayerMount', {
      videoId,
      playerVars: {
        autoplay: 1,
        playsinline: 1,
        fs: 0,
        rel: 0,
        modestbranding: 1,
        start: startSec || undefined,
        hl: 'vi'
      },
      events: {
        onReady: (e) => {
          setBuffering(false);
          try {
            e.target.setPlaybackRate(state.speed);
            e.target.playVideo();
          } catch (_) {}
        },
        onStateChange: (e) => {
          const st = e.data;
          setBuffering(st === 3); // BUFFERING
          if (st === 1) {
            els.playerErrorOverlay.classList.add('hidden');
            startResumeTracker();
          }
          try {
            const data = e.target.getVideoData?.();
            if (data && data.title && state.currentVideo && state.currentVideo.title.startsWith('Video YouTube')) {
              state.currentVideo.title = data.title;
              els.watchTitle.textContent = data.title;
              els.miniPlayerTitle.textContent = data.title;
            }
          } catch (_) {}
        },
        onError: (e) => {
          const code = e?.data;
          const msg = (code === 101 || code === 150)
            ? 'Chủ kênh không cho phép nhúng video này ngoài YouTube.'
            : 'Không thể phát video lúc này. Hãy thử lại hoặc mở trực tiếp trên YouTube.';
          showPlayerError(msg, videoId);
        }
      }
    });
  }

  function stopNativeVideo() {
    try {
      els.nativeVideoPlayer.pause();
      els.nativeVideoPlayer.removeAttribute('src');
      els.nativeVideoPlayer.load();
    } catch (_) {}
    if (state.activeBlobUrl) {
      try { URL.revokeObjectURL(state.activeBlobUrl); } catch (_) {}
      state.activeBlobUrl = null;
    }
  }

  function playYouTubeVideo(item) {
    state.savedScrollY = els.mainContent.scrollTop;
    state.currentVideo = item;
    state.playerMode = 'yt';
    state.isMinimized = false;
    stopNativeVideo();

    els.playerStage.dataset.aspect = '16:9';
    els.ytPlayerMount.classList.remove('hidden');
    els.nativeVideoPlayer.classList.add('hidden');
    els.watchPipBtn.classList.add('hidden');
    els.miniPlayerBar.classList.add('hidden');

    els.watchSection.classList.remove('hidden');
    document.body.classList.add('watching');
    els.watchTitle.textContent = item.title;
    els.watchSubline.textContent = item.author || 'YouTube Player (Tho Tube PWA)';
    els.miniPlayerTitle.textContent = item.title;
    els.miniPlayerSub.textContent = item.author || 'Tho Tube';
    els.miniPlayerThumb.src = `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`;

    mountYtPlayer(item.videoId);

    if (item.isLive) {
      openLiveChat(item.videoId);
    } else {
      closeLiveChat();
    }
    try { history.pushState({ watch: item.videoId }, ''); } catch (_) {}
    els.mainContent.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function playLocalFile(file) {
    if (!file) return;
    stopNativeVideo();
    try { state.ytPlayer?.pauseVideo?.(); } catch (_) {}
    clearInterval(resumeTimer);

    const url = URL.createObjectURL(file);
    state.activeBlobUrl = url;
    state.currentVideo = {
      videoId: null,
      title: file.name.replace(/\.[^.]+$/, ''),
      author: 'Tệp trên iPhone · DSP trực tiếp',
      isLive: false,
      localUrl: url
    };
    state.playerMode = 'native';
    state.isMinimized = false;

    els.ytPlayerMount.classList.add('hidden');
    els.nativeVideoPlayer.classList.remove('hidden');
    els.watchPipBtn.classList.toggle('hidden', !document.pictureInPictureEnabled);
    els.miniPlayerBar.classList.add('hidden');
    closeLiveChat();
    clearPlayerOverlays();

    els.watchSection.classList.remove('hidden');
    document.body.classList.add('watching');
    els.watchTitle.textContent = state.currentVideo.title;
    els.watchSubline.textContent = state.currentVideo.author;
    els.miniPlayerTitle.textContent = state.currentVideo.title;
    els.miniPlayerSub.textContent = 'Nhạc Tệp iPhone';

    els.nativeVideoPlayer.src = url;
    els.nativeVideoPlayer.playbackRate = state.speed;
    setupWebAudioForNativePlayer();
    els.nativeVideoPlayer.play().catch(() => {});
    updateMediaSession(state.currentVideo.title, 'Tho Tube Karaoke');
    showToast('Đang phát tệp cục bộ với WebAudio EQ & Tắt giọng hát');
  }

  function minimizePlayer() {
    if (!state.currentVideo) return;
    state.isMinimized = true;
    exitInAppFullscreen();
    els.watchSection.classList.add('hidden');
    els.miniPlayerBar.classList.remove('hidden');
    document.body.classList.remove('watching');
    els.mainContent.scrollTop = state.savedScrollY;
  }

  function restorePlayer() {
    if (!state.currentVideo) return;
    state.isMinimized = false;
    els.miniPlayerBar.classList.add('hidden');
    els.watchSection.classList.remove('hidden');
    document.body.classList.add('watching');
    els.mainContent.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closePlayer() {
    clearInterval(resumeTimer);
    try { state.ytPlayer?.stopVideo?.(); } catch (_) {}
    stopNativeVideo();
    closeLiveChat();
    clearPlayerOverlays();
    exitInAppFullscreen();
    state.currentVideo = null;
    state.playerMode = 'none';
    state.isMinimized = false;
    els.watchSection.classList.add('hidden');
    els.miniPlayerBar.classList.add('hidden');
    document.body.classList.remove('watching');
    els.mainContent.scrollTop = state.savedScrollY;
  }

  function toggleInAppFullscreen() {
    state.inAppFullscreen = !state.inAppFullscreen;
    document.body.classList.toggle('in-app-fullscreen', state.inAppFullscreen);
    if (!state.inAppFullscreen) document.body.classList.remove('force-landscape');
    els.watchFullscreenBtn.textContent = state.inAppFullscreen ? '✕ Thoát toàn màn hình' : '⛶ Toàn màn hình';
  }

  function toggleForceLandscape() {
    const next = !document.body.classList.contains('force-landscape');
    document.body.classList.toggle('force-landscape', next);
    document.body.classList.toggle('in-app-fullscreen', next);
    state.inAppFullscreen = next;
    els.watchFullscreenBtn.textContent = next ? '✕ Thoát toàn màn hình' : '⛶ Toàn màn hình';
    if (next) {
      try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch (_) {}
      showToast('Đã xoay ngang. Bấm nút Tho Tube hoặc vuốt quay lại để thoát');
    } else {
      try { screen.orientation?.unlock?.(); } catch (_) {}
    }
  }

  function exitInAppFullscreen() {
    state.inAppFullscreen = false;
    document.body.classList.remove('in-app-fullscreen', 'force-landscape');
    els.watchFullscreenBtn.textContent = '⛶ Toàn màn hình';
  }

  // ---- WebAudio DSP ----
  function setupWebAudioForNativePlayer() {
    const el = els.nativeVideoPlayer;
    if (audioGraph.wiredEl === el && audioGraph.ctx) {
      audioGraph.ctx.resume?.();
      applyDspToGraph();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = audioGraph.ctx || new AC();
      const src = ctx.createMediaElementSource(el);
      const filters = EQ_FREQS.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        f.type = idx === 0 ? 'lowshelf' : (idx === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking');
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = state.eqBands[idx] || 0;
        return f;
      });
      for (let i = 0; i < filters.length - 1; i++) filters[i].connect(filters[i + 1]);
      src.connect(filters[0]);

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
      bassGain.gain.value = 0.75;

      const lastFilter = filters[filters.length - 1];
      lastFilter.connect(dryGain);
      dryGain.connect(ctx.destination);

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
      wetGain.connect(ctx.destination);

      audioGraph.ctx = ctx;
      audioGraph.src = src;
      audioGraph.filters = filters;
      audioGraph.dryGain = dryGain;
      audioGraph.wetGain = wetGain;
      audioGraph.wiredEl = el;
      applyDspToGraph();
    } catch (_) {}
  }

  function applyDspToGraph() {
    if (!audioGraph.ctx) return;
    audioGraph.ctx.resume?.();
    audioGraph.filters.forEach((f, idx) => { f.gain.value = state.eqBands[idx] || 0; });
    if (audioGraph.dryGain && audioGraph.wetGain) {
      audioGraph.dryGain.gain.value = state.vocalSuppress ? 0 : 1;
      audioGraph.wetGain.gain.value = state.vocalSuppress ? 1 : 0;
    }
  }

  function updateMediaSession(title, artist) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album: 'Tho Tube PWA',
        artwork: [{ src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' }]
      });
      navigator.mediaSession.setActionHandler('play', () => els.nativeVideoPlayer.play());
      navigator.mediaSession.setActionHandler('pause', () => els.nativeVideoPlayer.pause());
    } catch (_) {}
  }

  // ---- Live Chat ----
  function loadLiveChatIframe(videoId) {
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
    els.liveChatFrame.src = `https://www.youtube.com/live_chat?v=${encodeURIComponent(videoId)}&embed_domain=${encodeURIComponent(location.hostname)}&dark_theme=${dark}`;
  }

  function openLiveChat(videoId) {
    if (!videoId) {
      showToast('Hãy mở một video trực tiếp trước');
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
    els.collapsedLiveChatBar.classList.remove('hidden');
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
  async function runDualSearch(query) {
    const q = (query || '').trim() || 'karaoke';
    els.dualResults.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:6px 0;">Đang tìm...</div>';
    try {
      const list = await apiGet('search', { q });
      const items = dedupeItems((Array.isArray(list) ? list : []).map(normalizeItem).filter(Boolean)).slice(0, 12);
      els.dualResults.innerHTML = '';
      items.forEach((it) => {
        const row = document.createElement('div');
        row.className = 'dual-item';
        row.innerHTML = `
          <img src="https://i.ytimg.com/vi/${it.videoId}/mqdefault.jpg" alt="" />
          <div class="dual-item-meta">
            <div class="dual-item-title"></div>
            <div class="dual-item-sub"></div>
          </div>
          <span class="pill-btn-sm">Phát</span>
        `;
        row.querySelector('.dual-item-title').textContent = it.title;
        row.querySelector('.dual-item-sub').textContent = it.author || 'YouTube';
        row.addEventListener('click', () => playYouTubeVideo(it));
        els.dualResults.appendChild(row);
      });
    } catch (_) {
      els.dualResults.innerHTML = '<div style="font-size:12px;color:var(--muted);padding:6px 0;">Không tìm được lúc này.</div>';
    }
  }

  // ---- Playlist ----
  function savePlaylist() {
    localStorage.setItem('thotube_playlist', JSON.stringify(state.playlist));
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
  async function fetchLyrics(rawQuery) {
    const q = (rawQuery || '')
      .replace(/\b(karaoke|beat|nhạc sống|tone nam|tone nữ|lyric|official|mv)\b/gi, '')
      .replace(/[\[\]()|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const box = $('lyricsOutput');
    if (!box) return;
    if (!q) {
      box.textContent = 'Nhập tên bài hát để tìm lời.';
      return;
    }
    box.textContent = 'Đang tìm lời bài hát...';
    try {
      const arr = await fetchJsonWithTimeout(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, 7000);
      if (!Array.isArray(arr) || !arr.length) {
        box.textContent = `Không tìm thấy lời cho "${q}".`;
        return;
      }
      const item = arr[0];
      const plain = item.plainLyrics || (item.syncedLyrics || '').replace(/\[\d+:\d+(?:\.\d+)?\]\s*/g, '');
      box.textContent = plain ? `${item.trackName} - ${item.artistName || ''}\n\n${plain}` : 'Chưa có lời bài hát.';
    } catch (_) {
      box.textContent = 'Không tải được lời bài hát.';
    }
  }

  // ---- Modals & Functions ----
  function openSubModal(title, html, onMount) {
    els.subModalTitle.textContent = title;
    els.subModalBody.innerHTML = html;
    els.subModal.classList.remove('hidden');
    onMount?.();
  }

  function handleFunctionAction(fn) {
    els.functionsModal.classList.add('hidden');
    switch (fn) {
      case 'pitch':
        openSubModal('Đổi tone bài hát (-6 .. +6)', `
          <div class="ctrl-row">
            <button id="pitchDown" class="btn-glass-sm" type="button">− 1 Tone</button>
            <strong id="pitchVal">${state.pitch > 0 ? `+${state.pitch}` : state.pitch}</strong>
            <button id="pitchUp" class="btn-glass-sm" type="button">+ 1 Tone</button>
          </div>
          <div class="notice-box">
            <b>Lưu ý iPhone Safari:</b> Với video phát từ khung YouTube, Safari chặn sửa trực tiếp tín hiệu âm thanh gốc. Để đổi tone / EQ / tách giọng mượt mà ngay trên iPhone, hãy chọn <b>Nhạc Tệp iPhone</b> hoặc nhập <b>Cloudflare Worker</b> trong Cài đặt.
          </div>
        `, () => {
          const updatePitch = (p) => {
            state.pitch = Math.max(-6, Math.min(6, p));
            $('pitchVal').textContent = state.pitch > 0 ? `+${state.pitch}` : `${state.pitch}`;
            if (state.playerMode === 'native') {
              const rate = Math.pow(2, state.pitch / 12);
              els.nativeVideoPlayer.preservesPitch = false;
              els.nativeVideoPlayer.webkitPreservesPitch = false;
              els.nativeVideoPlayer.playbackRate = rate;
            }
          };
          $('pitchDown').onclick = () => updatePitch(state.pitch - 1);
          $('pitchUp').onclick = () => updatePitch(state.pitch + 1);
        });
        break;

      case 'speed':
        openSubModal('Tốc độ phát', `
          <div class="preset-grid">
            ${[0.75, 0.9, 1.0, 1.15, 1.25, 1.5, 2.0].map((sp) =>
              `<button class="btn-glass-sm sp-opt" data-sp="${sp}" type="button">${sp}x</button>`
            ).join('')}
          </div>
          <div style="font-size:12.5px;color:#d1d5db;">Đang chọn: <strong id="speedLabel">${state.speed}x</strong></div>
        `, () => {
          document.querySelectorAll('.sp-opt').forEach((b) => {
            b.onclick = () => {
              state.speed = Number(b.dataset.sp);
              $('speedLabel').textContent = `${state.speed}x`;
              if (state.playerMode === 'yt') {
                try { state.ytPlayer?.setPlaybackRate?.(state.speed); } catch (_) {}
              } else if (state.playerMode === 'native') {
                els.nativeVideoPlayer.playbackRate = state.speed;
              }
              showToast(`Tốc độ: ${state.speed}x`);
            };
          });
        });
        break;

      case 'eq':
        openSubModal('Bộ cân bằng âm thanh (EQ)', `
          <div class="preset-grid">
            <button class="btn-glass-sm eq-pre" data-name="Mặc định" data-vals="0,0,0,0,0,0" type="button">Mặc định</button>
            <button class="btn-glass-sm eq-pre" data-name="Karaoke" data-vals="2,1,2,3,2,1" type="button">Karaoke</button>
            <button class="btn-glass-sm eq-pre" data-name="Bass Boost" data-vals="6,4,1,0,0,0" type="button">Bass Boost</button>
            <button class="btn-glass-sm eq-pre" data-name="Sáng giọng" data-vals="-1,0,2,4,4,2" type="button">Sáng giọng</button>
          </div>
          ${EQ_LABELS.map((lbl, idx) => `
            <div class="ctrl-row">
              <span style="width:52px">${lbl}</span>
              <input class="eq-slider" data-idx="${idx}" type="range" min="-10" max="10" step="1" value="${state.eqBands[idx]}" style="flex:1" />
              <span id="eqVal${idx}" style="width:34px;text-align:right">${state.eqBands[idx]}</span>
            </div>
          `).join('')}
        `, () => {
          document.querySelectorAll('.eq-pre').forEach((b) => {
            b.onclick = () => {
              state.eqPreset = b.dataset.name;
              state.eqBands = b.dataset.vals.split(',').map(Number);
              document.querySelectorAll('.eq-slider').forEach((s, i) => {
                s.value = state.eqBands[i];
                $(`eqVal${i}`).textContent = state.eqBands[i];
              });
              applyDspToGraph();
              showToast(`EQ: ${state.eqPreset}`);
            };
          });
          document.querySelectorAll('.eq-slider').forEach((s) => {
            s.oninput = () => {
              const i = Number(s.dataset.idx);
              state.eqBands[i] = Number(s.value);
              $(`eqVal${i}`).textContent = s.value;
              applyDspToGraph();
            };
          });
        });
        break;

      case 'lyrics':
        openSubModal('Lời bài hát', `
          <div class="ctrl-row">
            <input id="lyricsSearchInput" class="sub-input" type="text" value="${escapeHtml(state.currentVideo?.title || '')}" placeholder="Nhập tên bài hát..." />
            <button id="lyricsSearchBtn" class="btn-primary-sm" type="button">Tìm</button>
          </div>
          <div id="lyricsOutput" class="lyrics-box">Đang tìm...</div>
        `, () => {
          const inp = $('lyricsSearchInput');
          $('lyricsSearchBtn').onclick = () => fetchLyrics(inp.value);
          fetchLyrics(inp.value);
        });
        break;

      case 'livechat':
        if (state.currentVideo?.videoId) {
          openLiveChat(state.currentVideo.videoId);
        } else {
          loadFeed('live');
          showToast('Đã chuyển sang danh sách Livestream có chat trực tiếp');
        }
        break;

      case 'theme':
        applyTheme(state.theme === 'dark' ? 'light' : 'dark');
        showToast(state.theme === 'dark' ? 'Giao diện Tối' : 'Giao diện Sáng');
        break;

      case 'dubbing':
        openSubModal('Lồng tiếng / Ngôn ngữ giao diện', `
          <p style="margin:0;color:#d1d5db;">Giao diện và khung chat đang đặt ưu tiên <b>Tiếng Việt (vi)</b>. Với video nhiều luồng âm thanh trên YouTube, bấm biểu tượng <b>⚙️ Cài đặt → Bản âm thanh</b> ngay góc video.</p>
        `);
        break;

      case 'playlist':
        openSubModal(`Danh sách phát (${state.playlist.length})`, `
          <button id="addNowBtn" class="btn-primary-sm" type="button">+ Thêm bài đang phát</button>
          <div id="plItems" style="display:flex;flex-direction:column;gap:8px;"></div>
        `, () => {
          const renderPl = () => {
            const wrap = $('plItems');
            if (!state.playlist.length) {
              wrap.innerHTML = '<div style="color:#9ca3af;font-size:12.5px;">Chưa có bài hát nào được lưu.</div>';
              return;
            }
            wrap.innerHTML = '';
            state.playlist.forEach((it, idx) => {
              const row = document.createElement('div');
              row.className = 'ctrl-row';
              row.style.cssText = 'background:rgba(255,255,255,0.08);padding:8px 10px;border-radius:12px;';
              row.innerHTML = `
                <div style="flex:1;min-width:0;cursor:pointer;">
                  <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
                </div>
                <button class="pill-btn-sm danger" type="button">Xóa</button>
              `;
              row.querySelector('div div').textContent = it.title;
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
          renderPl();
        });
        break;

      case 'vocal':
        state.vocalSuppress = !state.vocalSuppress;
        els.tileVocal.classList.toggle('highlight', state.vocalSuppress);
        applyDspToGraph();
        if (state.playerMode === 'yt') {
          showToast('Tắt giọng chỉ chạy trên Nhạc Tệp iPhone hoặc luồng Worker');
        } else {
          showToast(state.vocalSuppress ? 'Đã bật tách/giảm giọng hát' : 'Đã tắt tách giọng hát');
        }
        break;

      case 'localfile':
        els.localAudioInput.click();
        break;

      case 'sleep':
        openSubModal('Hẹn giờ tắt video', `
          <div class="preset-grid">
            ${[0, 15, 30, 45, 60, 90].map((m) =>
              `<button class="btn-glass-sm slp-btn" data-m="${m}" type="button">${m === 0 ? 'Tắt hẹn giờ' : `${m} phút`}</button>`
            ).join('')}
          </div>
          <div id="sleepStatusTxt" style="font-size:13px;color:#fde68a;"></div>
        `, () => {
          const updateTxt = () => {
            $('sleepStatusTxt').textContent = state.sleepSecondsLeft > 0
              ? `Sẽ tự dừng sau ${Math.floor(state.sleepSecondsLeft / 60)}p ${state.sleepSecondsLeft % 60}s`
              : 'Chưa bật hẹn giờ';
          };
          updateTxt();
          document.querySelectorAll('.slp-btn').forEach((b) => {
            b.onclick = () => {
              const mins = Number(b.dataset.m);
              clearInterval(state.sleepTimerId);
              state.sleepMinutes = mins;
              state.sleepSecondsLeft = mins * 60;
              els.tileSleep.classList.toggle('highlight', mins > 0);
              if (mins > 0) {
                state.sleepTimerId = setInterval(() => {
                  state.sleepSecondsLeft -= 1;
                  if (state.sleepSecondsLeft <= 0) {
                    clearInterval(state.sleepTimerId);
                    state.sleepMinutes = 0;
                    els.tileSleep.classList.remove('highlight');
                    try { state.ytPlayer?.pauseVideo?.(); } catch (_) {}
                    els.nativeVideoPlayer.pause();
                    showToast('Đã hết giờ hẹn tắt Tho Tube');
                  }
                }, 1000);
              }
              updateTxt();
              showToast(mins > 0 ? `Hẹn tắt sau ${mins} phút` : 'Đã tắt hẹn giờ');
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
          els.dualPane.scrollIntoView({ behavior: 'smooth' });
        }
        break;

      case 'lock':
        els.childLockOverlay.classList.remove('hidden');
        showToast('Đã khóa cảm ứng. Giữ nút ổ khóa 1.5s để mở');
        break;
    }
  }

  function openSettingsModal() {
    openSubModal(`Cài đặt · Tho Tube v${APP_VERSION}`, `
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
    `, () => {
      $('saveWorkerBtn').onclick = () => {
        state.workerUrl = ($('workerUrlInput').value || '').trim();
        localStorage.setItem('thotube_worker_url', state.workerUrl);
        els.subModal.classList.add('hidden');
        showToast('Đã lưu cài đặt API');
        loadFeed(state.category);
      };
      $('clearWorkerBtn').onclick = () => {
        state.workerUrl = '';
        localStorage.removeItem('thotube_worker_url');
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
  function wireEvents() {
    els.applyUpdateBtn.onclick = () => {
      if (state.waitingWorker) {
        state.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } else {
        window.location.reload();
      }
    };
    els.dismissUpdateBtn.onclick = () => els.updateBanner.classList.add('hidden');

    els.dismissInstallBanner.onclick = () => {
      localStorage.setItem('thotube_install_dismissed', '1');
      els.iosInstallBanner.classList.add('hidden');
    };

    els.brandHomeBtn.onclick = () => {
      els.searchBarWrap.classList.add('hidden');
      if (state.currentVideo && !state.isMinimized) minimizePlayer();
      loadFeed('home');
      els.mainContent.scrollTo({ top: 0, behavior: 'smooth' });
    };

    els.toggleSearchBtn.onclick = () => {
      els.searchBarWrap.classList.toggle('hidden');
      if (!els.searchBarWrap.classList.contains('hidden')) {
        els.searchInput.focus();
      }
    };

    els.clearSearchBtn.onclick = () => {
      els.searchInput.value = '';
      els.searchInput.focus();
    };

    els.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchVideos(els.searchInput.value);
        els.searchInput.blur();
      }
    });

    els.toggleThemeHeaderBtn.onclick = () => applyTheme(state.theme === 'dark' ? 'light' : 'dark');

    document.querySelectorAll('.chip').forEach((chip) => {
      chip.onclick = () => loadFeed(chip.dataset.cat);
    });

    els.loadMoreBtn.onclick = () => {
      state.visibleCount += 12;
      renderVideoFeed();
    };

    els.retryPlayerBtn.onclick = () => {
      if (state.currentVideo?.videoId) {
        mountYtPlayer(state.currentVideo.videoId);
      }
    };

    els.minimizeWatchBtn.onclick = minimizePlayer;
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
        if (els.nativeVideoPlayer.paused) els.nativeVideoPlayer.play();
        else els.nativeVideoPlayer.pause();
      }
    };

    els.watchFullscreenBtn.onclick = toggleInAppFullscreen;
    els.watchRotateBtn.onclick = toggleForceLandscape;
    els.watchPipBtn.onclick = async () => {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await els.nativeVideoPlayer.requestPictureInPicture();
      } catch (_) {}
    };

    // Native video events: aspect ratio, buffering & errors
    els.nativeVideoPlayer.addEventListener('loadedmetadata', () => {
      const vw = els.nativeVideoPlayer.videoWidth;
      const vh = els.nativeVideoPlayer.videoHeight;
      if (vw && vh) {
        els.playerStage.dataset.aspect = vh > vw ? '9:16' : (vw / vh < 1.5 ? '4:3' : '16:9');
      }
    });
    els.nativeVideoPlayer.addEventListener('waiting', () => setBuffering(true));
    els.nativeVideoPlayer.addEventListener('playing', () => setBuffering(false));
    els.nativeVideoPlayer.addEventListener('error', () => showPlayerError('Không thể phát tệp này.', null));

    els.watchLiveChatBtn.onclick = () => {
      if (state.liveChatOpen && !state.liveChatCollapsed) {
        collapseLiveChat();
      } else if (state.currentVideo?.videoId) {
        openLiveChat(state.currentVideo.videoId);
      }
    };

    els.reloadLiveChatBtn.onclick = () => {
      if (state.currentVideo?.videoId) loadLiveChatIframe(state.currentVideo.videoId);
    };
    els.collapseLiveChatBtn.onclick = collapseLiveChat;
    els.collapsedLiveChatBar.onclick = () => {
      if (state.currentVideo?.videoId) openLiveChat(state.currentVideo.videoId);
    };

    els.watchSavePlaylistBtn.onclick = addCurrentToPlaylist;
    els.watchLyricsBtn.onclick = () => handleFunctionAction('lyrics');
    els.watchDualBtn.onclick = () => handleFunctionAction('dual');

    els.dualSearchBtn.onclick = () => runDualSearch(els.dualSearchInput.value);
    els.dualSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') runDualSearch(els.dualSearchInput.value);
    });
    els.closeDualPaneBtn.onclick = () => {
      state.dualOpen = false;
      els.dualPane.classList.add('hidden');
      els.tileDual.classList.remove('highlight');
    };

    els.floatingMenuBtn.onclick = () => els.functionsModal.classList.remove('hidden');
    els.closeFunctionsBtn.onclick = () => els.functionsModal.classList.add('hidden');
    els.modalQuickSearchBtn.onclick = () => {
      els.functionsModal.classList.add('hidden');
      els.searchBarWrap.classList.remove('hidden');
      els.searchInput.focus();
    };
    els.toggleBgInfoBtn.onclick = () => showToast('Phát nền hoạt động tự động khi phát Nhạc Tệp iPhone');

    document.querySelectorAll('.fn-tile').forEach((tile) => {
      tile.onclick = () => handleFunctionAction(tile.dataset.fn);
    });

    els.openDonateFromSheet.onclick = () => {
      els.functionsModal.classList.add('hidden');
      els.donateModal.classList.remove('hidden');
    };
    els.openSettingsFromSheet.onclick = () => {
      els.functionsModal.classList.add('hidden');
      openSettingsModal();
    };

    els.closeDonateBtn.onclick = () => els.donateModal.classList.add('hidden');
    els.closeDonateBtn2.onclick = () => els.donateModal.classList.add('hidden');
    els.closeSubModalBtn.onclick = () => els.subModal.classList.add('hidden');

    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.classList.add('hidden');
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

    document.querySelectorAll('.nav-item').forEach((item) => {
      item.onclick = () => {
        const tab = item.dataset.tab;
        document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n === item));
        if (tab === 'home') {
          if (state.currentVideo && !state.isMinimized) minimizePlayer();
          loadFeed('home');
        } else if (tab === 'live') {
          if (state.currentVideo && !state.isMinimized) minimizePlayer();
          loadFeed('live');
        } else if (tab === 'playlist') {
          handleFunctionAction('playlist');
        } else if (tab === 'donate') {
          els.donateModal.classList.remove('hidden');
        }
      };
    });

    window.addEventListener('popstate', () => {
      if (state.inAppFullscreen) {
        exitInAppFullscreen();
      } else if (!els.functionsModal.classList.contains('hidden')) {
        els.functionsModal.classList.add('hidden');
      } else if (!els.subModal.classList.contains('hidden')) {
        els.subModal.classList.add('hidden');
      } else if (!els.donateModal.classList.contains('hidden')) {
        els.donateModal.classList.add('hidden');
      } else if (state.currentVideo && !state.isMinimized) {
        minimizePlayer();
      }
    });

    let holdTimer = null;
    const startHold = () => {
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        els.childLockOverlay.classList.add('hidden');
        showToast('Đã mở khóa màn hình');
      }, 1400);
    };
    const cancelHold = () => clearTimeout(holdTimer);
    els.unlockHoldBtn.addEventListener('touchstart', startHold, { passive: true });
    els.unlockHoldBtn.addEventListener('mousedown', startHold);
    els.unlockHoldBtn.addEventListener('touchend', cancelHold);
    els.unlockHoldBtn.addEventListener('mouseup', cancelHold);
    els.unlockHoldBtn.addEventListener('mouseleave', cancelHold);

    els.localAudioInput.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) playLocalFile(f);
      e.target.value = '';
    });
  }

  // ---- Init ----
  initServiceWorker();
  initNetworkStatus();
  applyTheme(state.theme);
  checkIosInstallBanner();
  wireEvents();
  ensureYtApiLoaded();
  loadFeed('home');
})();
