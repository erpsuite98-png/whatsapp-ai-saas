// JWT auth + tenant resolution + role checks.
// Tenant is derived server-side from the JWT — never trusted from the client.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { ApiError } = require('../utils/helpers');

function signAccessToken(user) {
  return jwt.sign(
    { sub: user.id, tenantId: user.tenant_id || null, role: user.role, email: user.email },
    config.jwt.secret,
    { expiresIn: config.jwt.accessExpires }
  );
}

function signRefreshToken(user) {
  return jwt.sign(
    { sub: user.id, type: 'refresh' },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpires }
  );
}

async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

// --- Refresh-token revocation (migration 002: refresh_tokens) --------------
// Only the SHA-256 hash of a refresh token is ever stored — never the
// token itself. A token with no stored row (issued before migration 002)
// is treated as "not revoked": there is simply nothing to revoke yet.
// dbQuery: (sql, params) => rows, same interface as the pool query().
function hashRefreshToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function toMysqlDatetime(value) {
  const d = value instanceof Date ? value : new Date(value);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

// Parses durations like '15m' / '7d' / '1h' / '30s' (the JWT expiry formats).
function parseDurationMs(value, fallbackMs) {
  const m = /^(\d+)([smhd])$/.exec(String(value || '').trim());
  if (!m) return fallbackMs;
  return Number(m[1]) * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
}

function refreshTokenExpiresAt(from = new Date()) {
  return new Date(from.getTime() + parseDurationMs(config.jwt.refreshExpires, 7 * 86400000));
}

async function storeRefreshToken(dbQuery, userId, tenantId, token, expiresAt) {
  await dbQuery(
    'INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [userId, tenantId || null, hashRefreshToken(token), toMysqlDatetime(expiresAt)]
  );
}

async function revokeRefreshToken(dbQuery, token) {
  await dbQuery(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ?',
    [hashRefreshToken(token)]
  );
}

async function isRefreshTokenRevoked(dbQuery, token) {
  const rows = await dbQuery(
    'SELECT revoked_at FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
    [hashRefreshToken(token)]
  );
  const row = rows[0];
  if (!row) return false;
  return row.revoked_at !== null && row.revoked_at !== undefined;
}

// --- Per-account failed-login lockout (in-memory) ---------------------------
// Per ACCOUNT (email), never per IP: a shared office/NAT IP must not lock
// out every user behind it, and an attacker guessing one account must not
// lock out others. 5 failed attempts within 15 minutes locks the account
// for 15 minutes. State is in-memory: a server restart clears locks, which
// is acceptable for a brute-force throttle (not a ban). Keys are lowercased
// emails; the generic 429 message never reveals whether the account exists.
const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const FAILED_LOGIN_MAX_ATTEMPTS = 5;
const FAILED_LOGIN_LOCK_MS = 15 * 60 * 1000;
const failedLogins = new Map(); // email -> { count, firstAttemptAt, lockedUntil }

function lockoutKey(email) {
  return String(email || '').trim().toLowerCase();
}

function recordFailedLogin(email) {
  const key = lockoutKey(email);
  const now = Date.now();
  const entry = failedLogins.get(key);
  if (!entry || now - entry.firstAttemptAt > FAILED_LOGIN_WINDOW_MS) {
    failedLogins.set(key, { count: 1, firstAttemptAt: now, lockedUntil: 0 });
    return;
  }
  entry.count += 1;
  if (entry.count >= FAILED_LOGIN_MAX_ATTEMPTS) entry.lockedUntil = now + FAILED_LOGIN_LOCK_MS;
}

function isLockedOut(email) {
  const key = lockoutKey(email);
  const entry = failedLogins.get(key);
  if (!entry) return false;
  const now = Date.now();
  if (entry.lockedUntil && now < entry.lockedUntil) return true;
  if (now - entry.firstAttemptAt > FAILED_LOGIN_WINDOW_MS) failedLogins.delete(key);
  return false;
}

function resetFailedLogins(email) {
  failedLogins.delete(lockoutKey(email));
}

// Require a valid ACCESS JWT. Sets req.user, req.tenantId (null for super_admin).
// SECURITY FIX (ported from archived src/security/auth.ts): a refresh token
// must never be accepted as an access token — even if the two secrets were
// ever configured to the same value, payload.type === 'refresh' is rejected.
function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new ApiError(401, 'Authentication required');
    const payload = jwt.verify(token, config.jwt.secret);
    if (payload.type === 'refresh') throw new ApiError(401, 'Invalid or expired token');
    req.user = { id: payload.sub, tenantId: payload.tenantId, role: payload.role, email: payload.email };
    req.tenantId = payload.tenantId;
    return next();
  } catch (err) {
    return next(err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError'
      ? new ApiError(401, 'Invalid or expired token')
      : err);
  }
}

// Require a tenant context: owner/staff must have a tenant; super_admin is
// explicitly NOT a tenant — admin routes use requireRole('super_admin') instead.
function requireTenant(req, _res, next) {
  if (!req.user || !req.tenantId) return next(new ApiError(403, 'A business (tenant) is required for this route'));
  return next();
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new ApiError(403, 'Insufficient permissions'));
    return next();
  };
}

module.exports = {
  signAccessToken, signRefreshToken, hashPassword, verifyPassword,
  requireAuth, requireTenant, requireRole,
  hashRefreshToken, refreshTokenExpiresAt, storeRefreshToken, revokeRefreshToken, isRefreshTokenRevoked,
  recordFailedLogin, isLockedOut, resetFailedLogins,
  FAILED_LOGIN_WINDOW_MS, FAILED_LOGIN_MAX_ATTEMPTS, FAILED_LOGIN_LOCK_MS,
};
