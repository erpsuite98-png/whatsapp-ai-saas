# 01 — Architecture & Phase 0 Plan
## WhatsApp AI Assistant — Multi-Tenant SaaS
## aiagent.erpsuite.store

**Date:** 2026-12-06
**Status:** Phase 0 preparation ONLY. No live deployment. No credentials received.
**Every unverified fact in this document is marked UNVERIFIED / TO CHECK.**
No Meta approval, Hostinger Node.js version, or credential is invented here.

---

## 1. Final decisions (locked)

| Decision | Value |
|---|---|
| Product | WhatsApp AI Assistant, multi-tenant SaaS, Pakistan |
| Live URL | https://aiagent.erpsuite.store — DO NOT touch erpsuite.store main site |
| WhatsApp | Official Meta WhatsApp Cloud API ONLY. No unofficial automation, no Twilio |
| Hosting | Existing Hostinger Business hosting, zero extra infrastructure budget |
| Stack | React + TypeScript frontend, Node.js + Express backend, Hostinger MySQL |
| AI | Google Gemini Free Tier (where appropriate) + custom MySQL FAQ engine |
| Languages | Urdu, Roman Urdu, English |
| Trial | 7 days, 1 business, 1 WhatsApp connection, 1 AI agent, limited AI/conversations |
| Paid plans | Starter PKR 999/mo, Growth PKR 1,999/mo, Business PKR 3,999/mo — configurable in Admin Panel; monthly / 3-month / 6-month / annual |
| Payments | Manual payment verification first. Never store card details. No unapproved gateway |
| Onboarding | 14-step wizard for non-technical shop owners |

---

## 2. System diagram (text)

```
                    ┌─────────────────────────────────┐
                    │  Customer on WhatsApp            │
                    │  (Urdu / Roman Urdu / English)   │
                    └──────────────┬──────────────────┘
                                   │ Meta WhatsApp Cloud API
                                   ▼
┌──────────────┐   webhook    ┌──────────────────────────────────┐
│ Meta / WABA  │─────────────▶│ aiagent.erpsuite.store           │
│ (per tenant) │  HTTPS POST  │  Node.js + Express (stateless)   │
└──────────────┘              │  • GET  /api/whatsapp/webhook    │
                              │    (verification)                │
                              │  • POST /api/whatsapp/webhook    │
                              │    (incoming, signature check)   │
                              │  • DB-backed queue (jobs table)  │
                              │  • Cron worker (Hostinger Cron)  │
                              └──────┬───────────────┬───────────┘
                                     │               │
                    ┌────────────────▼───┐  ┌────────▼────────────┐
                    │ Hostinger MySQL    │  │ Gemini Free Tier    │
                    │ • tenants          │  │ (Engine B only,     │
                    │ • conversations    │  │  non-sensitive text)│
                    │ • messages / jobs  │  └─────────────────────┘
                    │ • FAQs / products  │
                    │ • subscriptions    │
                    └────────────────────┘
                                     ▲
                    ┌────────────────┴───────────────────┐
                    │ React + TypeScript SPA (same host) │
                    │ Owner Dashboard  │ Super Admin     │
                    │ Onboarding wizard│ Inbox / handover│
                    └────────────────────────────────────┘
```

**Design constraints (Hostinger Business):**
- Stateless HTTP only. No permanently running worker is assumed.
- No Docker, no Redis, no inbound WebSockets — **UNVERIFIED / TO CHECK** in hPanel.
- Live updates in the inbox use polling (e.g. every 5–10 s, only while the inbox is open),
  not WebSockets.
- All background work goes through a database-backed queue (`jobs` table) processed by
  Hostinger Cron Jobs (e.g. every 1–5 minutes, **TO CHECK** the minimum interval allowed).
- If the Hostinger Node.js version turns out to be too old or Node is unavailable,
  the fallback is a PHP-compatible thin webhook receiver writing to the same MySQL queue
  — that decision is **BLOCKED until the Hostinger check is done**. Do not choose it now.

---

## 3. Frontend / backend / DB layout

### 3.1 Repository layout (proposed)

```
/aiagent-erpsuite-store
  /frontend            React + TypeScript + Vite, SPA
    /src
      /pages           Login, Register, Onboarding, Dashboard, Inbox,
                       KnowledgeBase, Products, Settings, Billing, Admin
      /components      charts, tables, chat bubbles, wizard steps
      /api             fetch client, JWT handling, polling hooks
  /backend             Node.js + Express + TypeScript
    /src
      /routes          auth, tenants, onboarding, whatsapp, inbox,
                       ai, subscriptions, billing, admin
      /services        whatsappClient, faqEngine, geminiEngine,
                       subscriptionService, billingSafety, queueWorker
      /middleware      authJwt, requireTenant, rateLimit, csrf, auditLog
      /db              MySQL pool, migrations, tenant-scoped queries
  /docs                this file, schema, Meta guide, testing report
  .env.example         placeholders ONLY — no real secrets
```

### 3.2 Frontend

- React + TypeScript, responsive mobile-first layout.
- Pages: marketing/landing (aiagent.erpsuite.store), auth, 14-step onboarding,
  owner dashboard, inbox, knowledge base, products/prices, settings, billing,
  super-admin panel (separate route + role check).
- Polling for inbox / dashboard refresh; no WebSocket dependency.
- All API calls carry JWT; tenant is derived server-side from the JWT, never trusted
  from a client-supplied `tenant_id` parameter.

### 3.3 Backend

- Node.js + Express, stateless, JSON APIs under `/api/*`.
- Webhook endpoints under `/api/whatsapp/webhook` (GET verify, POST receive).
- Queue worker is a plain HTTP/CLI entry point (`/src/worker/processQueue.ts`)
  invoked by Hostinger Cron — it claims due jobs with `SELECT ... FOR UPDATE SKIP LOCKED`
  (or an atomic status claim if the MySQL version does not support it — **TO CHECK**),
  processes them, and marks them done/failed with retry counts.
- Secrets (Meta token, Gemini key, JWT secret, DB password) live in environment
  variables only — never in code, never in the repo. Token values are encrypted
  at rest in MySQL (AES-256-GCM, key from env) — see §9.

### 3.4 Database

- Hostinger MySQL. Full schema: `files/02-database-schema.sql`.
- Every tenant-owned table carries `tenant_id` (see §4). Global tables
  (`tenants`, `users`, `plans`, `audit_logs`) are the exception and are named in the schema.
- Migrations are numbered SQL files, applied in order, recorded in `migrations` table.
- Backups: Hostinger backup schedule **TO CHECK**; plus a daily `mysqldump` via Cron
  to a non-public directory, retention 7 days (confirm storage quota first).

---

## 4. Multi-tenant isolation rules (mandatory)

1. **One tenant = one business profile, one WhatsApp connection, one AI agent,
   one knowledge base, one set of conversations/customers/products/settings/
   subscription/analytics.** No exceptions.
2. **Every tenant-owned row has `tenant_id`.** Every query on a tenant table
   includes `WHERE tenant_id = ?` with the tenant id taken from the authenticated
   session — never from request body/query params.
3. **Middleware enforcement:** `requireTenant` resolves the tenant from the JWT
   and attaches it to the request. Routes that take an `:id` (conversation, customer,
   product, FAQ) must first verify that row's `tenant_id` matches the session tenant,
   otherwise return 404 (not 403, to avoid leaking existence).
4. **WhatsApp isolation:** each tenant's WABA id, phone number id and access token
   are stored per tenant, encrypted. A webhook event is routed to its tenant by
   `phone_number_id` → `whatsapp_accounts` lookup; an unknown phone number id is
   logged and dropped, never processed as another tenant's.
5. **AI isolation:** FAQ / product / policy lookups are always scoped to the tenant.
   Gemini prompts contain only that tenant's business profile + the current
   conversation — never another tenant's data.
6. **Admin isolation:** super-admin reads aggregate counts only by default.
   Viewing a tenant's customer messages requires an explicit support action,
   logged in `audit_logs` with reason. No bulk export of customer data.
7. **Tests:** cross-tenant access must be explicitly tested in QA — see §11.
   A tenant must never be able to read, write, or send as another tenant,
   even with a guessed id.

---

## 5. WhatsApp webhook flow (Meta Cloud API)

Base URL (once subdomain is live): `https://aiagent.erpsuite.store`

### 5.1 Verification (GET)

```
GET /api/whatsapp/webhook
  ?hub.mode=subscribe
  &hub.verify_token=<VERIFY_TOKEN from env>
  &hub.challenge=<challenge>
→ 200 with the challenge string, only if mode=subscribe AND token matches.
   Otherwise 403. No other response.
```

- `VERIFY_TOKEN` is a random string set in Meta App → Webhook settings and in env.
  **UNVERIFIED / TO CHECK** — no Meta App exists yet in this project.

### 5.2 Incoming messages (POST)

```
1. Verify signature: X-Hub-Signature-256 = HMAC-SHA256(app_secret, raw body).
   Mismatch → 401, log, drop. (App secret: UNVERIFIED / TO CHECK.)
2. Return 200 immediately (within Meta's timeout). Do NOT do AI work inline.
3. For each entry/change/message in the payload:
   a. Extract waba_id, phone_number_id, from (customer wa_id), message id,
      type (text/image/audio/document/location/etc.), timestamp, body/caption.
   b. Route tenant by phone_number_id. Unknown → log + drop.
   c. Deduplication: INSERT into messages with UNIQUE (tenant_id, wa_message_id).
      Duplicate (already seen) → acknowledge, skip processing.
   d. Insert a job row (type=process_incoming, payload=json) in `jobs` table.
      Status=pending, available_at=NOW(), max_attempts=5.
   e. Upsert customer (by tenant_id + wa_id), update conversation
      (last_message_at, unread_count+1 if AI-handled).
4. Cron worker picks up pending jobs (see §5.4), runs the AI engine, sends the reply.
```

### 5.3 Outgoing messages (sending)

- Send via `POST https://graph.facebook.com/v27.0/{phone_number_id}/messages`
  (Graph API v27.0 — latest in Meta's changelog, released 4 Nov 2026, checked
  2026-12-06; v21.0 is removed 21 Jan 2027. Re-confirm at deploy time.)
- Headers: `Authorization: Bearer <decrypted tenant token>`.
- Body: messaging_product=whatsapp, to, type=text/template as appropriate.
- Only send inside the 24-hour customer-service window for free-form text, unless a
  template is explicitly authorised (see §8 billing safety).
- Record every send attempt in `messages` (direction=outbound, status=queued/sent/
  delivered/read/failed, wa_message_id from Meta response, error code/message).
- Status callbacks (sent/delivered/read/failed) arrive on the same webhook as
  `statuses[]` — update the matching message row by `wa_message_id`.

### 5.4 Retry, idempotency, failure handling

- **Idempotency:** `wa_message_id` unique per tenant; outbound sends carry an
  internal `idempotency_key` (UUID) stored on the job/message — a retry reuses the
  same key and never creates a second customer-visible message.
- **Retry:** failed jobs use exponential backoff (1, 5, 15, 60, 240 min), max 5 attempts,
  then status=dead and an entry in `failed_webhooks` / admin alert.
- **Offline / Meta down:** jobs stay pending in MySQL; nothing is lost when the
  process restarts, because there is no in-memory queue.
- **Token expiry:** token expiry date is stored per WhatsApp account and monitored
  by a daily Cron job; warn the owner 30 / 7 / 1 day(s) before expiry in the dashboard
  and by in-app notice. Expired token → AI replies pause, owner is told to reconnect
  via Embedded Signup. Never auto-retry with an expired token in a loop.
- **Failed webhooks log:** every verification failure, signature failure, unknown
  phone number, and dead job is logged with timestamp, tenant (if known), and error.

### 5.5 Embedded Signup (owner connects their own WABA)

- Flow (to be implemented against Meta's Embedded Signup docs at build time —
  **UNVERIFIED / TO CHECK**, do not assume the current docs):
  1. Owner clicks "Connect WhatsApp" in onboarding step 12 / Settings.
  2. Meta Embedded Signup popup: owner logs into Facebook, selects/creates
     Business, WABA, phone number, grants permissions to the SaaS Meta App.
  3. Callback returns a code → exchange for a system-user / WABA access token
     server-side only.
  4. Store WABA id, phone number id, token (encrypted), token expiry; subscribe
     the WABA to the app's webhook.
  5. Send a test message to the owner's own number (step 13) before activation.
- **Tech Provider / App Review / Advanced Access:** ordinary developer test access
  does NOT automatically authorise commercial onboarding of other businesses.
  Requirements to research and complete (blocked until Meta Business Manager access
  is provided): Tech Provider status, Business Verification, App Review for
  `whatsapp_business_messaging` / `whatsapp_business_management`, Advanced Access,
  required permissions, system-user and token management, WABA/phone registration.
  Mark each as **UNVERIFIED / TO CHECK** in the Meta configuration guide (to be written
  in Phase 3).

---

## 6. AI engine — Engine A (FAQ) vs Engine B (Gemini)

### 6.1 Routing (per incoming message, tenant-scoped)

```
incoming text (normalised: trim, lower-case for matching)
  │
  ├─ 1. Conversation paused / human takeover? → NO AI reply, mark for human.
  ├─ 2. Trial/subscription expired? → NO AI reply (see §7).
  ├─ 3. Sensitive / transactional intent? (order, payment, address, CNIC, card,
  │      complaint with personal data) → FAQ Engine only, or human handover.
  │      Never send such text to Gemini by default.
  ├─ 4. ENGINE A — Smart FAQ (MySQL knowledge base):
  │      • Exact / fuzzy match against tenant FAQs, products (name/price),
  │        opening hours, address, delivery/return policies, contact info.
  │      • High-confidence match → answer from the tenant's own data, no AI call.
  │      • Price/availability/policy answers MUST come from the DB.
  │        If the DB has no value → do NOT invent one.
  ├─ 5. ENGINE B — Gemini (Free Tier):
  │      • Only for non-sensitive, non-transactional, general / conversational
  │        questions with no FAQ match, and only if quota remains.
  │      • Prompt = tenant business profile + relevant FAQ/product snippets
  │        + conversation history (last ~10 messages, this tenant only)
  │        + language instruction (reply in the customer's language:
  │          Urdu / Roman Urdu / English as detected).
  │      • System instruction: answer only from provided business data;
  │        if unknown, say so and offer human help — never invent.
  └─ 6. No answer / low confidence → polite fallback:
         "Is ka jawab mere paas abhi nahi hai, main aap ko human agent se
          connect kar deta hun" (in the customer's language) + mark unanswered
         for the owner.
```

### 6.2 Language

- Detection: script (Urdu Nastaliq/Arabic script) → Urdu; Latin script with
  Roman Urdu markers → Roman Urdu; otherwise English. Store `detected_language`
  per message. Owner can set a default reply language per tenant.
- Replies must match the customer's language, not the owner's.

### 6.3 Gemini Free Tier — limits and fallback

- Model: an eligible Gemini Free Tier model — **TO CHECK at build time**
  (model names and free-tier availability change; do not hard-code a model
  that may be retired). Record the chosen model + its quota in the docs.
- Track per tenant: requests/day, tokens in/out, errors, quota-exhausted events
  (`ai_usage` table). Rate-limit per tenant and globally.
- Quota exhausted / 429 / 5xx → fall back to Engine A, then to the human-handover
  fallback message. Never retry Gemini in a tight loop.
- **Privacy rule:** do not transmit sensitive customer data to Gemini by default.
  Disclose AI processing in onboarding + a privacy note on the site; review
  Google's data policy at build time and record the finding.
- **Never promise unlimited free AI or WhatsApp usage** — both are capped by
  Google and Meta respectively.

### 6.4 AI usage monitoring (per tenant)

- `ai_usage`: date, tenant_id, engine (faq/gemini), requests, tokens_in, tokens_out,
  fallback_count, quota_exhausted_count.
- Owner dashboard shows today's usage vs plan limit; admin sees totals.
- Plan limits (Starter/Growth/Business) are configurable — exact AI message
  caps per plan are **TO CHECK / to be decided** by the user before launch
  (the brief says "limited AI usage" for trial; numbers are not yet fixed).

---

## 7. Conversation inbox + human handover

- Shared inbox per tenant: conversation list (customer name/wa_id, last message,
  unread badge, AI vs human badge, language), customer profile pane, full history.
- Features: search/filter (unread, AI-handled, human-handled, unanswered),
  manual reply box, internal notes (never sent to the customer),
  Pause AI / Resume AI per conversation, Human handover.
- **Handover rule:** when a human takes over (or clicks Pause AI), set
  `conversations.ai_paused = 1` (+ `paused_by`, `paused_at`). The queue worker
  must check this flag before sending any AI reply. Resume AI clears it.
- Manual replies are sent through the same outgoing path (§5.3) and recorded
  as human messages.
- Polling refresh (5–10 s) while the inbox is open; unread counts update.
- Unanswered messages (no AI answer + no human reply within X minutes — X is
  configurable, default 30) appear in the owner's "Unanswered" widget.

---

## 8. Subscription / trial lifecycle

### 8.1 Plans

| Plan | Price (PKR/mo) | Notes |
|---|---|---|
| Trial | 0, 7 days | 1 business, 1 WhatsApp, 1 AI agent, limited AI/conversations, basic analytics |
| Starter | 999 | Configurable from Admin Panel |
| Growth | 1,999 | Configurable from Admin Panel |
| Business | 3,999 | Configurable from Admin Panel |

- Billing periods: monthly / 3-month / 6-month / annual (discounts configurable).
- Trial starts once per eligible business account. Prevent duplicate trial abuse:
  same phone number / same business / same owner email → no second trial
  (exact matching rules to be confirmed with the user before launch).
- Trial expiry → AI automation pauses, WhatsApp auto-replies stop, history preserved,
  owner sees "Trial expired — upgrade to continue".
- Paid subscription activates access immediately on manual payment approval.
- Expired paid subscription → automated replies stop, history preserved.
- Owner can upgrade/downgrade; admin can manage/approve/cancel subscriptions.
- All changes are logged in `audit_logs` + `subscription_events`.

### 8.2 Manual payment verification (Phase 1)

- Owner selects plan + period → system shows payable amount + payment instructions
  (JazzCash / EasyPaisa / bank transfer details — **TO CHECK**: exact accounts to be
  provided by the user; do NOT invent them).
- Owner submits payment proof (transaction id, screenshot/reference, sender name).
- Admin reviews in Super Admin → Approve (activates subscription, sets
  `starts_at` / `ends_at`) or Reject (with reason, owner notified in-app).
- No card details are ever collected or stored. No payment gateway is integrated
  in Phase 1. A Pakistani gateway integration is a later, separately approved step.

### 8.3 Billing safety per WhatsApp number

Tracked per `whatsapp_accounts` row (per phone number, per tenant):
- Free service-message allowance (Meta's current free allowance — **TO CHECK**
  against current Meta pricing at build time; do not hard-code a stale figure).
- Delivered service messages, marketing / utility / authentication template
  messages (counts + cost category, if Meta reports it).
- AI usage and API consumption (see §6.4).
- **Rules:** never send a paid template message without explicit owner
  authorisation in the UI; never silently transfer Meta messaging costs to the
  SaaS owner; every business gets a billing-transparency screen showing its
  own WhatsApp usage, free allowance remaining, and template-message history.
- The SaaS owner is not liable for a tenant's Meta charges; this must be
  stated in the terms shown at onboarding.

---

## 9. Owner + Super Admin dashboards

### 9.1 Owner dashboard

- Total conversations, today's conversations, AI replies, human replies,
  unanswered messages, total customers, orders (if recorded), AI usage,
  WhatsApp usage, subscription status, remaining trial days, response performance
  (first-response time, % answered by AI).
- Interactive charts (conversations/day, AI vs human, language split) and a
  professional mobile layout.

### 9.2 Super Admin dashboard (separate, role-gated)

- Total / active / trial / paid / expired businesses, connected WhatsApp numbers,
  AI usage, message usage, failed webhooks, API health (Meta + Gemini status),
  subscription revenue (from approved manual payments only), manual payment
  approvals queue, customer support tickets/notes, industry templates,
  system logs.
- Administrator roles + audit logs. Private customer information is not exposed
  unnecessarily (see §4 rule 6).

---

## 10. Security checklist

- [ ] Tenant-level authorisation on every route (see §4)
- [ ] Password hashing (bcrypt/argon2, cost factor recorded at build time)
- [ ] JWT: short expiry + refresh, HttpOnly secure cookies (or Authorization header —
      decide at build time, record it), logout invalidates refresh token
- [ ] Encrypted WhatsApp tokens (AES-256-GCM, key in env only)
- [ ] CSRF protection where applicable (cookies), XSS protection (output escaping,
      React defaults + CSP headers), SQL injection protection (parameterised queries only)
- [ ] Rate limiting (auth, webhook, AI, public APIs) — per IP + per tenant
- [ ] Webhook signature verification (§5.2 step 1)
- [ ] Secure secrets management (.env, never committed; `.env.example` placeholders only)
- [ ] Audit logging (logins, subscription changes, payment approvals, admin views,
      AI pause/resume, token reconnects)
- [ ] Backup procedures (§3.4) + restore test before launch
- [ ] Security headers (CSP, HSTS, X-Content-Type-Options, Referrer-Policy)
- [ ] Cross-tenant access tests (QA, §11) — must pass before launch
- [ ] No secrets, tokens, NTNs or API keys in any document, screenshot or repo

---

## 11. QA — what must be tested (real end-to-end)

Registration, login, trial activation, trial expiry, subscription activation,
tenant isolation, WhatsApp test number, webhook verification, incoming messages,
outgoing replies, Urdu responses, Roman Urdu responses, English responses,
AI quota exhaustion, FAQ fallback, human handover, manual replies, token expiry,
failed API requests, billing limits, mobile responsiveness, security.

- Do not claim any integration works until verified. Maintain a testing report.
- Test with a Meta test number / test WABA first — **UNVERIFIED / TO CHECK**
  (no test number exists yet).

---

## 12. Hostinger verification checklist (run once access is given)

Full checklist with exact steps: `files/03-phase0-hostinger-checklist.md`.
Summary of items to verify — all **UNVERIFIED / TO CHECK** until then:

1. Node.js availability + version (`node -v`, `npm -v`), and how Node apps are
   run on Hostinger Business (Node.js selector / app setup / port / startup file).
2. MySQL: create DB + user, connectivity from the app, version, max connections.
3. Subdomain `aiagent.erpsuite.store`: DNS record exists, document root set,
   SSL certificate active (https reachable).
4. Environment variables: how they are set on Hostinger (hPanel / .env file).
5. Cron Jobs: minimum interval, how to call the queue worker (URL or CLI).
6. Webhook reachability: public HTTPS POST to `/api/whatsapp/webhook` from outside.
7. File permissions: writable directories for uploads/logs, non-public storage.
8. Resource limits: disk, memory, CPU, inode / process limits that affect the queue.
9. PHP version (only if the fallback in §2 is needed).
10. Backup / restore options in hPanel.

**Do not deploy anything live until every item above has a recorded result.**

---

## 13. Phase plan (after Phase 0)

| Phase | Scope | Exit criteria |
|---|---|---|
| 0 | This document + schema + Hostinger check | Checklist complete, Node/MySQL confirmed, subdomain + SSL live |
| 1 | Auth, tenants, DB migrations, onboarding wizard (steps 1–11) | Register → complete profile → knowledge base saved |
| 2 | WhatsApp integration: webhook, Embedded Signup, send/receive, status | Test number sends + receives, deduplication proven |
| 3 | AI engines: FAQ + Gemini, routing, fallback, language detection | Urdu/Roman Urdu/English replies from tenant data only |
| 4 | Inbox, handover, pause/resume, notes, polling | Human takeover stops AI (tested) |
| 5 | Subscriptions, trial lifecycle, manual payments, billing safety | Trial expiry pauses AI; approved payment activates plan |
| 6 | Owner + Admin dashboards, analytics, audit logs | Both dashboards show real data |
| 7 | Security hardening + full QA + testing/security reports | All §11 tests pass, cross-tenant tests pass |
| 8 | Deploy to aiagent.erpsuite.store, smoke tests, cost report | Live smoke test passes; actual operating cost reported |

Each phase ends with a review + test before the next phase starts.
Never overwrite existing production files. Back up before major changes.
