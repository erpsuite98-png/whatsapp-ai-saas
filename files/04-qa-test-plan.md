# 04 — QA Test Plan
## WhatsApp AI Assistant — aiagent.erpsuite.store

**Date:** 2026-12-06
**Status: EVERY TEST BELOW IS MARKED NOT RUN.**
No test has been executed. No integration is claimed to work.
Do NOT mark a test PASSED until it has been run against the deployed app
on aiagent.erpsuite.store (or the agreed test environment) with the evidence
named in its row, and the tester has signed it.

**How to use this file:** copy a row into the test report when it is run,
fill in Actual, Evidence, and Result (PASS / FAIL / BLOCKED), and keep this
plan as the master list. A FAIL blocks the phase it belongs to.
Test data must be synthetic — no real customer phone numbers, no real
payment proofs, no real tokens in test evidence.

**Test accounts (to be created at test time, never in advance):**
- Tenant A (owner A, business A), Tenant B (owner B, business B) — separate
  businesses, separate WhatsApp test numbers.
- Super-admin account (tenant_id NULL).
- A Meta test WABA + test phone number — **NOT CREATED YET (blocked)**.

**Environments:** DEV (local) → STAGING (aiagent.erpsuite.store, test data)
→ PROD (same subdomain, real data only after all BLOCKER tests pass).
Mobile responsiveness is tested on a real phone (Android) as well as a
desktop viewport — see MOB-*.

---

## 1. Registration & login

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| REG-01 | Register a new owner account | Register with a new email + password (≥8 chars) | Account created, tenant created, trial subscription created (7 days), welcome/onboarding starts | NOT RUN |
| REG-02 | Duplicate email rejected | Register twice with the same email | Second attempt rejected, no second tenant created | NOT RUN |
| REG-03 | Weak password rejected | Register with a 5-char password | Rejected with a clear message; nothing stored | NOT RUN |
| REG-04 | Password is hashed | Register, then read `users.password_hash` in the DB | Value is a bcrypt hash (`$2b$12$…`), never plaintext | NOT RUN |
| LOG-01 | Login with correct credentials | Login as owner A | 200, access token (15-min) + refresh token issued, `last_login_at` set, audit log `login` written | NOT RUN |
| LOG-02 | Login with wrong password | Login with a wrong password | 401, generic message, no token, audit log `login` (failure) written | NOT RUN |
| LOG-03 | Brute-force limit | 11 failed logins in 15 min from one IP | 11th+ request gets 429 (authLimiter) | NOT RUN |
| LOG-04 | Expired access token | Use an access token older than 15 min | 401; refresh flow issues a new access token | NOT RUN |
| LOG-05 | Refresh token used as access token | Present a refresh token as a Bearer access token | 401 (auth.ts rejects `kind: refresh`) | NOT RUN |
| LOG-06 | Logout revokes refresh token | Login, logout, then reuse the refresh token | Refresh rejected; access token expires within 15 min | NOT RUN |
| LOG-07 | Unauthenticated API call | Call `/api/conversations` with no token | 401 | NOT RUN |

## 2. Trial & subscription

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| SUB-01 | Trial starts once | New tenant registers | Trial (7 days, status `trial`, `trial_used=1`) created exactly once | NOT RUN |
| SUB-02 | Duplicate trial blocked | Same owner email / phone / business tries a second trial | No second trial; upgrade prompt shown | NOT RUN |
| SUB-03 | Trial expiry pauses AI | Set a trial's `ends_at` in the past (test DB), send an incoming WhatsApp message | No AI reply; owner sees "Trial expired — upgrade to continue"; history preserved | NOT RUN |
| SUB-04 | Trial expiry preserves history | After SUB-03, open the inbox as owner | All past conversations/messages still visible | NOT RUN |
| SUB-05 | Manual payment submission | Owner selects Growth / monthly, submits JazzCash/EasyPaisa/bank proof (test data) | Payment row created, status `pending`, amount PKR 1,999 | NOT RUN |
| SUB-06 | Admin approves payment | Super-admin approves the pending payment | Subscription becomes `active`, `starts_at`/`ends_at` set, owner can use AI again | NOT RUN |
| SUB-07 | Admin rejects payment | Super-admin rejects a pending payment with a reason | Payment `rejected`, subscription unchanged, owner sees the reason | NOT RUN |
| SUB-08 | Expired paid subscription | Set an active subscription's `ends_at` in the past, send a message | Automated replies stop; history preserved | NOT RUN |
| SUB-09 | Upgrade plan | Owner upgrades Starter → Growth (approved payment) | New plan active, old subscription event logged, price PKR 1,999/mo shown | NOT RUN |
| SUB-10 | No card details stored | Submit a payment proof containing a card number in a note field | No card number is stored in `payments` or logs (audit scrub check) | NOT RUN |
| SUB-11 | Plan prices configurable | Admin changes Starter price in Admin Panel | New price is used for the next payment (old subscriptions unchanged) | NOT RUN |

## 3. Tenant isolation — BLOCKER: must all pass before launch

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| SEC-TENANT-01 | Cross-tenant conversation read | Owner A requests conversation id belonging to Tenant B (guessed id) | **404** (not 403), no data returned, audit log written | NOT RUN |
| SEC-TENANT-02 | Cross-tenant conversation list | Owner A lists conversations | Only Tenant A's conversations appear; zero rows from Tenant B | NOT RUN |
| SEC-TENANT-03 | Cross-tenant customer read | Owner A requests a customer of Tenant B | 404, no data | NOT RUN |
| SEC-TENANT-04 | Cross-tenant product/FAQ edit | Owner A tries to edit/delete a product/FAQ of Tenant B | 404, Tenant B's row unchanged in the DB | NOT RUN |
| SEC-TENANT-05 | Cross-tenant WhatsApp send | Owner A tries to send a message as Tenant B's WhatsApp account | Rejected; no message sent via Meta; no row created for Tenant B | NOT RUN |
| SEC-TENANT-06 | Client-supplied tenant_id ignored | Owner A sends `tenant_id=<B>` in a request body | Server uses the JWT tenant (A); B's data is not touched | NOT RUN |
| SEC-TENANT-07 | Webhook routing isolation | Incoming message for Tenant B's phone_number_id | Routed to Tenant B only; Tenant A's AI/FAQ data is never used in the reply | NOT RUN |
| SEC-TENANT-08 | Super-admin aggregate only | Super-admin opens the admin dashboard | Aggregate counts only; no customer messages shown without an explicit, audited support action (`admin_view_tenant`) | NOT RUN |
| SEC-TENANT-09 | Super-admin view without reason | Super-admin tries to view Tenant A's messages with no reason | Refused; no data returned | NOT RUN |

## 4. WhatsApp webhook & messaging

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| WEB-01 | Webhook GET verification (good token) | `GET /api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=<correct>&hub.challenge=123` | 200, body is exactly `123` | NOT RUN |
| WEB-02 | Webhook GET verification (bad token) | Same GET with a wrong verify token | 403, no challenge returned | NOT RUN |
| WEB-03 | Webhook signature (valid) | POST a signed payload with a correct `X-Hub-Signature-256` | 200, message queued in `jobs`, no AI work inline | NOT RUN |
| WEB-04 | Webhook signature (invalid) | POST the same payload with a wrong signature | 401, payload dropped, `failed_webhooks` row (`signature_mismatch`) | NOT RUN |
| WEB-05 | Webhook signature (missing) | POST with no signature header | 401, payload dropped | NOT RUN |
| WEB-06 | Unknown phone_number_id | POST a payload for an unregistered phone number | Logged + dropped; never processed as another tenant's | NOT RUN |
| WEB-07 | Incoming message stored | Send a text message from the Meta test number | Message row created (inbound, tenant-scoped), conversation created/updated, unread +1 | NOT RUN |
| WEB-08 | Deduplication | Deliver the same `wa_message_id` twice | Second delivery is acknowledged and skipped; only one message row, one AI reply | NOT RUN |
| WEB-09 | Outgoing reply sent | Incoming message with an FAQ match, via the queue worker | Outbound message sent via Meta, `messages` row (outbound, status `sent`), `wa_message_id` recorded | NOT RUN |
| WEB-10 | Status callbacks | Meta reports delivered/read for the sent message | Matching message row updates to `delivered` / `read` | NOT RUN |
| WEB-11 | 24-hour window rule | Send a free-form reply >24h after the customer's last message | No free-form send; template path or human-handover message only | NOT RUN |
| WEB-12 | Webhook returns 200 fast | Time the POST response while AI work is queued | 200 within Meta's timeout (AI work happens in the worker, not inline) | NOT RUN |

## 5. AI engine — languages, FAQ, Gemini, fallback

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| AI-01 | FAQ exact match (English) | Customer asks a question matching a tenant FAQ | Answer comes from the tenant's own FAQ text, no Gemini call (`engine_used=faq`) | NOT RUN |
| AI-02 | Price from DB, never invented | Customer asks a product price | Price is the `products.price_pkr` value; if the product has no price, the AI says it does not know and offers human help | NOT RUN |
| AI-03 | Urdu reply | Customer writes in Urdu script (e.g. "دکان کب کھلتی ہے؟") | Reply in Urdu; `detected_language=ur` | NOT RUN |
| AI-04 | Roman Urdu reply | Customer writes in Roman Urdu (e.g. "dukan kab khulti hai?") | Reply in Roman Urdu; `detected_language=roman_ur` | NOT RUN |
| AI-05 | English reply | Customer writes in English | Reply in English; `detected_language=en` | NOT RUN |
| AI-06 | Language follows the customer | Owner default is Roman Urdu; customer writes in Urdu | Reply in Urdu, not the owner's default | NOT RUN |
| AI-07 | Gemini fallback (no FAQ match) | Ask a general, non-sensitive question with no FAQ match | Gemini answers from the tenant's business profile only; never invents a price/policy | NOT RUN |
| AI-08 | Sensitive data not sent to Gemini | Ask about an order/payment with personal data | FAQ Engine or human handover only; no Gemini call with that text | NOT RUN |
| AI-09 | Quota exhaustion → FAQ fallback | Force Gemini 429 / quota exhausted (test stub or limit) | Falls back to Engine A, then to the human-handover message; no tight retry loop; `quota_exhausted_count` increments in `ai_usage` | NOT RUN |
| AI-10 | Gemini 5xx → fallback | Force a Gemini 500 error | Same fallback as AI-09; job does not go `dead` on a transient error | NOT RUN |
| AI-11 | No answer / low confidence | Ask something the business cannot answer | Polite fallback in the customer's language + message marked unanswered for the owner | NOT RUN |
| AI-12 | AI usage tracked | Send 3 FAQ + 2 Gemini messages as one tenant | `ai_usage` rows show the right counts/tokens per engine for that tenant only | NOT RUN |

## 6. Inbox & human handover

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| INB-01 | Conversation list | Owner opens the inbox | Conversations listed with customer, last message, unread badge, AI/human badge | NOT RUN |
| INB-02 | Manual reply | Owner types a reply and sends it | Message sent via Meta, recorded as `sender_type=human`, customer receives it | NOT RUN |
| INB-03 | Pause AI | Owner clicks Pause AI on a conversation, then the customer sends a message | No AI reply; message marked for human | NOT RUN |
| INB-04 | Resume AI | Owner clicks Resume AI, customer sends a message | AI replies again; `ai_paused=0` | NOT RUN |
| INB-05 | Human takeover stops AI | Staff member takes over mid-conversation | `ai_paused=1`, `handled_by=human`; the queue worker sends no AI reply afterwards | NOT RUN |
| INB-06 | Internal notes never sent | Owner adds an internal note | Note saved in `internal_notes`; customer never receives it | NOT RUN |
| INB-07 | Search / filter | Filter by unread, AI-handled, human-handled, unanswered | Only matching conversations shown | NOT RUN |
| INB-08 | Unread counts | Customer sends 2 messages while the inbox is closed | Unread badge shows 2; opening the conversation clears it | NOT RUN |
| INB-09 | Polling refresh | Leave the inbox open, customer sends a message | New message appears within ~10 s without a page reload | NOT RUN |

## 7. Token expiry & failed APIs

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| TOK-01 | Token expiry warning | Set a WhatsApp token to expire in 6 days (test data) | Dashboard shows a warning (7-day band); daily Cron logs it | NOT RUN |
| TOK-02 | Expired token pauses AI | Set the token to expired, send an incoming message | No AI reply, no retry loop with the expired token; owner is told to reconnect | NOT RUN |
| TOK-03 | Reconnect via Embedded Signup | Owner reconnects (test WABA) | New encrypted token stored, expiry updated, AI resumes | NOT RUN |
| API-01 | Meta API failure | Force Meta send to return 5xx (test stub) | Job retries with backoff (1, 5, 15, 60, 240 min), max 5 attempts, then `dead` + admin alert | NOT RUN |
| API-02 | Meta API failure — no double send | Same as API-01, with the send succeeding on retry | Customer receives exactly one message (idempotency key reused) | NOT RUN |
| API-03 | Gemini failure — job survives | Force Gemini 500 during a queued job | Job is retried / falls back; the incoming message is not lost | NOT RUN |

## 8. Billing limits & transparency

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| BIL-01 | Per-number usage tracked | Send service/marketing/utility/auth messages on one number | `whatsapp_usage` counts are correct for that number and date | NOT RUN |
| BIL-02 | Billing transparency screen | Owner opens Billing | Own usage, free allowance remaining, and template history are shown; no other tenant's data | NOT RUN |
| BIL-03 | Paid template needs authorisation | Try to send a marketing template without owner authorisation in the UI | Blocked; no template sent; no Meta charge incurred | NOT RUN |
| BIL-04 | Plan limit enforced | Tenant exceeds its plan's AI/conversation cap (once caps are set) | AI replies stop with an upgrade prompt; history preserved | NOT RUN |

## 9. Mobile responsiveness

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| MOB-01 | Dashboard on a phone | Open the owner dashboard on Android (real device) | All widgets readable, no horizontal scroll, charts usable | NOT RUN |
| MOB-02 | Inbox on a phone | Open the inbox on Android, send a manual reply | Chat list + reply box usable one-handed; no layout breakage | NOT RUN |
| MOB-03 | Onboarding on a phone | Complete the 14-step wizard on Android | All 14 steps completable, inputs large enough, no step is skipped by layout | NOT RUN |
| MOB-04 | Admin on a phone | Open the Super Admin dashboard on Android | Tables/cards readable; approvals can be done from the phone | NOT RUN |

## 10. Security

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| SEC-01 | SQL injection — login | Login with `email = "' OR '1'='1"` | Rejected; no login; no error leaking SQL | NOT RUN |
| SEC-02 | SQL injection — search | Search conversations with `%' OR 1=1 --` | Treated as a literal term; returns only the tenant's matching rows | NOT RUN |
| SEC-03 | XSS — stored | Save a business name / FAQ containing `<script>alert(1)</script>` | Rendered as text, never executed; CSP headers present | NOT RUN |
| SEC-04 | XSS — message body | Customer sends a message containing HTML/script | Stored as text; inbox renders it as text, never as HTML | NOT RUN |
| SEC-05 | CSRF — cookie auth (only if adopted) | If HttpOnly-cookie auth is ever adopted, POST without a CSRF token | 403 (see `csrf.ts` — currently NOT ACTIVE because Bearer auth is used) | NOT RUN |
| SEC-06 | Security headers | `curl -I https://aiagent.erpsuite.store/` | CSP, HSTS, X-Content-Type-Options, Referrer-Policy present; no `x-powered-by` | NOT RUN |
| SEC-07 | Secrets not in the repo | Search the repo for `GEMINI_API_KEY`, tokens, DB passwords | Only placeholders in `.env.example`; no real values | NOT RUN |
| SEC-08 | Encrypted token at rest | Read `whatsapp_accounts.access_token_enc` in the DB | Value is `iv:tag:ciphertext` (AES-256-GCM), never a plaintext token | NOT RUN |
| SEC-09 | Audit log scrubbing | Perform a login + a payment approval, then read `audit_logs` | No password, token, secret, API key, OTP or card value appears in any row | NOT RUN |
| SEC-BKP-01 | Backup & restore | Take the daily backup, restore it to a TEST database | Restore succeeds; data matches; production DB untouched | NOT RUN |

## 11. Onboarding wizard (14 steps)

| ID | Test | Steps | Expected | Status |
|---|---|---|---|---|
| ONB-01 | All 14 steps complete | New owner completes steps 1–14 with test data | Business profile, products, prices, FAQs, policies, AI instructions saved; WhatsApp connected (test WABA); test AI reply received; agent activated | NOT RUN |
| ONB-02 | Step validation | Skip a required field (e.g. business name) | Clear error, step does not advance, data is not lost | NOT RUN |
| ONB-03 | Test AI before activation | Step 13: send a test question | Reply comes from the tenant's own FAQ data, in the test language | NOT RUN |

---

## Sign-off

| Role | Name | Date | Result |
|---|---|---|---|
| QA Lead | _to be filled at test time_ | | NOT RUN |
| Security Lead | _to be filled at test time_ | | NOT RUN |
| Product owner (user) | | | NOT RUN |

**Launch gate:** SEC-TENANT-01…09, WEB-01…05, SUB-03, SUB-06, AI-02, AI-08,
INB-03, INB-05, TOK-02, SEC-01…04, SEC-06…09 must all be PASS before any
real business is onboarded. A single FAIL in that set blocks launch.
