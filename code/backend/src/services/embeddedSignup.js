// Embedded Signup — NOTES ONLY. NOT IMPLEMENTED YET.
// Canonical stub (ported from archived src/whatsapp/embeddedSignup.js).
// DONE 2026-12-06:
//  - Meta App "erpsuite" exists (App ID 1419527270258251, Development mode)
//  - Business portfolio "Erpsuite" exists (business ID 1164845869271348)
//  - Step 1 "Claim a WhatsApp test number" — COMPLETED:
//    test WABA ID 1125014660368469, test phone number ID 1530930656766890,
//    test phone number +1 (555) 194-5793. A temporary access token was
//    generated via Facebook Login for Business (scopes
//    whatsapp_business_management + whatsapp_business_messaging); its
//    VALUE was never shared and is NOT in this repo — copy it from the
//    Meta App dashboard into the Hostinger env var WHATSAPP_ACCESS_TOKEN.
//  - Business email confirmation (link sent to erpsuite98@gmail.com) is
//    still PENDING — user action, not a code task.
// BLOCKED (production, not started):
//  - Step 2 Production setup, Step 3 Business verification,
//    App Review (whatsapp_business_messaging /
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
  wabaId: config.meta.wabaId || null,
  phoneNumberId: config.meta.phoneNumberId || null,
  testPhoneNumber: config.meta.testPhoneNumber || null,
  testNumberClaimed: Boolean(config.meta.wabaId && config.meta.phoneNumberId),
  businessEmailConfirmationPending: true,
  implemented: false,
  blockedOn: [
    'Business Verification',
    'App Review: whatsapp_business_messaging, whatsapp_business_management',
    'Advanced Access',
    'Tech Provider status (for onboarding other businesses)',
    'Business email confirmation (link sent to erpsuite98@gmail.com)',
  ],
  requiredPermissions: ['whatsapp_business_messaging', 'whatsapp_business_management'],
  webhookUrl: config.meta.webhookUrl || 'https://aiagent.erpsuite.store/api/whatsapp/webhook',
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
