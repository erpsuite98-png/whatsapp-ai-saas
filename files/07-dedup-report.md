# De-duplication & Bug-Fix Report — WhatsApp AI SaaS Backend

**Date:** 2026-12-06
**Scope:** `workspace/goals/whatsapp-ai-saas/code/backend/` (Node.js / Express / MySQL, CommonJS)
**Trigger:** User instruction — "Duplicate jo b howa hn osko set krlo mujy koi b bug nhi chahye" (fix all duplicates, no bugs).
**Rule applied:** ONE canonical implementation per concern. The JavaScript CommonJS backend skeleton (`src/app.js`, `src/server.js`, Express, no build step) is canonical because it runs as-is on Hostinger Node. Where a TypeScript module had logic the JS one lacked, that logic was **ported into JS** — never kept side by side.

**Superseded files were moved, not deleted**, to:
`code/backend/_archived-duplicates/` (see §2). Nothing in `src/` requires an archived module — enforced by a test (`tests/whatsapp.test.js`, "webhook route is the ONLY webhook route").

---

## 1. Duplicates found and resolved

| # | Concern | Duplicate A (kept / ported) | Duplicate B (archived) | Decision & why |
|---|---------|------------------------------|------------------------|----------------|
| 1 | Auth / JWT / tenant context | `src/middleware/auth.js` (JS, canonical) | `src/security/auth.ts` | JS kept. Ported from TS: **refresh tokens are rejected as access tokens** (TS security bug-fix), access token lifetime tightened 60m → **15m** (TS value). |
| 2 | Token encryption | `src/utils/crypto.js` (JS, canonical) | `src/security/crypto.ts` + `src/whatsapp/tokenCrypto.js` | JS kept. Format kept: `base64(iv):base64(tag):base64(ciphertext)`. TS format `ENC:v1:<base64>` is **incompatible** — dropped. No tokens exist yet (no Meta test number), so no migration was needed. Ported: `rotateToken`, `isEncrypted`, **hex-key acceptance** (old TS tokens were hex). |
| 3 | Rate limiting | `src/middleware/rateLimit.js` (new JS file) | `src/security/rateLimit.ts` | JS port of TS values. Auth limiter tightened 30 → **10/15 min** (TS value). Global API kept at **600/15 min** (not TS 300) because the frontend polls every 8–10 s. AI 60/min per tenant, webhook 600/min. |
| 4 | Audit logging / secret scrubbing | `src/middleware/errorHandler.js` (JS) | `src/security/audit.ts` | JS kept. Ported: `scrubAuditDetails` (strips password/token/secret/key/otp/card fields from audit details). |
| 5 | WhatsApp webhook route | `src/routes/whatsapp.js` (JS, canonical — the only mounted route) | `src/whatsapp/webhook.js` | JS kept. Ported from TS/JS module: **200-first then async processing** (old route did DB inserts before answering 200 → Meta timeouts + duplicate deliveries), signature **fail-closed** (missing secret = 403), canonical parser, tenant-scoped monotonic status updates. |
| 6 | WhatsApp parser | `src/utils/whatsappParser.js` (new JS file) | `src/whatsapp/parser.js` | JS port. Handles text/image/video/audio/document/sticker/location/contacts/reaction/button/interactive; unknown types preserved as `other`. |
| 7 | WhatsApp client (send) | `src/services/whatsappClient.js` (JS, rewritten) | `src/whatsapp/client.js` | JS kept. Ported: `MetaApiError` (retryable = 429/5xx only), `sendText`/`sendTemplate`/`sendWithRetry`, backoff 1/5/15/60/240 min. |
| 8 | WhatsApp queue | `src/services/queueWorker.js` (JS, canonical) | `src/whatsapp/queue.js` | JS kept. Ported: atomic claim `FOR UPDATE SKIP LOCKED`, backoff, max 5 attempts then `dead`. Fixed: old worker hard-coded language `'roman_ur'` for every customer (now detected per message by the router) and trusted the job payload's `conversationId` without a tenant check (now tenant-checked). |
| 9 | Status tracking | `src/services/statusTracker.js` (new JS file) | `src/whatsapp/statusTracker.js` | JS port. Status updates are **tenant-scoped** (old route updated by `wa_message_id` alone — cross-tenant leak). Monotonic: sent → delivered → read → failed. |
| 10 | Token expiry monitor | `src/services/tokenMonitor.js` (new JS file) | `src/whatsapp/tokenMonitor.js` | JS port. Warnings at 30/7/1 days; expired → `token_expired` + audit log, never retries with an expired token. |
| 11 | Embedded Signup | `src/services/embeddedSignup.js` (stub, `implemented: false`) | `src/whatsapp/embeddedSignup.js` | JS stub ported. Still **not implemented** — no App ID invented, no token invented. Blocked on Meta App Review / Advanced Access. |
| 12 | Billing / subscriptions | `src/services/billing.js` (new canonical JS service) | `src/billing/*.ts` + `src/services/subscriptionService.js` | JS port of TS logic (10/10 TS tests ported, plus new security tests). Single automation gate `isAutomationAllowed()`. Single trial-eligibility check. **Payment amount bug fixed** — see §3. TS quirk fixed: `expireSubscriptions` logged a scheduled downgrade as "downgraded" while still expiring the subscription; canonical records `downgrade_scheduled` only and does **not** apply a free period — owner must pay for the lower plan first. |
| 13 | AI language detection | `src/services/ai/language.js` (new JS file) + `src/utils/helpers.js` | `src/ai/language.ts` | JS port. Fixed: old JS regex flagged **any single marker word** as Roman Urdu; canonical uses a marker-count threshold. |
| 14 | AI privacy guard | `src/services/ai/privacy.js` (new JS file) | `src/ai/privacy.ts` | JS port. Flags phone, CNIC, card, IBAN, email, order/payment/address keywords and transactional intent; `redactSensitive()` before any Gemini call. |
| 15 | AI FAQ engine (Engine A) | `src/services/ai/faq.js` (new JS file) | `src/ai/faqEngine.ts` + `src/services/faqEngine.js` | JS port of TS. Fixed: old JS scored on **every word including stopwords** — "Do you sell bicycles?" falsely matched "Do you deliver?" at 0.57. Canonical scores content words only; confidence < 0.45 = not found; prices only from the `products` table, never invented. |
| 16 | AI Gemini client (Engine B) | `src/services/ai/gemini.js` (new JS file) | `src/ai/geminiClient.ts` + `src/services/geminiEngine.js` | JS port of TS. Fixed: old JS put the API key in a `?key=` **URL query string** — canonical uses the `x-goog-api-key` header. Old JS refused with no model configured — canonical defaults to `gemini-2.5-flash-lite` (verify at deploy time). Key only from `GEMINI_API_KEY` env; model only from `GEMINI_MODEL` env. 429/quota-403/503 → structured `quota_exhausted`/`api_error`, no tight-loop retries. |
| 17 | AI router | `src/services/ai/router.js` (new JS file) | `src/ai/router.ts` | JS port. **Single entry point** `routeMessage()`. Locked order: human takeover → expired subscription → sensitive/transactional FAQ-only → Engine A ≥ 0.45 → Engine B → fallback + human handover (Urdu / Roman Urdu / English). |
| 18 | DB transaction helper | `src/db/transaction.js` (new JS file) | `src/db/db.ts` | JS port. `withTransaction` + billingDb adapter. |
| 19 | Frontend ↔ backend contract | `code/frontend/src/api/client.ts` (adapted) + new backend routes | — | Frontend called routes that did not exist: `GET /api/dashboard` (flat), `GET /api/inbox/conversations`, `POST /api/onboarding`, `GET /api/billing/plans`. Backend added `/api/dashboard`, `/api/onboarding` (14 steps; steps 12–14 not stored there), `/api/inbox/conversations` alias. Frontend auth expected `{ token }`; backend returns `{ accessToken, refreshToken, user }` — fixed in the frontend client. |

## 2. Archived duplicates

Moved to `code/backend/_archived-duplicates/` (kept for reference, never required by `src/`):

| Archived path | Was |
|---|---|
| `ai-typescript/` | `src/ai/*.ts` (language, privacy, faqEngine, geminiClient, router, index, usage + `__tests__/ai.test.ts`, 17/17) |
| `billing-typescript/` | `src/billing/*.ts` (plans, trial, subscription lifecycle, payments + `__tests__/billing.test.ts`, 10/10) |
| `security-typescript/` | `src/security/*.ts` (auth, crypto, rateLimit, audit) |
| `whatsapp-module/` | `src/whatsapp/*.js` (webhook, parser, client, queue, statusTracker, tokenCrypto, tokenMonitor, embeddedSignup + 8/8 tests) |
| `services-js/` | `src/services/faqEngine.js`, `geminiEngine.js`, `subscriptionService.js` |
| `db.ts` | `src/db/db.ts` |

A note file in `_archived-duplicates/` records why each was archived. Grep-verified: no file under `src/` requires any archived path (test-enforced).

## 3. Security bug fixed — client-supplied payment amount (the flagged bug)

**Bug:** `POST /api/subscriptions/payments` (old JS route + `subscriptionService.js`) trusted a client-supplied `amountPkr` and stored it. A customer could submit a payment proof for **PKR 1** for the Business plan (PKR 3,999) and an admin approving it would activate the plan at the wrong amount.

**Fix (canonical `src/services/billing.js` `submitManualPayment` + `src/routes/subscriptions.js`):**
- The amount is **always computed server-side** from the DB plan row and billing period via `calculatePeriodAmount()` (Starter 999 / Growth 1,999 / Business 3,999 monthly; quarterly 3×, half-yearly 6×, annual 12×; discounts 0 — none approved).
- Any client-sent amount field (`amountPkr`, `amount_pkr`, `amount`) is **rejected with 400 `CLIENT_AMOUNT_REJECTED`** — even if it equals the real price. Nothing is stored.
- Any card field (`card_number`, `cardNumber`, `cvv`, `expiry`, etc.) is **rejected with 400 `CARD_DETAILS_REJECTED`** — nothing is stored.
- The route maps both errors to HTTP 400; the payment is stored as `pending` with the server-computed amount only, and only an admin approval activates the subscription.

**Tests (new, `tests/billing.test.js`):**
- client `amountPkr: 999` (the correct price) → rejected, 0 payments stored.
- client `amountPkr: 1` → rejected, 0 payments stored.
- card fields → rejected, 0 payments stored.
- clean payment → stored with server-computed amount (Starter monthly = 999, Starter quarterly = 2,997), status `pending`.

## 4. Other bugs fixed while reconciling

1. **Webhook double-processing / Meta timeouts:** old route did all DB inserts before answering 200. Canonical route verifies the signature, answers **200 immediately**, then processes asynchronously; dedup via `UNIQUE (tenant_id, wa_message_id)`; idempotency key `in-{tenant}-{waMessageId}`.
2. **Tenant isolation:** cross-tenant IDs now return **404, not 403** (no existence leak). Status updates are tenant-scoped. Queue worker verifies the job's conversation belongs to the tenant.
3. **Token encryption — single path:** one format only (`base64(iv):base64(tag):base64(ciphertext)`), one module (`src/utils/crypto.js`). Plain-text tokens are rejected by `decryptToken`. Hex-key acceptance added for old TS-format keys.
4. **AI router — single path:** one `routeMessage()`; one FAQ engine; one Gemini client. Gemini key moved from URL query to `x-goog-api-key` header.
5. **Subscription automation gate — single path:** one `isAutomationAllowed()` used by the queue worker and the router; trial-once enforced by tenant flag + owner-email check; same phone/business name elsewhere flags admin review only.
6. **JWT:** refresh tokens rejected as access tokens; access lifetime 15 min (was 60m in JS skeleton); refresh 7 days.
7. **Language detection:** single-marker regex → marker-count threshold (a long English sentence containing one Roman Urdu word is English).
8. **FAQ scoring:** stopwords excluded; "Do you sell bicycles?" no longer matches "Do you deliver?".
9. **Schema comment:** per-plan caps NULL now say "NOT YET CONFIGURED (do NOT present as unlimited)" instead of "NULL = unlimited".
10. **Gemini key/model read at call time** (not module-load time) in `src/services/ai/gemini.js`, so key rotation and tests work without a restart.
11. **`package.json` test script fixed:** `node --test tests/` fails on this Node version (treats the directory as a module); now `node --test tests/*.test.js`, so `npm test` works.

## 5. Verification (run 2026-12-06, this workspace)

| Check | Result |
|---|---|
| `node --check` on every JS file under `src/` and `tests/` | **Pass, 0 failures** |
| `npm test` (ported JS suite) | **45/45 pass, 0 fail** — billing 13 (10 ported + 3 new security), AI 18 (17 ported + 1 added language case), WhatsApp 8 (7 ported + 1 dedup guard), security 6 (new) |
| Frontend `npm run build` (tsc + Vite) | **Pass** — 55 modules, `dist/assets/index-CcbUhD9m.js` 190.63 kB (gzip 61.25 kB) |
| Boot test (no MySQL, port 3101) | `GET /health` → `{"status":"ok","db":"down"}` (expected); webhook verify with wrong token → **403**; `/api/tenants/me`, `/api/subscriptions/payments`, `/api/dashboard` without auth → **401** |
| Grep for hard-coded secrets/tokens/keys in `src/` + `tests/` | **None found.** All secrets are env-only (`GEMINI_API_KEY`, `TOKEN_ENCRYPTION_KEY`, `JWT_SECRET`, `WHATSAPP_*`/`META_*`). Test files use only dummy values (`DUMMY_KEY_FOR_TEST_ONLY`, random test keys generated at runtime). |
| Grep for requires of archived modules in `src/` | **None** (test-enforced) |

`node_modules` was removed from `code/backend/` after verification (as before); run `npm install` to restore. No deployment was done.

## 6. What is still blocked / not verified

- **Hostinger access not yet received** — Node.js version, MySQL version, Cron minimum interval, SSL, env-var method, file permissions, resource limits all UNVERIFIED. No deployment, no Cron, no live DB test. (User will provide access; use only the user's mobile browser, only the `aiagent.erpsuite.store` subdomain.)
- **Meta test WABA / test phone number not yet created** — blocked by Meta's 1-hour new-account rule; retry about **04:45 PKT on 2026-12-06**. No live WhatsApp end-to-end test has run. Graph API v21.0 and the Meta free-allowance figure must be re-checked at deploy time.
- **Gemini key** exists in AI Studio (project "erpsuite") but is **not in code** — it must be set as `GEMINI_API_KEY` in Hostinger env vars at deploy time. No live Gemini call from the code has run.
- **User decisions needed before launch:** exact per-plan AI/conversation caps (NULL in the seed — must not be rendered as "unlimited"), manual-payment receiving details (JazzCash/EasyPaisa/bank account numbers and account-holder name — **not invented**), duplicate-trial matching rules, period discounts (currently 0), SaaS display brand name.
- **Open items:** `refresh_tokens` table migration, per-account failed-login lockout, audit-archive Cron, least-privilege DB user, real `ENCRYPTION_KEY` generation at deployment, contact phone field on `tenants` (AI contact answers fall through to FAQs/human until added).
- **QA plan's 91 tests are still NOT RUN** (launch gate) — they need the live Hostinger + Meta environment.
- Nothing was invented: no Meta App ID, token, Hostinger version, or payment account number was added. `erpsuite.store` was not touched; work was only on `aiagent.erpsuite.store` code in this workspace.
