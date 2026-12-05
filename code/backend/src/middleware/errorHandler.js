// Error handler (last middleware) + audit logging helper.
// Errors are JSON { error: { message, code } }; stack is never leaked in production.
// Audit details are scrubbed (ported from archived src/security/audit.ts):
// passwords, tokens, secrets, API keys, OTPs and card details are never
// written to audit_logs, even if a caller passes them by mistake.
const { query } = require('../db/pool');

const SENSITIVE_KEYS = ['password', 'token', 'secret', 'api_key', 'apikey', 'otp', 'card'];

function scrubAuditDetails(details) {
  if (!details || typeof details !== 'object') return details || null;
  const out = {};
  for (const [key, value] of Object.entries(details)) {
    if (SENSITIVE_KEYS.some((s) => String(key).toLowerCase().includes(s))) continue;
    out[key] = value;
  }
  return out;
}

function errorHandler(err, req, res, _next) {
  const status = err.status || 500;
  const message = status >= 500 && process.env.NODE_ENV === 'production'
    ? 'Internal server error'
    : err.message || 'Internal server error';
  if (status >= 500) console.error(err); // eslint-disable-line no-console
  res.status(status).json({ error: { message, code: err.code || null } });
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: { message: `Route not found: ${req.method} ${req.path}` } });
}

async function auditLog({ tenantId = null, userId = null, action, entityType = null, entityId = null, details = null, ipAddress = null }) {
  try {
    await query(
      `INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tenantId, userId, action, entityType, entityId, details ? JSON.stringify(scrubAuditDetails(details)) : null, ipAddress]
    );
  } catch (e) {
    // Audit logging must never break the request it records.
    console.error('[audit] failed to write audit log:', e.message); // eslint-disable-line no-console
  }
}

module.exports = { errorHandler, notFoundHandler, auditLog, scrubAuditDetails };
