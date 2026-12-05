// JWT auth + tenant resolution + role checks.
// Tenant is derived server-side from the JWT — never trusted from the client.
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

module.exports = { signAccessToken, signRefreshToken, hashPassword, verifyPassword, requireAuth, requireTenant, requireRole };
