'use strict';

importScripts('./vendor/lamejs.iife.js');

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

function id3TextFrame(id, value) {
  if (!value) return null;
  const textBytes = encodeUtf16LeWithBom(value);
  const payload = new Uint8Array(1 + textBytes.length);
  payload[0] = 0x01;
  payload.set(textBytes, 1);
  return id3Frame(id, payload);
}

function id3ApicFrame(jpegBytes) {
  if (!(jpegBytes instanceof Uint8Array) || !jpegBytes.length || jpegBytes.length > 512 * 1024) return null;
  const mimeBytes = new TextEncoder().encode('image/jpeg');
  const payload = new Uint8Array(1 + mimeBytes.length + 1 + 1 + 1 + jpegBytes.length);
  let offset = 0;
  payload[offset++] = 0x00;
  payload.set(mimeBytes, offset);
  offset += mimeBytes.length;
  payload[offset++] = 0x00;
  payload[offset++] = 0x03;
  payload[offset++] = 0x00;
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
  tag[0] = 0x49;
  tag[1] = 0x44;
  tag[2] = 0x33;
  tag[3] = 0x03;
  tag[4] = 0x00;
  tag[6] = (bodyLen >> 21) & 0x7F;
  tag[7] = (bodyLen >> 14) & 0x7F;
  tag[8] = (bodyLen >> 7) & 0x7F;
  tag[9] = bodyLen & 0x7F;
  let pos = 10;
  for (const f of frames) {
    tag.set(f, pos);
    pos += f.length;
  }
  return tag;
}

self.onmessage = (event) => {
  try {
    const {
      channels,
      sampleRate,
      bitrate,
      title,
      artist,
      album,
      jpegBuffer,
      leftBuffer,
      rightBuffer
    } = event.data || {};

    if (!self.lamejs?.Mp3Encoder) {
      throw new Error('Không khởi tạo được bộ mã hóa MP3 trong Web Worker.');
    }
    const leftPcm = new Int16Array(leftBuffer);
    const rightPcm = rightBuffer ? new Int16Array(rightBuffer) : null;
    const jpegBytes = jpegBuffer ? new Uint8Array(jpegBuffer) : null;

    const encoder = new self.lamejs.Mp3Encoder(channels, sampleRate, bitrate);
    const chunks = [];
    const tag = buildId3v2Tag({ title, artist, album, jpegBytes });
    if (tag.length) chunks.push(tag.buffer);

    const blockSize = 1152 * 40;
    const total = leftPcm.length;
    let lastPct = 15;
    for (let i = 0; i < total; i += blockSize) {
      const end = Math.min(total, i + blockSize);
      const encoded = rightPcm
        ? encoder.encodeBuffer(leftPcm.subarray(i, end), rightPcm.subarray(i, end))
        : encoder.encodeBuffer(leftPcm.subarray(i, end));
      if (encoded.length > 0) {
        const copy = new Uint8Array(encoded);
        chunks.push(copy.buffer);
      }
      const pct = Math.min(96, 15 + Math.round((end / total) * 81));
      if (pct !== lastPct) {
        lastPct = pct;
        self.postMessage({ type: 'progress', percent: pct });
      }
    }

    const tail = encoder.flush();
    if (tail.length > 0) {
      const copyTail = new Uint8Array(tail);
      chunks.push(copyTail.buffer);
    }

    self.postMessage({ type: 'done', buffers: chunks }, chunks);
  } catch (err) {
    self.postMessage({ type: 'error', message: err?.message || 'Lỗi mã hóa MP3 trong Web Worker.' });
  }
};
