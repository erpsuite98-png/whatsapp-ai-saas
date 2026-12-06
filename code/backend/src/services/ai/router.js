// AI ROUTER — the single entry point the queue worker calls for an
// incoming WhatsApp message. Canonical JS port of src/ai/router.ts.
// Order is locked:
//   1. Human takeover / AI paused  -> NO AI reply (human)
//   2. Subscription / trial expired -> NO AI reply (system notice)
//   3. Sensitive / transactional    -> FAQ ONLY, never Gemini; else human
//   4. ENGINE A — Smart FAQ         -> high-confidence answer from tenant DB
//   4b. AI cap check (Gemini only)   -> cap exceeded: human handover, no Gemini call
//       FAQ answers are free/local and are NOT capped; the check runs only
//       after FAQ misses, before Gemini. input.capCheck is supplied by the
//       worker; if absent, the router proceeds as before (fail-open).
//   5. ENGINE B — Gemini            -> non-sensitive, no FAQ match, quota left
//   6. No answer / quota exhausted  -> polite fallback + human handover
// The router never invents prices / availability / policies.
const { detectLanguage } = require('./language');
const { checkSensitive, hasTransactionalIntent } = require('./privacy');
const { answerFromKnowledgeBase, loadKnowledgeBase } = require('./faq');
const { askGemini } = require('./gemini');

const FALLBACK_MESSAGES = {
  ur: 'اس کا جواب میرے پاس ابھی نہیں ہے، میں آپ کو ہمارے نمائندے سے جوڑ دیتا ہوں۔ براہ کرم تھوڑا انتظار کریں۔',
  roman_ur: 'Is ka jawab mere paas abhi nahi hai, main aap ko human agent se connect kar deta hun. Thora wait karen, shukriya.',
  en: "I don't have the answer to that yet — I'm connecting you to a human agent. Please wait a moment, thank you.",
};
const SUBSCRIPTION_PAUSED_MESSAGE = {
  ur: 'اس کاروبار کی سبسکرپشن ختم ہو گئی ہے، اس لیے خودکار جواب بند ہے۔ براہ کرم کاروبار سے براہ راست رابطہ کریں۔',
  roman_ur: 'Is business ki subscription khatam ho gayi hai, is liye automatic jawab band hai. Barah-e-karam business se direct rabta karen.',
  en: 'This business subscription has expired, so automated replies are paused. Please contact the business directly.',
};

async function recordAiUsage(dbQuery, tenantId, engine, { requests = 1, tokensIn = 0, tokensOut = 0, fallbackCount = 0, quotaExhaustedCount = 0 } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  await dbQuery(
    `INSERT INTO ai_usage (tenant_id, usage_date, engine, requests, tokens_in, tokens_out, fallback_count, quota_exhausted_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE requests = requests + VALUES(requests),
       tokens_in = tokens_in + VALUES(tokens_in), tokens_out = tokens_out + VALUES(tokens_out),
       fallback_count = fallback_count + VALUES(fallback_count),
       quota_exhausted_count = quota_exhausted_count + VALUES(quota_exhausted_count)`,
    [tenantId, today, engine, requests, tokensIn, tokensOut, fallbackCount, quotaExhaustedCount]
  );
}

// dbQuery: (sql, params) => rows. input: { tenantId, aiPaused,
// subscriptionActive, message, history? }
async function routeMessage(dbQuery, input) {
  const language = detectLanguage(input.message);
  const sensitive = checkSensitive(input.message);
  const transactional = hasTransactionalIntent(input.message);
  const isSensitive = sensitive.sensitive || transactional;
  const base = {
    language,
    sensitive: isSensitive,
    sensitiveReasons: sensitive.sensitive ? sensitive.reasons : transactional ? ['transactional_intent'] : [],
    quotaExhausted: false, tokensIn: 0, tokensOut: 0,
  };
  if (input.aiPaused) {
    return { ...base, engine: 'human', reply: '', confidence: 1, reason: 'ai_paused_human_takeover' };
  }
  if (!input.subscriptionActive) {
    return { ...base, engine: 'none', reply: SUBSCRIPTION_PAUSED_MESSAGE[language], confidence: 1, reason: 'subscription_expired' };
  }
  const kb = await loadKnowledgeBase(dbQuery, input.tenantId);
  const history = input.history || [];
  const faq = answerFromKnowledgeBase(kb, input.message);
  if (faq.found && faq.answer) {
    await recordAiUsage(dbQuery, input.tenantId, 'faq', { requests: 1 });
    return { ...base, engine: 'faq', reply: faq.answer, confidence: faq.confidence, reason: `faq_match:${faq.source}` };
  }
  // Step 4b — AI cap (Gemini only). FAQ already missed, so a Gemini call
  // is next; if the plan's AI cap is exhausted, hand over to a human
  // instead and never call Gemini. No ai_usage row is recorded: no AI
  // was used. input.capCheck absent => worker did not supply it; proceed.
  if (input.capCheck && input.capCheck.allowed === false) {
    return { ...base, engine: 'human', reply: FALLBACK_MESSAGES[language], confidence: faq.confidence, reason: 'ai_cap_exceeded', quotaExhausted: false, capExceeded: true };
  }
  if (isSensitive) {
    return { ...base, engine: 'human', reply: FALLBACK_MESSAGES[language], confidence: faq.confidence, reason: 'sensitive_no_faq_match_human_handover' };
  }
  const gemini = await askGemini(kb, history, input.message, language, input.fetchFn);
  if (gemini.ok && gemini.text) {
    await recordAiUsage(dbQuery, input.tenantId, 'gemini', { requests: 1, tokensIn: gemini.tokensIn, tokensOut: gemini.tokensOut });
    return { ...base, engine: 'gemini', reply: gemini.text, confidence: 0.7, tokensIn: gemini.tokensIn, tokensOut: gemini.tokensOut, reason: `gemini_ok:${gemini.model}` };
  }
  const quotaExhausted = gemini.error === 'quota_exhausted';
  await recordAiUsage(dbQuery, input.tenantId, 'gemini', { requests: 1, tokensIn: gemini.tokensIn, fallbackCount: 1, quotaExhaustedCount: quotaExhausted ? 1 : 0 });
  return { ...base, engine: 'human', reply: FALLBACK_MESSAGES[language], confidence: faq.confidence, quotaExhausted, tokensIn: gemini.tokensIn, reason: `gemini_failed:${gemini.error || 'unknown'}_fallback_human` };
}

module.exports = { routeMessage, recordAiUsage, FALLBACK_MESSAGES, SUBSCRIPTION_PAUSED_MESSAGE };
