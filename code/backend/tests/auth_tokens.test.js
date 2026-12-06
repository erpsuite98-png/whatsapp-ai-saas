// Refresh-token revocation + failed-login lockout tests.
// Run: node --test tests/   (from code/backend)
// No live MySQL, no network, no real credentials. The fake db below stands
// in for the refresh_tokens table (migration 002).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-that-is-at-least-32-chars!!';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-that-is-at-least-32-chars!!';
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');

const {
  hashRefreshToken, storeRefreshToken, revokeRefreshToken, isRefreshTokenRevoked,
  recordFailedLogin, isLockedOut, resetFailedLogins,
} = require('../src/middleware/auth');

function makeTokenDb() {
  const rows = new Map(); // token_hash -> { revoked_at }
  async function dbQuery(sql, params = []) {
    if (sql.startsWith('INSERT INTO refresh_tokens')) {
      rows.set(params[2], { revoked_at: null });
      return { insertId: rows.size };
    }
    if (sql.startsWith('UPDATE refresh_tokens SET revoked_at')) {
      const row = rows.get(params[0]);
      if (row) row.revoked_at = '2026-12-06 05:00:00';
      return { affectedRows: row ? 1 : 0 };
    }
    if (sql.includes('FROM refresh_tokens WHERE token_hash')) {
      const row = rows.get(params[0]);
      return row ? [{ revoked_at: row.revoked_at }] : [];
    }
    throw new Error(`unexpected query: ${sql}`);
  }
  return { dbQuery, rows };
}

const TOKEN_A = 'refresh-token-A-used-only-in-this-test';
const TOKEN_B = 'refresh-token-B-used-only-in-this-test';

test('refresh tokens: store then not revoked; revoke then revoked', async () => {
  const { dbQuery } = makeTokenDb();
  const expiresAt = new Date(Date.now() + 7 * 86400000);
  await storeRefreshToken(dbQuery, 1, 5, TOKEN_A, expiresAt);
  assert.equal(await isRefreshTokenRevoked(dbQuery, TOKEN_A), false);
  await revokeRefreshToken(dbQuery, TOKEN_A);
  assert.equal(await isRefreshTokenRevoked(dbQuery, TOKEN_A), true);
});

test('refresh tokens: revoking one token does not revoke another', async () => {
  const { dbQuery } = makeTokenDb();
  const expiresAt = new Date(Date.now() + 7 * 86400000);
  await storeRefreshToken(dbQuery, 1, 5, TOKEN_A, expiresAt);
  await storeRefreshToken(dbQuery, 1, 5, TOKEN_B, expiresAt);
  await revokeRefreshToken(dbQuery, TOKEN_A);
  assert.equal(await isRefreshTokenRevoked(dbQuery, TOKEN_A), true);
  assert.equal(await isRefreshTokenRevoked(dbQuery, TOKEN_B), false);
});

test('refresh tokens: a token never stored is not treated as revoked', async () => {
  const { dbQuery } = makeTokenDb();
  assert.equal(await isRefreshTokenRevoked(dbQuery, 'never-stored-token'), false);
});

test('refresh tokens: only the SHA-256 hash is stored, never the raw token', async () => {
  const { dbQuery, rows } = makeTokenDb();
  await storeRefreshToken(dbQuery, 1, 5, TOKEN_A, new Date(Date.now() + 7 * 86400000));
  assert.equal(rows.size, 1);
  const [storedHash] = [...rows.keys()];
  assert.equal(storedHash, crypto.createHash('sha256').update(TOKEN_A).digest('hex'));
  assert.equal(storedHash.length, 64);
  assert.notEqual(storedHash, TOKEN_A);
  assert.equal(hashRefreshToken(TOKEN_A), storedHash);
});

// --- Failed-login lockout (per account) -------------------------------------

test('lockout: 4 failures do not lock; the 5th locks the account', () => {
  const email = 'lockout-5@example.com';
  resetFailedLogins(email);
  for (let i = 0; i < 4; i++) {
    recordFailedLogin(email);
    assert.equal(isLockedOut(email), false, `must not be locked after ${i + 1} failures`);
  }
  recordFailedLogin(email);
  assert.equal(isLockedOut(email), true);
  resetFailedLogins(email);
});

test('lockout: reset clears the lock', () => {
  const email = 'lockout-reset@example.com';
  resetFailedLogins(email);
  for (let i = 0; i < 5; i++) recordFailedLogin(email);
  assert.equal(isLockedOut(email), true);
  resetFailedLogins(email);
  assert.equal(isLockedOut(email), false);
});

test('lockout: per-account — locking one email does not lock another', () => {
  const a = 'lockout-a@example.com';
  const b = 'lockout-b@example.com';
  resetFailedLogins(a);
  resetFailedLogins(b);
  for (let i = 0; i < 5; i++) recordFailedLogin(a);
  assert.equal(isLockedOut(a), true);
  assert.equal(isLockedOut(b), false);
  resetFailedLogins(a);
});

test('lockout: email matching is case-insensitive', () => {
  const email = 'Lockout-Case@Example.com';
  resetFailedLogins(email);
  for (let i = 0; i < 5; i++) recordFailedLogin(email);
  assert.equal(isLockedOut('lockout-case@example.com'), true);
  resetFailedLogins('LOCKOUT-CASE@EXAMPLE.COM');
  assert.equal(isLockedOut(email), false);
});
