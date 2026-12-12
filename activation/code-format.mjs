export const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeActivationCode() {
  const body = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => codeAlphabet[byte & 31]).join('');
  return 'THO-' + body.match(/.{4}/g).join('-');
}

export function normalizeActivationCode(value) {
  return String(value || '').toUpperCase().replace(/[\s-]/g, '');
}
