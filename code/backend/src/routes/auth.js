// Auth: register (creates tenant + owner + 7-day trial), login, refresh, me.
// Register is the only public write; duplicate trial is blocked in the service.
const express = require('express');
const jwt = require('jsonwebtoken');
const { query } = require('../db/pool');
const config = require('../config/env');
const { signAccessToken, signRefreshToken, hashPassword, verifyPassword, requireAuth } = require('../middleware/auth');
const billing = require('../services/billing');
const { slugify, ApiError } = require('../utils/helpers');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();

function tokensFor(user) {
  return { accessToken: signAccessToken(user), refreshToken: signRefreshToken(user) };
}

router.post('/register', async (req, res, next) => {
  try {
    const { email, password, fullName, businessName, industry } = req.body;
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
    try {
      // Trial eligibility (incl. duplicate-trial check by owner email) is
      // enforced in the canonical billing service.
      await billing.startTrial(tenantId, { ownerEmail: email, businessName }, user.insertId);
    } catch (e) {
      // Trial start failure must not leave a half-created account.
      await query('DELETE FROM tenants WHERE id = ?', [tenantId]);
      throw e;
    }
    const userRow = { id: user.insertId, tenant_id: tenantId, role: 'owner', email };
    await auditLog({ tenantId, userId: user.insertId, action: 'register', entityType: 'tenant', entityId: tenantId, ipAddress: req.ip });
    res.status(201).json({ ...tokensFor(userRow), user: { id: userRow.id, email, fullName: fullName || null, tenantId, role: 'owner' } });
  } catch (e) { next(e); }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) throw new ApiError(400, 'email and password are required');
    const [user] = await query('SELECT * FROM users WHERE email = ? AND is_active = 1 LIMIT 1', [email]);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new ApiError(401, 'Invalid email or password');
    }
    await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [user.id]);
    await auditLog({ tenantId: user.tenant_id, userId: user.id, action: 'login', ipAddress: req.ip });
    res.json({ ...tokensFor(user), user: { id: user.id, email: user.email, fullName: user.full_name, tenantId: user.tenant_id, role: user.role } });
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
    res.json(tokensFor(user));
  } catch (e) {
    next(e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError' ? new ApiError(401, 'Invalid or expired refresh token') : e);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [user] = await query('SELECT id, tenant_id, email, full_name, role FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (!user) throw new ApiError(404, 'User not found');
    res.json({ data: user });
  } catch (e) { next(e); }
});

module.exports = router;
