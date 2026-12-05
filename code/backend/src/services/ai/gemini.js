// ENGINE B — Gemini (Google Gemini Free Tier).
// Canonical JS port of src/ai/geminiClient.ts. Fixes vs the old thin JS
// engine (services/geminiEngine.js, archived):
//  - Auth via `x-goog-api-key` header, NOT a ?key= query string (the old
//    version put the key in the URL, where it lands in logs).
//  - Default model gemini-2.5-flash-lite (free-tier model listed on the AI
//    Studio rate-limit page 2026-12-06 — verify at deploy time, override
//    with GEMINI_MODEL). The old version refused with no model configured.
//  - In-memory per-tenant rate limiting (10/min/tenant, 60/min global,
//    env-configurable — no Redis on Hostinger).
//  - 429 / quota-403 / 503 reported as structured errors; never retried
//    in a tight loop.
// Key ONLY from process.env.GEMINI_API_KEY. Missing key -> 'no_api_key',
// never a crash. Prompt built ONLY from the calling tenant's data.
const config = require('../../config/env');
const { languageInstruction } = require('./language');

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-2.5-flash-lite';

// Read the key/model from the environment at CALL time, not at module
// load time — otherwise tests (and key rotation at deploy time) cannot
// change them without restarting the process.
function currentApiKey() {
  return String(process.env.GEMINI_API_KEY || config.gemini.apiKey || '').trim();
}
function getGeminiModel() {
  return String(process.env.GEMINI_MODEL || config.gemini.model || DEFAULT_MODEL).trim();
}
function hasGeminiKey() {
  return Boolean(currentApiKey());
}
function estimateTokens(text) {
  if (!text) return 0;
  const urduChars = (String(text).match(/[\u0600-\u06FF]/g) || []).length;
  const otherChars = String(text).length - urduChars;
  return Math.ceil(urduChars / 2 + otherChars / 4);
}

function buildGeminiPrompt(kb, history, userMessage, language) {
  const t = kb.tenant;
  const productLines = kb.products.slice(0, 20)
    .map((p) => `- ${p.name}: ${p.price_pkr === null || p.price_pkr === undefined ? 'price not listed' : `PKR ${p.price_pkr}`}${p.is_available ? '' : ' (not available)'}`)
    .join('\n');
  const faqLines = kb.faqs.slice(0, 20).map((f) => `Q: ${f.question}\nA: ${f.answer}`).join('\n');
  const policyLines = kb.policies.map((p) => `${p.title}: ${p.body}`).join('\n');
  const hours = t.opening_hours_json || 'not listed';
  const historyLines = (history || []).slice(-10)
    .map((m) => `${m.role === 'customer' || m.sender_type === 'customer' ? 'Customer' : 'Assistant'}: ${m.text || m.body_text || ''}`)
    .join('\n');
  return [
    `You are the WhatsApp assistant for "${t.business_name}"${t.industry ? `, a ${t.industry} business` : ''} in Pakistan.`,
    t.description ? `About the business: ${t.description}` : '',
    t.ai_instructions ? `Owner instructions for how to behave: ${t.ai_instructions}` : '',
    '',
    'Business facts — answer ONLY from these. If a price, product, timing or policy is not listed here, say you do not have that information and offer to connect the customer to a human. Never invent a price, availability or policy.',
    `Address: ${t.address || 'not listed'}${t.city ? `, ${t.city}` : ''}`,
    `Opening hours (JSON): ${hours}`,
    productLines ? `Products:\n${productLines}` : 'Products: none listed.',
    faqLines ? `FAQs:\n${faqLines}` : '',
    policyLines ? `Policies:\n${policyLines}` : '',
    '',
    historyLines ? `Recent conversation:\n${historyLines}` : '',
    '',
    languageInstruction(language),
    `Customer message: ${userMessage}`,
    'Reply helpfully and briefly, as a WhatsApp message (no markdown headings, no long paragraphs).',
  ].filter((line) => line !== '').join('\n');
}

const tenantWindows = new Map();
const MAX_PER_TENANT_PER_MINUTE = Number(process.env.GEMINI_PER_TENANT_RPM || 10);
const GLOBAL_PER_MINUTE = Number(process.env.GEMINI_GLOBAL_RPM || 60);
const globalWindow = [];
function withinLimit(window, limit, now) {
  while (window.length && window[0] <= now - 60000) window.shift();
  return window.length < limit;
}
function checkLocalRateLimit(tenantId) {
  const now = Date.now();
  const tw = tenantWindows.get(tenantId) || [];
  tenantWindows.set(tenantId, tw);
  if (!withinLimit(tw, MAX_PER_TENANT_PER_MINUTE, now)) return false;
  if (!withinLimit(globalWindow, GLOBAL_PER_MINUTE, now)) return false;
  tw.push(now);
  globalWindow.push(now);
  return true;
}

async function askGemini(kb, history, userMessage, language, fetchFn) {
  const model = getGeminiModel();
  const prompt = buildGeminiPrompt(kb, history, userMessage, language);
  const tokensIn = estimateTokens(prompt);
  if (!hasGeminiKey()) {
    return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'no_api_key' };
  }
  if (!checkLocalRateLimit(kb.tenant.id)) {
    return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'rate_limited' };
  }
  const doFetch = fetchFn || fetch;
  let res;
  try {
    res = await doFetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': currentApiKey() },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 500 },
      }),
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'api_error' };
  }
  if (!res.ok) {
    const retryAfter = Number((res.headers && res.headers.get && res.headers.get('retry-after')) || 0) || undefined;
    if (res.status === 429) {
      return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'quota_exhausted', retryAfterSeconds: retryAfter };
    }
    if (res.status === 503) {
      return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'api_error', retryAfterSeconds: retryAfter };
    }
    let detail = '';
    try {
      const body = await res.json();
      detail = (body && body.error && body.error.message) || '';
      if (res.status === 403 && /quota|exceed|limit/i.test(detail)) {
        return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'quota_exhausted' };
      }
    } catch { /* non-JSON error body */ }
    return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'api_error' };
  }
  const body = await res.json();
  const text = body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts
    ? body.candidates[0].content.parts.map((p) => p.text || '').join('').trim() : '';
  if (!text) {
    return { ok: false, text: null, tokensIn, tokensOut: 0, model, error: 'api_error' };
  }
  return {
    ok: true, text,
    tokensIn: (body.usageMetadata && body.usageMetadata.promptTokenCount) || tokensIn,
    tokensOut: (body.usageMetadata && body.usageMetadata.candidatesTokenCount) || estimateTokens(text),
    model,
  };
}

module.exports = { getGeminiModel, hasGeminiKey, estimateTokens, buildGeminiPrompt, checkLocalRateLimit, askGemini };
