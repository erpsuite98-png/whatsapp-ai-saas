// Meta WhatsApp Cloud API client — canonical send path.
// Sends only via the official Graph API. Per-tenant token is decrypted
// from whatsapp_accounts.access_token_enc. Graph API version comes from
// env (META_GRAPH_API_VERSION, default v27.0 — latest in Meta's changelog,
// released 4 Nov 2026; v21.0 is removed 21 Jan 2027, re-confirm at deploy).
//
// Ported from archived src/whatsapp/client.js: MetaApiError with
// retryable = 429/5xx only, sendText / sendTemplate, sendWithRetry with
// backoff, backoffMinutesForAttempt. The old thin client
// (sendWhatsAppMessage only) is kept as the worker-facing wrapper so
// queueWorker does not change its call site.
const config = require('../config/env');
const { decryptToken } = require('../utils/crypto');

const RETRY_BACKOFF_MINUTES = [1, 5, 15, 60, 240];

class MetaApiError extends Error {
  constructor(message, status, code, metaBody) {
    super(message);
    this.name = 'MetaApiError';
    this.status = status;
    this.code = code;
    this.metaBody = metaBody;
  }
  get retryable() {
    return this.status === 429 || (this.status >= 500 && this.status < 600) || this.status === 0;
  }
}

function isRetryableStatus(status) {
  return status === 429 || (status >= 500 && status < 600);
}

function backoffMinutesForAttempt(attempt) {
  return RETRY_BACKOFF_MINUTES[attempt - 1] !== undefined
    ? RETRY_BACKOFF_MINUTES[attempt - 1]
    : RETRY_BACKOFF_MINUTES[RETRY_BACKOFF_MINUTES.length - 1];
}

async function graphPost({ phoneNumberId, accessToken, body, fetchImpl }) {
  if (!phoneNumberId) throw new Error('graphPost: phoneNumberId is required.');
  if (!accessToken) throw new Error('graphPost: access token is required (decrypted).');
  const doFetch = fetchImpl || fetch;
  const url = `https://graph.facebook.com/${config.meta.graphApiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;
  let res;
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new MetaApiError(`Network error calling Meta Graph API: ${err.message}`, 0, null, null);
  }
  let data = null;
  try { data = await res.json(); } catch { /* Meta may return empty body on error */ }
  if (!res.ok) {
    const errObj = data && data.error ? data.error : {};
    throw new MetaApiError(
      `Meta Graph API ${res.status}: ${errObj.message || 'unknown error'}`,
      res.status,
      errObj.code != null ? String(errObj.code) : null,
      data
    );
  }
  return data;
}

async function sendText({ phoneNumberId, accessToken, to, text, previewUrl = false, fetchImpl }) {
  const data = await graphPost({
    phoneNumberId, accessToken, fetchImpl,
    body: {
      messaging_product: 'whatsapp', recipient_type: 'individual', to,
      type: 'text', text: { preview_url: previewUrl, body: text },
    },
  });
  const waMessageId = data && data.messages && data.messages[0] ? data.messages[0].id : null;
  return { waMessageId, raw: data };
}

async function sendTemplate({ phoneNumberId, accessToken, to, templateName, languageCode = 'en_US', components = [], fetchImpl }) {
  if (!templateName) throw new Error('sendTemplate: templateName is required.');
  const data = await graphPost({
    phoneNumberId, accessToken, fetchImpl,
    body: {
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name: templateName, language: { code: languageCode }, components },
    },
  });
  const waMessageId = data && data.messages && data.messages[0] ? data.messages[0].id : null;
  return { waMessageId, raw: data };
}

// Retry with backoff. In the Cron worker this is a DB-level delay
// (available_at), not a sleep — this helper only sleeps when called
// inline (tests/dev). Never double-send: retries reuse the same payload.
async function sendWithRetry(sendFn, { maxAttempts = 5 } = {}) {
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await sendFn(attempt);
    } catch (err) {
      lastError = err;
      const retryable = err instanceof MetaApiError ? err.retryable : isRetryableStatus(err.status || 0);
      if (!retryable || attempt === maxAttempts) throw err;
      const delayMin = backoffMinutesForAttempt(attempt);
      await new Promise((r) => setTimeout(r, delayMin * 60 * 1000));
    }
  }
  throw lastError;
}

async function sendWhatsAppMessage({ phoneNumberId, accessTokenEnc, to, body, messageType = 'text', templateName = null, templateParams = null }) {
  const token = decryptToken(accessTokenEnc);
  if (!token) throw new Error('WhatsApp account has no access token — owner must reconnect');
  if (messageType === 'template') {
    return sendTemplate({ phoneNumberId, accessToken: token, to, templateName, components: templateParams || [] });
  }
  return sendText({ phoneNumberId, accessToken: token, to, text: body });
}

module.exports = {
  sendWhatsAppMessage, MetaApiError, isRetryableStatus, graphPost,
  sendText, sendTemplate, sendWithRetry, backoffMinutesForAttempt,
  RETRY_BACKOFF_MINUTES,
};
