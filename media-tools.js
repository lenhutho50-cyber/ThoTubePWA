(() => {
  'use strict';

  const DB_NAME = 'ThoTubeOfflineDB';
  const DB_VERSION = 2;
  const CATALOG = 'catalog';
  const STORE_NAME = 'media';
  const MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024;
  const MAX_CONVERT_INPUT_BYTES = 120 * 1024 * 1024;
  const MAX_CONVERT_DURATION_SEC = 1800;
  const MAX_CONCURRENT_DOWNLOADS = 2;
  const MAX_CONCURRENT_CONVERTS = 1;
  const ALLOWED_BITRATES = [128, 192, 256, 320];
  const RESTRICTED_HOSTS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com'];

  let lamePromise = null;

  function isPrivateHost(host) {
    const h = host.toLowerCase().replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h === '::1' || h.endsWith('.local') || h.endsWith('.internal')) return true;
    const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!ipv4) return false;
    const [, a, b] = ipv4.map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }

  function validateMediaUrl(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { ok: false, reason: 'Nhập URL HTTPS hợp lệ.' };
    try {
      const u = new URL(trimmed);
      if (u.protocol !== 'https:' || u.username || u.password) {
        return { ok: false, reason: 'Chỉ hỗ trợ URL HTTPS công khai không chứa thông tin đăng nhập.' };
      }
      const host = u.hostname.toLowerCase().replace(/\.$/, '');
      if (isPrivateHost(host)) {
        return { ok: false, reason: 'Không cho phép tải từ địa chỉ mạng nội bộ.' };
      }
      if (RESTRICTED_HOSTS.some((d) => host === d || host.endsWith('.' + d))) {
        return { ok: false, restricted: true, reason: 'Nguồn YouTube sử dụng phương thức lưu ngoại tuyến chính thức của YouTube.' };
      }
      return { ok: true, url: u.href };
    } catch (_) {
      return { ok: false, reason: 'URL không hợp lệ.' };
    }
  }

  function sanitizeFileName(title, ext = 'mp3') {
    const cleanExt = String(ext || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp3';
    const base = String(title || 'ThoTube-Media')
      .replace(/\.\./g, '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'ThoTube-Media';
    return `${base}.${cleanExt}`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2).replace('.', ',')} GB`;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${Math.round(n)} B`;
  }

  function inferExtension(urlOrName, contentType = '') {
    const ct = String(contentType || '').toLowerCase();
    if (ct.includes('audio/mpeg') || ct.includes('audio/mp3')) return 'mp3';
    if (ct.includes('audio/mp4') || ct.includes('audio/m4a') || ct.includes('audio/x-m4a')) return 'm4a';
    if (ct.includes('video/mp4')) return 'mp4';
    if (ct.includes('audio/wav') || ct.includes('audio/x-wav') || ct.includes('audio/wave')) return 'wav';
    if (ct.includes('audio/aac')) return 'aac';
    const m = String(urlOrName || '').split('?')[0].match(/\.(mp4|mp3|m4a|wav|aac|mov)$/i);
    return m ? m[1].toLowerCase() : '';
  }

  async function verifyMediaBlob(blob, expectedExt = '') {
    if (!blob || !(blob instanceof Blob) || blob.size <= 0) {
      return { ok: false, reason: 'Tệp rỗng hoặc không đọc được dữ liệu.' };
    }
    if (blob.size > MAX_DOWNLOAD_BYTES) {
      return { ok: false, reason: 'Tệp vượt quá giới hạn an toàn 300 MB trên thiết bị.' };
    }
    const header = new Uint8Array(await blob.slice(0, 32).arrayBuffer());
    const textHead = new TextDecoder('ascii', { fatal: false }).decode(header).trimStart().toLowerCase();
    if (textHead.startsWith('<!doctype') || textHead.startsWith('<html') || textHead.startsWith('{')) {
      return { ok: false, reason: 'Liên kết trả về trang web/JSON thay vì tệp media.' };
    }
    const isIsoMp4 = header.length >= 8 && header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70;
    const isId3 = header.length >= 3 && header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
    const isMp3Sync = header.length >= 2 && header[0] === 0xFF && (header[1] & 0xE0) === 0xE0;
    const isWav = header.length >= 12 && header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
      header[8] === 0x57 && header[9] === 0x41 && header[10] === 0x56 && header[11] === 0x45;
    const ext = String(expectedExt || '').toLowerCase();
    if (ext === 'mp4' || ext === 'm4a' || ext === 'mov') {
      if (!isIsoMp4) return { ok: false, reason: 'Tệp không đúng cấu trúc MP4/M4A hợp lệ.' };
    } else if (ext === 'mp3') {
      if (!isId3 && !isMp3Sync) return { ok: false, reason: 'Tệp không đúng khung dữ liệu MP3 hợp lệ.' };
    } else if (ext === 'wav') {
      if (!isWav) return { ok: false, reason: 'Tệp không đúng header RIFF/WAVE hợp lệ.' };
    } else if (!isIsoMp4 && !isId3 && !isMp3Sync && !isWav) {
      return { ok: false, reason: 'Định dạng media không được nhận diện hoặc không hợp lệ.' };
    }
    return { ok: true };
  }

  function openDb() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('Trình duyệt không hỗ trợ IndexedDB.'));
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt');
        }
        // Index legacy records one at a time, without changing their original payload.
        if (!db.objectStoreNames.contains(CATALOG)) {
          const catalog = db.createObjectStore(CATALOG, { keyPath: 'id' });
          const cursor = req.transaction.objectStore(STORE_NAME).openCursor();
          cursor.onsuccess = () => {
            const entry = cursor.result;
            if (!entry) return;
            const { bytes, blob, ...metadata } = entry.value;
            catalog.put(metadata);
            entry.continue();
          };
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error('Không mở được kho ngoại tuyến.'));
    });
  }

  const offlineStore = {
    async estimate() {
      try {
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          return { usage: est.usage || 0, quota: est.quota || 0 };
        }
      } catch (_) {}
      return { usage: 0, quota: 0 };
    },
    async save(record) {
      if (!record?.blob) throw new Error('Thiếu dữ liệu tệp để lưu.');
      const est = await this.estimate();
      if (est.quota && est.usage + record.blob.size > est.quota * 0.92) {
        throw new Error('Dung lượng lưu trữ ngoại tuyến của trình duyệt gần đầy.');
      }
      const bytes = await record.blob.arrayBuffer();
      const mimeType = record.blob.type || 'application/octet-stream';
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_NAME, CATALOG], 'readwrite');
        const metadata = {
          id: record.id,
          title: String(record.title || 'ThoTube Media').slice(0, 200),
          author: String(record.author || 'Tho Tube').slice(0, 140),
          kind: record.kind === 'video' ? 'video' : 'audio',
          format: String(record.format || 'mp3').toLowerCase(),
          quality: String(record.quality || ''),
          size: record.blob.size,
          duration: Number(record.duration || 0),
          thumbnail: typeof record.thumbnail === 'string' ? record.thumbnail.slice(0, 400) : '',
          createdAt: record.createdAt || Date.now(),
          mimeType
        };
        tx.objectStore(CATALOG).put(metadata);
        tx.objectStore(STORE_NAME).put({ ...metadata, bytes });
        tx.oncomplete = () => { db.close(); resolve(record.id); };
        tx.onabort = () => { db.close(); reject(tx.error || new Error('Không lưu được vào kho ngoại tuyến.')); };
      });
    },
    async list() {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CATALOG, 'readonly');
        const req = tx.objectStore(CATALOG).getAll();
        req.onsuccess = () => {
          db.close();
          resolve(req.result.sort((a, b) => b.createdAt - a.createdAt));
        };
        req.onerror = () => { db.close(); reject(req.error || new Error('Không đọc được danh sách tệp ngoại tuyến.')); };
      });
    },
    async get(id) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(id);
        req.onsuccess = () => {
          db.close();
          const rec = req.result;
          if (!rec) { resolve(null); return; }
          if (rec.blob instanceof Blob) { resolve(rec); return; }
          const blob = new Blob([rec.bytes || new ArrayBuffer(0)], { type: rec.mimeType || 'application/octet-stream' });
          const { bytes: _omit, ...rest } = rec;
          resolve({ ...rest, blob });
        };
        req.onerror = () => { db.close(); reject(req.error); };
      });
    },
    async remove(id) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_NAME, CATALOG], 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.objectStore(CATALOG).delete(id);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      });
    }
  };

  function ensureLameLoaded() {
    if (window.lamejs?.Mp3Encoder) return Promise.resolve(window.lamejs);
    if (lamePromise) return lamePromise;
    lamePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './vendor/lamejs.iife.js';
      s.async = true;
      s.onload = () => {
        if (window.lamejs?.Mp3Encoder) resolve(window.lamejs);
        else reject(new Error('Không khởi tạo được bộ mã hóa MP3.'));
      };
      s.onerror = () => reject(new Error('Không tải được thư viện chuyển đổi MP3.'));
      document.head.append(s);
    }).catch((err) => {
      lamePromise = null;
      throw err;
    });
    return lamePromise;
  }

  function encodeUtf16LeWithBom(str) {
    const clean = String(str || '');
    const out = new Uint8Array(2 + clean.length * 2);
    out[0] = 0xFF;
    out[1] = 0xFE;
    for (let i = 0; i < clean.length; i++) {
      const code = clean.charCodeAt(i);
      out[2 + i * 2] = code & 0xFF;
      out[3 + i * 2] = (code >> 8) & 0xFF;
    }
    return out;
  }

  function id3TextFrame(id, value) {
    if (!value) return null;
    const textBytes = encodeUtf16LeWithBom(value);
    const payload = new Uint8Array(1 + textBytes.length);
    payload[0] = 0x01; // UTF-16 with BOM
    payload.set(textBytes, 1);
    return id3Frame(id, payload);
  }

  function id3Frame(id, payload) {
    const frame = new Uint8Array(10 + payload.length);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    const size = payload.length;
    frame[4] = (size >> 24) & 0xFF;
    frame[5] = (size >> 16) & 0xFF;
    frame[6] = (size >> 8) & 0xFF;
    frame[7] = size & 0xFF;
    frame.set(payload, 10);
    return frame;
  }

  function id3ApicFrame(jpegBytes) {
    if (!(jpegBytes instanceof Uint8Array) || !jpegBytes.length || jpegBytes.length > 512 * 1024) return null;
    const mimeBytes = new TextEncoder().encode('image/jpeg');
    const payload = new Uint8Array(1 + mimeBytes.length + 1 + 1 + 1 + jpegBytes.length);
    let offset = 0;
    payload[offset++] = 0x00; // ISO-8859-1
    payload.set(mimeBytes, offset); offset += mimeBytes.length;
    payload[offset++] = 0x00; // null terminator
    payload[offset++] = 0x03; // Front cover
    payload[offset++] = 0x00; // empty description
    payload.set(jpegBytes, offset);
    return id3Frame('APIC', payload);
  }

  function buildId3v2Tag({ title, artist, album = 'Tho Tube', jpegBytes = null }) {
    const frames = [
      id3TextFrame('TIT2', title),
      id3TextFrame('TPE1', artist),
      id3TextFrame('TALB', album),
      id3ApicFrame(jpegBytes)
    ].filter(Boolean);
    if (!frames.length) return new Uint8Array(0);
    const bodyLen = frames.reduce((sum, f) => sum + f.length, 0);
    const tag = new Uint8Array(10 + bodyLen);
    tag[0] = 0x49; tag[1] = 0x44; tag[2] = 0x33; // 'ID3'
    tag[3] = 0x03; tag[4] = 0x00; // v2.3
    tag[6] = (bodyLen >> 21) & 0x7F;
    tag[7] = (bodyLen >> 14) & 0x7F;
    tag[8] = (bodyLen >> 7) & 0x7F;
    tag[9] = bodyLen & 0x7F;
    let pos = 10;
    for (const f of frames) { tag.set(f, pos); pos += f.length; }
    return tag;
  }

  function floatToInt16(floatArr) {
    const out = new Int16Array(floatArr.length);
    for (let i = 0; i < floatArr.length; i++) {
      const s = Math.max(-1, Math.min(1, floatArr[i]));
      out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7FFF);
    }
    return out;
  }

  // Only one second of converted PCM crosses the worker boundary at a time.
  const PCM_BLOCK = 1152 * 40;
  function pcmBlock(audio, channel, pos) {
    return floatToInt16(audio.getChannelData(channel).subarray(pos, pos + PCM_BLOCK));
  }

  function encodeMp3InWorker({ channels, sampleRate, bitrate, title, artist, album = 'Tho Tube', jpegBytes = null, audio, signal, onProgress }) {
    return new Promise((resolve, reject) => {
      if (typeof Worker !== 'function') {
        reject(new Error('WORKER_UNAVAILABLE'));
        return;
      }
      let worker;
      try {
        worker = new Worker('./mp3-worker.js?v=3.4.0');
      } catch (err) {
        reject(new Error('WORKER_UNAVAILABLE'));
        return;
      }
      let settled = false;
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        try { worker?.terminate(); } catch (_) {}
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new DOMException('Cancelled', 'AbortError'));
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });

      let offset = 0;
      worker.onmessage = (event) => {
        const msg = event.data || {};
        if (settled) return;
        if (msg.type === 'ready') {
          if (offset >= audio.length) {
            worker.postMessage({ type: 'finish' });
            return;
          }
          const left = pcmBlock(audio, 0, offset);
          const right = channels === 2 ? pcmBlock(audio, 1, offset) : null;
          offset += left.length;
          worker.postMessage({ type: 'pcm', left, right }, right ? [left.buffer, right.buffer] : [left.buffer]);
          onProgress?.(Math.min(96, 15 + Math.round(offset / audio.length * 81)));
        } else if (msg.type === 'done') {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(new Blob(msg.buffers || [], { type: 'audio/mpeg' }));
        } else if (msg.type === 'error') {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error(msg.message || 'Lỗi Web Worker MP3.'));
        }
      };
      worker.onerror = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(err?.message || 'WORKER_RUNTIME_ERROR'));
      };

      const transfer = [];
      let jpegCopy = null;
      if (jpegBytes instanceof Uint8Array && jpegBytes.length) {
        jpegCopy = new Uint8Array(jpegBytes);
        transfer.push(jpegCopy.buffer);
      }
      worker.postMessage({
        channels,
        sampleRate,
        bitrate,
        title,
        artist,
        album,
        type: 'start',
        jpegBuffer: jpegCopy ? jpegCopy.buffer : null
      }, transfer);
    });
  }

  function probeDuration(blob, signal) {
    return new Promise((resolve, reject) => {
      const media = document.createElement('audio');
      const url = URL.createObjectURL(blob);
      const finish = () => {
        const duration = media.duration;
        media.onloadedmetadata = media.onerror = null;
        clearTimeout(timer);
        signal?.removeEventListener('abort', finish);
        media.removeAttribute('src');
        media.load();
        URL.revokeObjectURL(url);
        if (signal?.aborted) reject(new DOMException('Cancelled', 'AbortError'));
        else resolve(Number.isFinite(duration) ? duration : 0);
      };
      const timer = setTimeout(finish, 3500);
      media.preload = 'metadata';
      media.onloadedmetadata = media.onerror = finish;
      signal?.addEventListener('abort', finish, { once: true });
      media.src = url;
    });
  }

  async function convertBlobToMp3(inputBlob, { bitrate = 192, title = '', artist = '', jpegBytes = null, signal, onProgress } = {}) {
    if (!inputBlob || inputBlob.size <= 0) throw new Error('Tệp nguồn rỗng hoặc đã bị hệ thống giải phóng.');
    if (inputBlob.size > MAX_CONVERT_INPUT_BYTES) {
      throw new Error('Tệp nguồn vượt quá 120 MB — giới hạn an toàn để chuyển đổi trên iPhone.');
    }
    const kbps = ALLOWED_BITRATES.includes(Number(bitrate)) ? Number(bitrate) : 192;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('Trình duyệt hiện tại không hỗ trợ giải mã âm thanh (AudioContext).');

    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    onProgress?.(5);

    const seconds = await probeDuration(inputBlob, signal);
    if (seconds > MAX_CONVERT_DURATION_SEC) throw new Error('Thời lượng tệp vượt quá 30 phút.');
    let buf = await inputBlob.arrayBuffer();
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');

    const decodeCtx = new AC();
    let audioBuffer;
    try {
      audioBuffer = await decodeCtx.decodeAudioData(buf);
    } finally {
      buf = null;
      await decodeCtx.close().catch(() => {});
    }
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (!audioBuffer || audioBuffer.duration > MAX_CONVERT_DURATION_SEC) {
      throw new Error('Thời lượng tệp vượt quá 30 phút — giới hạn bộ nhớ an toàn trên thiết bị.');
    }

    const duration = audioBuffer.duration;
    const channels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels || 1));
    const sampleRate = audioBuffer.sampleRate || 44100;
    // Keep the decoded source for fallback. Never duplicate entire channels as Int16.
    let mp3Blob = null;
    let engine = 'worker';
    if (typeof Worker === 'function') {
      try {
        mp3Blob = await encodeMp3InWorker({
          channels,
          sampleRate,
          bitrate: kbps,
          title,
          artist,
          jpegBytes,
          audio: audioBuffer,
          signal,
          onProgress
        });
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        mp3Blob = null;
      }
    }

    if (!mp3Blob) {
      engine = 'main';
      const lame = await ensureLameLoaded();
      const encoder = new lame.Mp3Encoder(channels, sampleRate, kbps);
      const chunks = [];
      const tag = buildId3v2Tag({ title, artist, jpegBytes });
      if (tag.length) chunks.push(tag);

      const blockSize = PCM_BLOCK;
      const total = audioBuffer.length;
      for (let i = 0; i < total; i += blockSize) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        const end = Math.min(total, i + blockSize);
        const lSlice = pcmBlock(audioBuffer, 0, i);
        const encoded = channels === 2
          ? encoder.encodeBuffer(lSlice, pcmBlock(audioBuffer, 1, i))
          : encoder.encodeBuffer(lSlice);
        if (encoded.length > 0) chunks.push(new Uint8Array(encoded));
        onProgress?.(Math.min(96, 15 + Math.round((end / total) * 81)));
        await new Promise((r) => setTimeout(r, 0));
      }

      const tail = encoder.flush();
      if (tail.length > 0) chunks.push(new Uint8Array(tail));
      mp3Blob = new Blob(chunks, { type: 'audio/mpeg' });
      chunks.length = 0;
    }

    audioBuffer = null;
    onProgress?.(100);
    const check = await verifyMediaBlob(mp3Blob, 'mp3');
    if (!check.ok) throw new Error(check.reason || 'Lỗi kiểm tra định dạng MP3 đầu ra.');
    return { blob: mp3Blob, duration, bitrate: kbps, engine };
  }

  async function streamDownload(url, { signal, onProgress } = {}) {
    const check = validateMediaUrl(url);
    if (!check.ok) throw new Error(check.reason);

    const res = await fetch(check.url, { signal, credentials: 'omit' });
    if (!res.ok) throw new Error(`Máy chủ trả về mã lỗi ${res.status}`);

    const total = Number(res.headers.get('content-length')) || 0;
    if (total > MAX_DOWNLOAD_BYTES) {
      await res.body?.cancel();
      throw new Error('Dung lượng tệp vượt quá giới hạn an toàn 300 MB.');
    }

    const ct = res.headers.get('content-type') || '';
    const ext = inferExtension(check.url, ct);
    if (!res.body) {
      const blob = await res.blob();
      onProgress?.({ received: blob.size, total: blob.size, percent: 100, bytesPerSec: 0, etaSec: 0 });
      return { blob, ext, contentType: ct };
    }

    const reader = res.body.getReader();
    const parts = [];
    let received = 0;
    const startedAt = Date.now();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > MAX_DOWNLOAD_BYTES) {
          await reader.cancel();
          throw new Error('Tệp tải vượt quá giới hạn an toàn 300 MB.');
        }
        parts.push(value);
        const elapsed = Math.max(0.25, (Date.now() - startedAt) / 1000);
        const bytesPerSec = Math.round(received / elapsed);
        const percent = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : null;
        const etaSec = total > 0 && bytesPerSec > 0 ? Math.ceil((total - received) / bytesPerSec) : null;
        onProgress?.({ received, total, percent, bytesPerSec, etaSec });
      }
    } finally {
      reader.releaseLock();
    }

    const blob = new Blob(parts, { type: ct || (ext === 'mp4' ? 'video/mp4' : ext === 'mp3' ? 'audio/mpeg' : 'application/octet-stream') });
    parts.length = 0;
    const verify = await verifyMediaBlob(blob, ext);
    if (!verify.ok) throw new Error(verify.reason);
    onProgress?.({ received: blob.size, total: blob.size, percent: 100, bytesPerSec: 0, etaSec: 0 });
    return { blob, ext: ext || (blob.type.includes('video') ? 'mp4' : 'mp3'), contentType: ct };
  }

  async function saveBlobToDevice(blob, fileName) {
    const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: fileName });
        return 'shared';
      } catch (err) {
        if (err?.name === 'AbortError') return 'cancelled';
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15_000);
    return 'downloaded';
  }

  const jobs = [];
  const listeners = new Set();

  let progressTimer = null;
  function notifyProgress() {
    if (!progressTimer) progressTimer = setTimeout(notify, 150);
  }

  function notify() {
    clearTimeout(progressTimer);
    progressTimer = null;
    for (const fn of listeners) {
      try { fn(jobs); } catch (_) {}
    }
  }

  function createJob(meta) {
    const job = {
      id: 'job_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      title: meta.title || 'ThoTube Media',
      author: meta.author || 'Tho Tube',
      thumbnail: meta.thumbnail || '',
      format: meta.format || 'mp4',
      quality: meta.quality || '',
      status: 'queued', // queued | downloading | converting | completed | failed | cancelled
      percent: 0,
      received: 0,
      total: 0,
      bytesPerSec: 0,
      etaSec: null,
      error: '',
      offlineId: '',
      fileName: '',
      controller: null,
      retryFn: null
    };
    jobs.unshift(job);
    if (jobs.length > 25) jobs.length = 25;
    notify();
    return job;
  }

  async function runDownloadJob(job, url, { convertToMp3 = false, bitrate = 192, duration = 0 } = {}) {
    const ctrl = new AbortController();
    job.controller = ctrl;
    job.status = 'downloading';
    job.error = '';
    job.percent = 0;
    notify();

    try {
      const { blob, ext } = await streamDownload(url, {
        signal: ctrl.signal,
        onProgress(p) {
          job.received = p.received;
          job.total = p.total;
          job.percent = p.percent ?? 0;
          job.bytesPerSec = p.bytesPerSec;
          job.etaSec = p.etaSec;
          notifyProgress();
        }
      });

      let finalBlob = blob;
      let finalFormat = ext;
      let finalQuality = job.quality;

      if (convertToMp3 && ext !== 'mp3') {
        job.status = 'converting';
        job.percent = 5;
        job.bytesPerSec = 0;
        job.etaSec = null;
        notify();
        const conv = await convertBlobToMp3(blob, {
          bitrate,
          title: job.title,
          artist: job.author,
          signal: ctrl.signal,
          onProgress(pct) {
            job.percent = pct;
            notifyProgress();
          }
        });
        finalBlob = conv.blob;
        finalFormat = 'mp3';
        finalQuality = `${conv.bitrate} kbps`;
        duration = conv.duration || duration;
      }

      const offlineId = 'dl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const kind = finalFormat === 'mp4' || finalFormat === 'mov' ? 'video' : 'audio';
      await offlineStore.save({
        id: offlineId,
        title: job.title,
        author: job.author,
        kind,
        format: finalFormat,
        quality: finalQuality,
        duration,
        thumbnail: job.thumbnail,
        blob: finalBlob
      });

      job.offlineId = offlineId;
      job.format = finalFormat;
      job.quality = finalQuality;
      job.total = finalBlob.size;
      job.received = finalBlob.size;
      job.percent = 100;
      job.fileName = sanitizeFileName(job.title, finalFormat);
      job.status = 'completed';
      job.retryFn = null;
      job.controller = null;
      notify();
      return job;
    } catch (err) {
      job.controller = null;
      job.status = err?.name === 'AbortError' ? 'cancelled' : 'failed';
      job.error = err?.name === 'AbortError' ? 'Đã hủy' : (err?.message || 'Tải xuống thất bại');
      notify();
      return job;
    }
  }

  async function runConvertJob(job, sourceBlob, { bitrate = 192, title, artist, duration = 0 } = {}) {
    const ctrl = new AbortController();
    job.controller = ctrl;
    job.status = 'converting';
    job.error = '';
    job.percent = 0;
    notify();

    try {
      const conv = await convertBlobToMp3(sourceBlob, {
        bitrate,
        title: title || job.title,
        artist: artist || job.author,
        signal: ctrl.signal,
        onProgress(pct) {
          job.percent = pct;
          notifyProgress();
        }
      });
      const offlineId = 'mp3_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      await offlineStore.save({
        id: offlineId,
        title: title || job.title,
        author: artist || job.author,
        kind: 'audio',
        format: 'mp3',
        quality: `${conv.bitrate} kbps`,
        duration: conv.duration || duration,
        thumbnail: job.thumbnail,
        blob: conv.blob
      });
      job.offlineId = offlineId;
      job.format = 'mp3';
      job.quality = `${conv.bitrate} kbps`;
      job.total = conv.blob.size;
      job.received = conv.blob.size;
      job.percent = 100;
      job.fileName = sanitizeFileName(title || job.title, 'mp3');
      job.status = 'completed';
      job.retryFn = null;
      job.controller = null;
      notify();
      return job;
    } catch (err) {
      job.controller = null;
      job.status = err?.name === 'AbortError' ? 'cancelled' : 'failed';
      job.error = err?.name === 'AbortError' ? 'Đã hủy' : (err?.message || 'Chuyển đổi MP3 thất bại');
      notify();
      return job;
    }
  }

  const taskQueue = [];
  let activeDownloads = 0;
  let activeConverts = 0;

  function drainQueue() {
    for (let i = 0; i < taskQueue.length; ) {
      const task = taskQueue[i];
      if (task.job.status === 'cancelled') {
        taskQueue.splice(i, 1);
        continue;
      }
      if (task.kind === 'convert') {
        if (activeConverts >= MAX_CONCURRENT_CONVERTS) { i++; continue; }
        taskQueue.splice(i, 1);
        activeConverts++;
        Promise.resolve(task.run()).finally(() => {
          activeConverts = Math.max(0, activeConverts - 1);
          drainQueue();
        });
      } else {
        if (activeDownloads >= MAX_CONCURRENT_DOWNLOADS) { i++; continue; }
        taskQueue.splice(i, 1);
        activeDownloads++;
        Promise.resolve(task.run()).finally(() => {
          activeDownloads = Math.max(0, activeDownloads - 1);
          drainQueue();
        });
      }
    }
  }

  function enqueueTask(job, kind, fn) {
    job.status = 'queued';
    job.error = '';
    job.percent = 0;
    job.queueKind = kind;
    job.retryFn = () => enqueueTask(job, kind, fn);
    notify();
    taskQueue.push({ job, kind, run: fn });
    drainQueue();
  }

  const downloadManager = {
    jobs,
    getLimits() {
      return { maxDownloads: MAX_CONCURRENT_DOWNLOADS, maxConverts: MAX_CONCURRENT_CONVERTS };
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    startUrlDownload(opts) {
      const job = createJob(opts);
      const kind = opts.convertToMp3 ? 'convert' : 'download';
      enqueueTask(job, kind, () => runDownloadJob(job, opts.url, opts));
      return job;
    },
    startLocalConvert(opts) {
      const job = createJob({ ...opts, format: 'mp3', quality: `${opts.bitrate || 192} kbps` });
      enqueueTask(job, 'convert', () => runConvertJob(job, opts.blob, opts));
      return job;
    },
    cancel(id) {
      const job = jobs.find((j) => j.id === id);
      if (!job) return;
      if (job.status === 'queued') {
        job.status = 'cancelled';
        job.error = 'Đã hủy';
        notify();
        return;
      }
      job.controller?.abort();
    },
    retry(id) {
      const job = jobs.find((j) => j.id === id);
      job?.retryFn?.();
    },
    remove(id) {
      const idx = jobs.findIndex((j) => j.id === id);
      if (idx >= 0) {
        jobs[idx].controller?.abort();
        jobs[idx].status = 'cancelled';
        jobs.splice(idx, 1);
        notify();
      }
    }
  };

  window.ThoTubeMedia = {
    ALLOWED_BITRATES,
    validateMediaUrl,
    sanitizeFileName,
    formatBytes,
    inferExtension,
    verifyMediaBlob,
    offlineStore,
    convertBlobToMp3,
    streamDownload,
    saveBlobToDevice,
    downloadManager
  };
})();
