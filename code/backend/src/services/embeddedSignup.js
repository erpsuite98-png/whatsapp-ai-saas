// Embedded Signup — NOTES ONLY. NOT IMPLEMENTED YET.
// Canonical stub (ported from archived src/whatsapp/embeddedSignup.js).
// BLOCKED:
//  - Meta App "erpsuite" exists (App ID 1419527270258251, Development mode,
//    2026-12-06) but the test WABA / test phone number do not yet exist —
//    Meta blocks creating a business portfolio for 1 hour after a new
//    Facebook account; retry about 04:45 PKT on 2026-12-06.
//  - Business Verification, App Review (whatsapp_business_messaging /
//    whatsapp_business_management), Advanced Access, Tech Provider status
//    — all UNVERIFIED / TO CHECK.
//  - Ordinary developer test access does NOT automatically authorise
//    commercial onboarding of other businesses.
// Intended flow: owner clicks "Connect WhatsApp" -> Meta Embedded Signup
// popup -> Meta returns a `code` -> server-side ONLY exchange the code for
// a system-user / WABA token (client_secret never in the browser) -> store
// encrypted, subscribe the WABA to the app webhook, send a test message.
const config = require('../config/env');

const EMBEDDED_SIGNUP_STATUS = {
  appId: config.meta.appId || null,
  implemented: false,
  blockedOn: [
    'Test WABA / test phone number (business portfolio 1-hour block)',
    'Business Verification',
    'App Review: whatsapp_business_messaging, whatsapp_business_management',
    'Advanced Access',
    'Tech Provider status (for onboarding other businesses)',
  ],
  requiredPermissions: ['whatsapp_business_messaging', 'whatsapp_business_management'],
  webhookUrl: 'https://aiagent.erpsuite.store/api/whatsapp/webhook',
};

async function exchangeCodeForToken(code, fetchImpl) {
  if (!code) throw new Error('exchangeCodeForToken: code is required.');
  if (!config.meta.appId || !config.meta.appSecret) {
    throw new Error('Embedded Signup is BLOCKED: META_APP_ID / META_APP_SECRET are not set. Do not invent an App ID.');
  }
  const doFetch = fetchImpl || fetch;
  const url = `https://graph.facebook.com/${config.meta.graphApiVersion}/oauth/access_token`
    + `?client_id=${encodeURIComponent(config.meta.appId)}`
    + `&client_secret=${encodeURIComponent(config.meta.appSecret)}`
    + `&code=${encodeURIComponent(code)}`;
  const res = await doFetch(url);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`Meta token exchange failed (${res.status}): ${(data && data.error && data.error.message) || 'unknown error'}`);
  }
  return {
    accessToken: data.access_token,
    tokenType: data.token_type || 'bearer',
    expiresInSeconds: data.expires_in != null ? Number(data.expires_in) : null,
  };
}

module.exports = { EMBEDDED_SIGNUP_STATUS, exchangeCodeForToken };
