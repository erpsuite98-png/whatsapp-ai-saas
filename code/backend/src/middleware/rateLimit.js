// Rate limiters — canonical JS port of archived src/security/rateLimit.ts.
// Hostinger-compatible in-memory store (express-rate-limit). If the app
// ever runs as more than one process, move the store to MySQL — do not
// silently allow per-process limits to be bypassed. All limiters return
// 429 with Retry-After, never a stack trace.
const rateLimit = require('express-rate-limit');

// Auth endpoints: brute-force protection. 10 attempts / 15 min per IP.
// (The old app.js used 30 — tightened to the security module's value.)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});

// General API: 600 requests / 15 min per IP (kept from app.js — the
// security module's 300 would throttle the frontend's 8–10 s polling).
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

// AI endpoints: 60 requests / 1 min per tenant (prevents one tenant's loop
// from exhausting the shared Gemini Free Tier quota for everyone else).
const aiLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: (req) => {
    const tenantId = req.tenantId || (req.user && req.user.tenantId);
    return tenantId ? `tenant:${tenantId}` : `ip:${req.ip || 'unknown'}`;
  },
  message: { error: 'AI rate limit reached. Please try again shortly.' },
});

// Webhook endpoint: generous, because Meta retries. Abuse is handled by
// signature verification first, not by this limiter.
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000, limit: 600, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many webhook requests.' },
});

module.exports = { authLimiter, apiLimiter, aiLimiter, webhookLimiter };
