import { createHash, randomBytes } from 'node:crypto';
import { writeFile, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const freshCode = () => 'THO-' + Array.from(randomBytes(24), (byte) => alphabet[byte & 31])
  .join('').match(/.{4}/g).join('-');
const digest = (code) => createHash('sha256').update(code.replaceAll('-', '')).digest('hex');
const [action, first, second, third] = process.argv.slice(2);
const file = (p) => {
  if (!p) throw new Error('Missing output file');
  const target = resolve(p);
  const inside = relative(repository, target);
  if (!inside || (!inside.startsWith('..') && !isAbsolute(inside))) throw new Error('Store generated files outside the repository');
  return target;
};

async function checkedWriteMany(items) {
  const targets = new Set(items.map(([path]) => path));
  if (targets.size !== items.length) throw new Error('Output paths must be distinct');
  for (const path of targets) {
    try {
      await stat(path);
      throw new Error('An output already exists; choose a new path');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  for (const [path, contents] of items) await writeFile(path, contents, { flag: 'wx', mode: 0o600 });
}

function slotNumber(raw) {
  const slot = Number(raw);
  if (!Number.isInteger(slot) || slot < 1 || slot > 20 || String(slot) !== raw) {
    throw new Error('Slot must be an integer from 1 to 20');
  }
  return slot;
}

if (action === 'generate') {
  const codes = Array.from({ length: 20 }, (_, index) => ({ slot: index + 1, code: freshCode() }));
  const rows = codes.map(({ slot, code }) => '(' + slot + ", '" + digest(code) + "')");
  const sql = 'INSERT INTO activation_codes (slot, code_hash) VALUES\n' + rows.join(',\n') + ';\n';
  const list = 'THO TUBE — 20 MÃ KÍCH HOẠT RIÊNG\n' +
    'Gửi riêng từng mã. Trên iPhone, hãy thêm Tho Tube vào Màn hình chính và nhập mã từ biểu tượng mới.\n\n' +
    codes.map(({ slot, code }) => String(slot).padStart(2, '0') + '\t' + code).join('\n') + '\n';
  await checkedWriteMany([[file(first), list], [file(second), sql]]);
  console.log('Created 20 code slots and a separate hash-only import.');
} else if (action === 'revoke') {
  const slot = slotNumber(first);
  await checkedWriteMany([[file(second), 'UPDATE activation_codes SET revoked = 1, session_hash = NULL, activated_at = NULL WHERE slot = ' + slot + ';\n']]);
} else if (action === 'reset') {
  const slot = slotNumber(first);
  const code = freshCode();
  const sql = "UPDATE activation_codes SET code_hash = '" + digest(code) +
    "', revoked = 0, session_hash = NULL, activated_at = NULL WHERE slot = " + slot + ';\n';
  await checkedWriteMany([[file(second), 'Mã mới cho ô ' + slot + ' — ' + code + '\n'], [file(third), sql]]);
} else {
  throw new Error('Use generate <codes.txt> <seed.sql>, revoke <slot> <change.sql>, or reset <slot> <new-code.txt> <change.sql>');
}
