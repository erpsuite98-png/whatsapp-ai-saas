// Auth: register (creates tenant + owner + 7-day trial), login, refresh, me.
// Register is the only public write; duplicate trial is blocked in the service.
const express = require('express');
const jwt = require('jsonwebtoken');
const { query } = require('../db/pool');
const config = require('../config/env');
const { signAccessToken, signRefreshToken, hashPassword, verifyPassword, requireAuth, refreshTokenExpiresAt, storeRefreshToken, revokeRefreshToken, isRefreshTokenRevoked, recordFailedLogin, isLockedOut, resetFailedLogins } = require('../middleware/auth');
const billing = require('../services/billing');
const { slugify, ApiError } = require('../utils/helpers');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();

function tokensFor(user) {
  return { accessToken: signAccessToken(user), refreshToken: signRefreshToken(user) };
}

// Best-effort: storing the refresh-token hash must never fail a login /
// register / refresh (e.g. migration 002 not applied yet). Revocation
// simply cannot be enforced until the table exists — see the warning.
async function storeRefreshTokenBestEffort(user, refreshToken) {
  try {
    await storeRefreshToken(query, user.id, user.tenant_id, refreshToken, refreshTokenExpiresAt());
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[auth] could not store refresh token (migration 002 may not be applied yet):', e.message);
  }
}

router.post('/register', async (req, res, next) => {
  try {
    const { email, password, fullName, businessName, industry, cnic, ownerCnic, businessRegistration, business_registration } = req.body;
    const ownerCnicValue = cnic || ownerCnic || null;
    const businessRegValue = businessRegistration || business_registration || null;
    if (!email || !password || !businessName) throw new ApiError(400, 'email, password and businessName are required');
    if (String(password).length < 8) throw new ApiError(400, 'Password must be at least 8 characters');
    const existing = await query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (existing.length) throw new ApiError(409, 'An account with this email already exists');

    const slug = slugify(businessName);
    const tenant = await query(
      'INSERT INTO tenants (slug, business_name, industry) VALUES (?, ?, ?)',
      [slug, businessName, industry || null]
    );
    const tenantId = tenant.insertId;
    const passwordHash = await hashPassword(password);
    const user = await query(
      "INSERT INTO users (tenant_id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, 'owner')",
      [tenantId, email, passwordHash, fullName || null]
    );
    // Store CNIC / business registration when supplied (migration 005).
    // Best-effort: if the columns do not exist yet, registration must not fail.
    if (ownerCnicValue || businessRegValue) {
      try {
        await query('UPDATE tenants SET owner_cnic = ?, business_registration = ? WHERE id = ?', [ownerCnicValue, businessRegValue, tenantId]);
      } catch (e) { console.warn('[auth] could not store CNIC/registration (migration 005 may not be applied yet):', e.message); }
    }
    try {
      // Trial eligibility (incl. duplicate-trial refusal) is enforced in
      // the canonical billing service: same email / phone / CNIC /
      // business registration used for a trial before => hard block.
      await billing.startTrial(tenantId, { ownerEmail: email, businessName, cnic: ownerCnicValue, businessRegistration: businessRegValue }, user.insertId);
    } catch (e) {
      // Trial start failure must not leave a half-created account.
      await query('DELETE FROM tenants WHERE id = ?', [tenantId]);
      throw e;
    }
    const userRow = { id: user.insertId, tenant_id: tenantId, role: 'owner', email };
    await auditLog({ tenantId, userId: user.insertId, action: 'register', entityType: 'tenant', entityId: tenantId, ipAddress: req.ip });
    const tokens = tokensFor(userRow);
    await storeRefreshTokenBestEffort(userRow, tokens.refreshToken);
    res.status(201).json({ ...tokens, user: { id: userRow.id, email, fullName: fullName || null, tenantId, role: 'owner' } });
  } catch (e) { next(e); }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) throw new ApiError(400, 'email and password are required');
    // Per-account lockout (5 failures in 15 min => locked 15 min). The
    // 429 message is generic and never reveals whether the account exists.
    if (isLockedOut(email)) {
      throw new ApiError(429, 'Too many failed login attempts. Please try again later.');
    }
    const [user] = await query('SELECT * FROM users WHERE email = ? AND is_active = 1 LIMIT 1', [email]);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      recordFailedLogin(email);
      if (isLockedOut(email)) {
        throw new ApiError(429, 'Too many failed login attempts. Please try again later.');
      }
      throw new ApiError(401, 'Invalid email or password');
    }
    resetFailedLogins(email);
    await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
    await auditLog({ tenantId: user.tenant_id, userId: user.id, action: 'login', ipAddress: req.ip });
    const tokens = tokensFor(user);
    await storeRefreshTokenBestEffort(user, tokens.refreshToken);
    res.json({ ...tokens, user: { id: user.id, email: user.email, fullName: user.full_name, tenantId: user.tenant_id, role: user.role } });
  } catch (e) { next(e); }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) throw new ApiError(400, 'refreshToken is required');
    const payload = jwt.verify(refreshToken, config.jwt.refreshSecret);
    if (payload.type !== 'refresh') throw new ApiError(401, 'Invalid refresh token');
    const [user] = await query('SELECT * FROM users WHERE id = ? AND is_active = 1 LIMIT 1', [payload.sub]);
    if (!user) throw new ApiError(401, 'Invalid refresh token');
    // Revocation check (migration 002). If the table does not exist yet
    // the check is skipped with a warning — it is enforced once the
    // migration is applied; it must never 500 a refresh before then.
    let revoked = false;
    try {
      revoked = await isRefreshTokenRevoked(query, refreshToken);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[auth] refresh-token revocation check unavailable (migration 002 may not be applied yet):', e.message);
    }
    if (revoked) throw new ApiError(401, 'Invalid refresh token');
    const tokens = tokensFor(user);
    await storeRefreshTokenBestEffort(user, tokens.refreshToken);
    res.json(tokens);
  } catch (e) {
    next(e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError' ? new ApiError(401, 'Invalid or expired refresh token') : e);
  }
});

// Revokes the supplied refresh token so it can no longer be used to mint
// access tokens. Always returns success — whether the token existed or
// not — so logout never leaks token validity.
router.post('/logout', async (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    if (refreshToken) {
      try {
        await revokeRefreshToken(query, refreshToken);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[auth] could not revoke refresh token (migration 002 may not be applied yet):', e.message);
      }
    }
    res.json({ data: { loggedOut: true } });
  } catch (e) { next(e); }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [user] = await query('SELECT id, tenant_id, email, full_name, role FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (!user) throw new ApiError(404, 'User not found');
    res.json({ data: user });
  } catch (e) { next(e); }
});

module.exports = router;
