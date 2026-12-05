// AES-256-GCM encryption for WhatsApp access tokens stored in MySQL.
// Key comes from TOKEN_ENCRYPTION_KEY env (32-byte, base64). Format:
// base64(iv):base64(authTag):base64(ciphertext). Never log plaintext tokens.
const crypto = require('crypto');
const config = require('../config/env');

function getKey() {
  const raw = config.tokenEncryptionKey;
  if (!raw) throw new Error('TOKEN_ENCRYPTION_KEY is not set');
  // Accept base64 (44 chars for 32 bytes) or 64-char hex — the archived
  // tokenCrypto module accepted hex, so both formats must decrypt here.
  const trimmed = String(raw).trim();
  const key = /^[0-9a-fA-F]{64}$/.test(trimmed) ? Buffer.from(trimmed, 'hex') : Buffer.from(trimmed, 'base64');
  if (key.length !== 32) throw new Error('TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded or 64-char hex');
  return key;
}

function keyFromRaw(raw) {
  const trimmed = String(raw).trim();
  const key = /^[0-9a-fA-F]{64}$/.test(trimmed) ? Buffer.from(trimmed, 'hex') : Buffer.from(trimmed, 'base64');
  if (key.length !== 32) throw new Error('Encryption key must be 32 bytes, base64-encoded or 64-char hex');
  return key;
}

function encryptToken(plaintext) {
  if (!plaintext) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((b) => b.toString('base64')).join(':');
}

function decryptToken(stored) {
  if (!stored) return null;
  const parts = String(stored).split(':');
  if (parts.length !== 3) throw new Error('Malformed encrypted token — expected base64(iv):base64(tag):base64(ciphertext).');
  const [iv, tag, ciphertext] = parts.map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

// True if the stored value is in the canonical encrypted format
// (not plain text). Plain-text tokens must never be stored.
function isEncrypted(value) {
  if (typeof value !== 'string') return false;
  const parts = value.split(':');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

// Key rotation: decrypt with the OLD key (explicit argument — never by
// swapping process.env) and re-encrypt with the current key, one row at a
// time. Callers must re-encrypt every stored token, not just one.
function rotateToken(stored, oldKeyRaw) {
  const parts = String(stored).split(':');
  if (parts.length !== 3) throw new Error('Malformed encrypted token.');
  const [iv, tag, ciphertext] = parts.map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyFromRaw(oldKeyRaw), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return encryptToken(plain);
}

// HMAC-SHA256 signature check for Meta webhooks (X-Hub-Signature-256).
function verifyMetaSignature(appSecret, rawBody, signatureHeader) {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { encryptToken, decryptToken, isEncrypted, rotateToken, verifyMetaSignature };
