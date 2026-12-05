// Security tests — new in dedup (no TS equivalent existed as tests).
// Run: node --test tests/   (from code/backend)
// Covers the fixes ported from the archived security module:
// refresh-token-as-access rejection, audit scrubbing, and the
// language-detection fix.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-that-is-at-least-32-chars!!';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-that-is-at-least-32-chars!!';
process.env.TOKEN_ENCRYPTION_KEY = require('node:crypto').randomBytes(32).toString('base64');

const { signAccessToken, signRefreshToken, requireAuth } = require('../src/middleware/auth');
const { scrubAuditDetails } = require('../src/middleware/errorHandler');
const { detectLanguage } = require('../src/utils/helpers');
const { rotateToken, encryptToken, decryptToken } = require('../src/utils/crypto');

function callRequireAuth(token) {
  return new Promise((resolve) => {
    const req = { headers: { authorization: token ? `Bearer ${token}` : '' } };
    requireAuth(req, {}, (err) => resolve({ err, req }));
  });
}

test('auth: a refresh token is rejected as an access token', async () => {
  const user = { id: 1, tenant_id: 5, role: 'owner', email: 'a@example.com' };
  const refresh = signRefreshToken(user);
  const { err } = await callRequireAuth(refresh);
  assert.ok(err, 'refresh token must be rejected');
  assert.equal(err.status, 401);
});

test('auth: a valid access token is accepted and sets tenantId from the JWT', async () => {
  const user = { id: 1, tenant_id: 5, role: 'owner', email: 'a@example.com' };
  const access = signAccessToken(user);
  const { err, req } = await callRequireAuth(access);
  assert.equal(err, undefined);
  assert.equal(req.tenantId, 5);
  assert.equal(req.user.email, 'a@example.com');
});

test('auth: no token -> 401', async () => {
  const { err } = await callRequireAuth(null);
  assert.ok(err);
  assert.equal(err.status, 401);
});

test('audit: scrubAuditDetails strips passwords, tokens, secrets, keys, OTPs and card fields', () => {
  const out = scrubAuditDetails({
    action: 'login', password: 'secret123', token: 'abc', api_key: 'xyz',
    otp: '123456', card_number: '4111', tenant_id: 5, reason: 'support',
  });
  assert.equal(out.password, undefined);
  assert.equal(out.token, undefined);
  assert.equal(out.api_key, undefined);
  assert.equal(out.otp, undefined);
  assert.equal(out.card_number, undefined);
  assert.equal(out.tenant_id, 5);
  assert.equal(out.reason, 'support');
});

test('language: single marker in a long English sentence is English, not Roman Urdu', () => {
  assert.equal(detectLanguage('Please tell me the delivery time for tomorrow'), 'en');
  assert.equal(detectLanguage('kya price hai?'), 'roman_ur');
  assert.equal(detectLanguage('What time do you open?'), 'en');
});

test('crypto: rotateToken re-encrypts with the current key (hex old key accepted)', () => {
  const oldKey = require('node:crypto').randomBytes(32).toString('hex');
  // Encrypt with the OLD key by temporarily using it as the env key.
  const saved = process.env.TOKEN_ENCRYPTION_KEY;
  process.env.TOKEN_ENCRYPTION_KEY = oldKey;
  // crypto.js reads config at require time, so rotate via a fresh decrypt:
  // simulate an old-format token by encrypting with the old key through
  // the module after clearing the require cache.
  delete require.cache[require.resolve('../src/config/env')];
  delete require.cache[require.resolve('../src/utils/crypto')];
  const cryptoOld = require('../src/utils/crypto');
  const stored = cryptoOld.encryptToken('EAATestToken123');
  process.env.TOKEN_ENCRYPTION_KEY = saved;
  delete require.cache[require.resolve('../src/config/env')];
  delete require.cache[require.resolve('../src/utils/crypto')];
  const cryptoNew = require('../src/utils/crypto');
  const rotated = cryptoNew.rotateToken(stored, oldKey);
  assert.equal(cryptoNew.decryptToken(rotated), 'EAATestToken123');
  assert.notEqual(rotated, stored);
});
