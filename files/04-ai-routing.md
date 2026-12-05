# 04 — AI Routing: FAQ first, Gemini second, human third
## WhatsApp AI Assistant — aiagent.erpsuite.store

**Date:** 2026-12-06 | **Status:** Engine modules built and tested (17/17 tests pass, strict `tsc` clean). No live deployment, no Gemini call made, no Meta integration in this module.
**Code:** `code/backend/src/ai/` — `types.ts`, `language.ts`, `privacy.ts`, `faqEngine.ts`, `geminiClient.ts`, `usage.ts`, `router.ts`, `index.ts`, `__tests__/ai.test.ts`

## 1. The routing order (locked)

For every incoming WhatsApp message, the queue worker calls one function:

```ts
import { routeMessage } from './ai/index.js';
const result = await routeMessage(db, {
  tenantId,            // from the authenticated session / webhook routing — never from the client
  aiPaused,            // conversations.ai_paused
  subscriptionActive,  // false when trial / paid subscription has expired
  message,             // customer text
  history,             // last ~10 messages of THIS conversation only
});
```

| Step | Check | Outcome |
|---|---|---|
| 1 | Human takeover / Pause AI (`ai_paused = 1`) | **No AI reply.** Engine = `human`, empty reply. The worker must not send anything. |
| 2 | Trial / subscription expired | **No AI reply.** A short "subscription expired" notice in the customer's language. History is preserved. |
| 3 | Sensitive / transactional? (phone, CNIC, card, bank, order/payment details) | **FAQ only, never Gemini.** If Engine A has no answer → human handover. |
| 4 | **ENGINE A — Smart FAQ** (MySQL, tenant-scoped) | Confidence ≥ 0.45 → answer from the tenant's own data, no external call. |
| 5 | **ENGINE B — Gemini Free Tier** | Only for non-sensitive messages with no FAQ match, and only if quota remains. Prompt = this tenant's profile + FAQs/products/policies + recent history only. |
| 6 | No answer / Gemini failed (429, 503, no key) | Polite fallback in the customer's language + **human handover** (marked unanswered for the owner). |

Prices, availability and policies **always** come from the database (products / policies tables). If the value is not in the DB, the engine returns "not found" — it never invents a price.

## 2. Engine A — Smart FAQ

- No external AI calls. Pure MySQL + token-overlap scoring.
- Sources, in order: product price/availability → opening hours → address → delivery/return policy → generic FAQ (question + keywords + answer).
- Confidence: 0–1. `< 0.45` = not found; `0.45–0.74` = medium; `≥ 0.75` = high.
- Common words ("do", "you", "kya", "hai") are stopwords for scoring, so *"Do you sell bicycles?"* does **not** match *"Do you deliver?"* (verified by test).
- All queries carry `WHERE tenant_id = ?`.

## 3. Engine B — Gemini

- Key **only** from `process.env.GEMINI_API_KEY`. Never hard-coded, never in code or docs.
- Model **only** from `process.env.GEMINI_MODEL` (default `gemini-2.5-flash-lite` — the free-tier model on the AI Studio rate-limit page on 2026-12-06; verify at deploy time and override via env if it changed).
- Auth via `x-goog-api-key` header, not a `?key=` URL, so the key never lands in logs.
- Token counting: `usageMetadata` from the API when present, otherwise a character-based estimate.
- Rate limiting: in-memory per-tenant guard (default 10 req/min/tenant, 60/min global, via `GEMINI_PER_TENANT_RPM` / `GEMINI_GLOBAL_RPM` env vars) — Hostinger has no Redis. Gemini's own quota is authoritative.
- **Quota exhaustion (HTTP 429, quota 403, 503):** reported as a structured error, counted in `ai_usage.quota_exhausted_count`, and the router falls back to human handover. Never retried in a tight loop.
- Usage is recorded per tenant per day in `ai_usage` (requests, tokens in/out, fallbacks, quota events) — feeds the owner dashboard.

## 4. Privacy rule (locked)

Do **not** send sensitive customer data to Gemini by default: phone numbers (Pakistani `03XX` / `+92`), CNIC, card numbers, IBAN, email addresses, home addresses, order/payment references. `privacy.ts` detects these plus transactional intent (order / pay / refund / complaint with personal data). Such messages get Engine A only, or human handover. `redactSensitive()` exists as a safety net for logs/prompts, but the router must not send sensitive messages to Gemini at all.

## 5. Language detection

- Urdu script (U+0600–U+06FF) present → `ur`
- Latin script with Roman Urdu markers (`kya`, `hai`, `kitne`, `kahan`, …) → `roman_ur`
- Otherwise → `en`
- The reply is always in the **customer's** language, never the owner's. Stored per message as `detected_language`.

## 6. Worked examples

### Example 1 — Price (FAQ, Roman Urdu)
- Customer: `Atta 10kg ki price kya hai?`
- Engine A finds product `Atta 10kg`, price PKR 1,200 in the tenant's DB → confidence 0.90
- Reply: `Atta 10kg ki price PKR 1,200 hai. Available hai.`

### Example 2 — Timings (FAQ, Urdu)
- Customer: `آپ کی دکان کب کھلتی ہے؟`
- Engine A reads `tenants.opening_hours_json` → confidence 0.90
- Reply (Urdu): `Test Grocery ke timings: Mon: 09:00 – 21:00` (actual hours from that tenant's profile)

### Example 3 — General question (Gemini, English)
- Customer: `Do you have anything good for a birthday gift?`
- No FAQ match, not sensitive → Engine B. Prompt contains only this tenant's products/FAQs, plus: *"answer only from the business data given; if unknown, say so."*
- Reply (English): a short suggestion from the listed products, or *"I don't have that information — let me connect you to a human."*

### Example 4 — Sensitive (human handover, Roman Urdu)
- Customer: `mera order cancel karo, mera number 03001234567 hai`
- Privacy guard flags phone + transactional intent → Gemini is **not** called. No FAQ match → human handover.
- Reply: `Is ka jawab mere paas abhi nahi hai, main aap ko human agent se connect kar deta hun. Thora wait karen, shukriya.`

### Example 5 — Quota exhausted (fallback, English)
- Customer: `What else do you sell?` — no FAQ match, Gemini returns HTTP 429.
- Router records `quota_exhausted_count +1`, falls back to human handover.
- Reply: `I don't have the answer to that yet — I'm connecting you to a human agent. Please wait a moment, thank you.`

### Example 6 — Human takeover (no reply at all)
- Owner clicks Pause AI on a conversation → `ai_paused = 1`.
- Any new customer message in that conversation: engine = `human`, reply = `''`. The worker sends nothing.

## 7. Environment variables (placeholders only — no real values)

```bash
GEMINI_API_KEY=            # set in Hostinger env vars, never in code
GEMINI_MODEL=gemini-2.5-flash-lite   # override if the free-tier model changes
GEMINI_PER_TENANT_RPM=10
GEMINI_GLOBAL_RPM=60
```

## 8. Tests

`code/backend/src/ai/__tests__/ai.test.ts` — 17 tests, all passing (2026-12-06, Node 24, strict `tsc` clean). Mocked DB + mocked Gemini fetch; no external service called. Covers: language detection (3 languages), privacy (phone/CNIC flagged, general questions not), FAQ price from DB, **no invented price**, hours, not-found, Gemini `no_api_key`, Gemini 429 → `quota_exhausted`, router FAQ-before-Gemini, sensitive → human, takeover stops AI, expired subscription pauses AI, Roman Urdu fallback on missing key.

Run: compile with `tsc` (strict, `module: nodenext`, `target: es2022`) then `node --test <out>/__tests__/ai.test.js`.

## 9. Blocked / not yet verified

- **Gemini API key exists** in Google AI Studio under the `erpsuite` project (Project ID `gen-lang-client-0891011822`, Free tier, Enabled, billing NOT enabled — created 2026-12-06). It is **NOT pasted anywhere in code or docs**; it must be set as the `GEMINI_API_KEY` environment variable in Hostinger at deploy time. Until then, Engine B returns `no_api_key` and the router falls back to FAQ → human.
- **Free-tier model / quotas** were read from the AI Studio rate-limit page on 2026-12-06; re-check at deploy time — model names and limits change.
- **Per-plan AI caps** are still NULL in the schema (to be decided by the user before launch); the router does not enforce a plan cap yet — the worker/subscription layer must check `subscriptions` + `ai_usage` before calling the router, or a cap check must be added here.
- **Live end-to-end test** (real WhatsApp message → FAQ/Gemini reply) is blocked on the Meta test number / WABA and Hostinger deployment (Phase 2/3). No live Gemini call has been made from this code yet.
- **Contact info:** the `tenants` table stores no phone number, so Engine A cannot invent one — contact questions fall through to FAQs or human handover until a contact field is added to onboarding.
