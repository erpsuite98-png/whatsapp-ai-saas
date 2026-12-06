// Express app. Stateless; no sessions, no WebSockets.
// Webhook POST needs the raw body for HMAC signature verification, so the
// JSON parser captures it via `verify` (req.rawBody) before parsing.
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { ping } = require('./db/pool');
const { requireAuth, requireTenant, requireRole } = require('./middleware/auth');
const { authLimiter, apiLimiter, webhookLimiter } = require('./middleware/rateLimit');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { tenantCrud } = require('./routes/_crud');

const app = express();

// Behind the Hostinger reverse proxy: trust exactly ONE proxy hop, so
// req.ip (used by express-rate-limit as the per-client key) is the real
// client IP from X-Forwarded-For. Without this, express-rate-limit logs a
// ValidationError ("X-Forwarded-For header is set but the Express 'trust
// proxy' setting is false") and all clients share the proxy's IP as one
// rate-limit bucket. Use 1, not true: only the single Hostinger hop is
// trusted, so a client cannot spoof extra forwarded entries.
app.set('trust proxy', 1);

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false })); // API only; frontend sets its own CSP
app.use(cors({ origin: process.env.FRONTEND_ORIGIN || 'https://aiagent.erpsuite.store', credentials: true }));
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => { req.rawBody = buf; },
}));
app.use(express.urlencoded({ extended: false }));

// Global rate limit (public APIs); auth/webhook have stricter limits below.
// Canonical limiters live in middleware/rateLimit.js (ported from the
// archived security module); there is only ONE set of limiters.
app.use(apiLimiter);

app.get('/health', async (_req, res) => {
  let db = false;
  try { db = await ping(); } catch { db = false; }
  res.json({ status: 'ok', service: 'aiagent-backend', db: db ? 'up' : 'down', time: new Date().toISOString() });
});

// Public
app.use('/api/auth', authLimiter, require('./routes/auth'));
app.use('/api/whatsapp', webhookLimiter, require('./routes/whatsapp'));

// Authenticated, tenant-scoped
app.use('/api/dashboard', requireAuth, requireTenant, require('./routes/dashboard'));
app.use('/api/onboarding', requireAuth, requireTenant, require('./routes/onboarding'));
app.use('/api/tenants', requireAuth, requireTenant, require('./routes/tenants'));
app.use('/api/conversations', requireAuth, requireTenant, require('./routes/conversations'));
// The frontend calls the inbox at /api/inbox/conversations — same canonical
// conversations router, same shape; there is only ONE inbox implementation.
app.use('/api/inbox/conversations', requireAuth, requireTenant, require('./routes/conversations'));
app.use('/api/subscriptions', requireAuth, requireTenant, require('./routes/subscriptions'));
app.use('/api/worker', require('./routes/worker'));

app.use('/api/products', requireAuth, requireTenant, tenantCrud({
  table: 'products',
  columns: ['id', 'tenant_id', 'name', 'sku', 'description', 'price_pkr', 'is_available', 'category', 'created_at', 'updated_at'],
  createFields: ['name', 'sku', 'description', 'price_pkr', 'is_available', 'category'],
  updateFields: ['name', 'sku', 'description', 'price_pkr', 'is_available', 'category'],
  searchColumn: 'name',
}));
app.use('/api/faqs', requireAuth, requireTenant, tenantCrud({
  table: 'faqs',
  columns: ['id', 'tenant_id', 'question', 'answer', 'keywords', 'category', 'is_active', 'created_at', 'updated_at'],
  createFields: ['question', 'answer', 'keywords', 'category', 'is_active'],
  updateFields: ['question', 'answer', 'keywords', 'category', 'is_active'],
  searchColumn: 'question',
}));
app.use('/api/policies', requireAuth, requireTenant, tenantCrud({
  table: 'policies',
  columns: ['id', 'tenant_id', 'policy_type', 'title', 'body', 'is_active', 'created_at', 'updated_at'],
  createFields: ['policy_type', 'title', 'body', 'is_active'],
  updateFields: ['title', 'body', 'is_active'],
}));
// Messages are read-only via the API (they are created by the webhook/worker).
app.use('/api/messages', requireAuth, requireTenant, tenantCrud({
  table: 'messages',
  columns: ['id', 'tenant_id', 'conversation_id', 'customer_id', 'wa_message_id', 'direction', 'sender_type', 'message_type', 'body_text', 'detected_language', 'engine_used', 'status', 'created_at'],
  createFields: [], updateFields: [],
  orderBy: 'created_at DESC',
}));

// Super Admin only
app.use('/api/admin', requireAuth, requireRole('super_admin'), require('./routes/admin'));

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
