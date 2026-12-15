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

let encoder;
const chunks = [];
self.onmessage = ({ data }) => {
  try {
    if (data.type === 'start') {
      const { channels, sampleRate, bitrate, title, artist, album, jpegBuffer } = data;
      encoder = new self.lamejs.Mp3Encoder(channels, sampleRate, bitrate);
      const tag = buildId3v2Tag({ title, artist, album, jpegBytes: jpegBuffer && new Uint8Array(jpegBuffer) });
      if (tag.length) chunks.push(tag.buffer);
    } else if (data.type === 'pcm') {
      const encoded = data.right ? encoder.encodeBuffer(data.left, data.right) : encoder.encodeBuffer(data.left);
      if (encoded.length) chunks.push(new Uint8Array(encoded).buffer);
    } else if (data.type === 'finish') {
      const tail = encoder.flush();
      if (tail.length) chunks.push(new Uint8Array(tail).buffer);
      self.postMessage({ type: 'done', buffers: chunks }, chunks);
      return;
    } else {
      throw new Error('Phiên bản bộ mã hóa không tương thích.');
    }
    self.postMessage({ type: 'ready' });
  } catch (err) {
    self.postMessage({ type: 'error', message: err?.message || 'Lỗi mã hóa MP3 trong Web Worker.' });
  }
};
