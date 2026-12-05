// Environment + config. All secrets come from process.env — never hard-coded.
// Fails fast on missing required secrets in production.
require('dotenv').config();

function required(name) {
  const v = process.env[name];
  if (!v || v.startsWith('CHANGE_ME')) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Missing required env var: ${name}`);
    }
    // In development/test, allow placeholders so the skeleton can boot and be
    // inspected without real credentials. Real deployments must set them.
    // eslint-disable-next-line no-console
    console.warn(`[config] ${name} is not set (placeholder) — set it before production use.`);
    return v || '';
  }
  return v;
}

// JWT secrets must be at least 32 characters (ported from archived
// src/security/auth.ts). In production this is fatal; in dev it warns.
function jwtSecret(name) {
  const v = required(name);
  if (v && v.length < 32) {
    const msg = `${name} must be at least 32 characters.`;
    if (process.env.NODE_ENV === 'production') throw new Error(msg);
    // eslint-disable-next-line no-console
    console.warn(`[config] ${msg}`);
  }
  return v;
}

// Env aliases: the archived WhatsApp module used WHATSAPP_* names, the
// backend skeleton used META_* names. Both are accepted so the two never
// diverge into two different credential sets; WHATSAPP_* wins when both set.
const envAlias = (primary, alias) => process.env[primary] || process.env[alias] || '';

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  baseUrl: process.env.BASE_URL || 'https://aiagent.erpsuite.store',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || '',
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  },
  jwt: {
    secret: jwtSecret('JWT_SECRET'),
    refreshSecret: jwtSecret('JWT_REFRESH_SECRET'),
    // Access tokens are short-lived (15 min, ported from archived
    // src/security/auth.ts); refresh tokens (7 days) renew them.
    accessExpires: process.env.JWT_ACCESS_EXPIRES || '15m',
    refreshExpires: process.env.JWT_REFRESH_EXPIRES || '7d',
  },
  tokenEncryptionKey: required('TOKEN_ENCRYPTION_KEY'),
  meta: {
    appId: envAlias('WHATSAPP_APP_ID', 'META_APP_ID'),
    appSecret: envAlias('WHATSAPP_APP_SECRET', 'META_APP_SECRET'),
    graphApiVersion: envAlias('WHATSAPP_GRAPH_API_VERSION', 'META_GRAPH_API_VERSION') || 'v21.0',
    verifyToken: envAlias('WHATSAPP_VERIFY_TOKEN', 'META_VERIFY_TOKEN'),
    testAccessToken: envAlias('WHATSAPP_ACCESS_TOKEN', 'META_TEST_ACCESS_TOKEN'),
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    // Default model is the free-tier model listed on the AI Studio
    // rate-limit page 2026-12-06 — verify at deploy time, override
    // with GEMINI_MODEL if it changed.
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash-lite',
  },
  worker: {
    secret: process.env.WORKER_SECRET || '',
    batchSize: Number(process.env.WORKER_BATCH_SIZE || 25),
  },
};
