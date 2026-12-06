# WhatsApp AI Assistant — Backend Skeleton
## aiagent.erpsuite.store

Node.js + Express + MySQL. Stateless HTTP, database-backed queue, Cron worker.
No Docker, Redis, persistent workers or inbound WebSockets.

**Status: skeleton only — Phase 1 in progress.** No live deployment yet.
Blocked: Hostinger access (Node.js/MySQL version unverified), Meta App ID
(not created yet), Gemini key (created in AI Studio, must be set as an env
var in Hostinger — never in code).

## Layout

```
src/
  server.js            entry point (listen only)
  app.js               Express app, route wiring, rate limits, security headers
  config/env.js        env config — fails fast in production on missing secrets
  db/pool.js           MySQL pool (parameterised queries only)
  db/tenant.js         tenant-isolation helpers (the multi-tenant guarantee)
  middleware/auth.js   JWT access/refresh, requireAuth/requireTenant/requireRole
  middleware/errorHandler.js  JSON errors + auditLog()
  routes/
    auth.js            register (tenant + owner + 7-day trial), login, refresh, me
    tenants.js         business profile (onboarding 2–11) + dashboard summary
    conversations.js   inbox, history, manual reply, pause/resume AI, notes
    whatsapp.js        Meta webhook: GET verify, POST incoming (signature check)
    subscriptions.js   plans, current subscription, manual payment submission
    products.js / faqs.js / policies.js / messages.js  (via routes/_crud.js)
    admin.js           super-admin overview, tenants, payment approvals, plans
    worker.js          POST /api/worker/run (Cron trigger, WORKER_SECRET)
  services/
    whatsappClient.js  official Meta Graph API send (per-tenant token)
    faqEngine.js       Engine A — answers only from tenant MySQL data
    geminiEngine.js    Engine B — Gemini Free Tier, non-sensitive only
    subscriptionService.js  trial lifecycle, expiry
    queueWorker.js     claim/process jobs, exponential backoff, dead jobs
  worker/processQueue.js  CLI entry: `npm run worker` (Cron, exits after a batch)
db/migrations/
  001_initial_schema.sql  copy of files/02-database-schema.sql
```

## Run locally

```bash
cd code/backend
npm install
cp .env.example .env   # fill in your LOCAL MySQL + placeholder secrets
# Apply the schema to a local MySQL database:
mysql -u root -p < db/migrations/001_initial_schema.sql
npm run dev            # or: npm start
curl http://localhost:3000/health
```

## Environment variables

See `.env.example` for the full list. Required in production:
`DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, JWT_SECRET, JWT_REFRESH_SECRET,
TOKEN_ENCRYPTION_KEY, META_APP_SECRET, WHATSAPP_VERIFY_TOKEN,
GEMINI_API_KEY, GEMINI_MODEL, WORKER_SECRET`.
All are placeholders in this skeleton — never commit a real `.env`.

## API (all under `/api`, JWT Bearer except auth + webhook)

| Route | Purpose |
|---|---|
| `POST /api/auth/register` | Create tenant + owner + 7-day trial |
| `POST /api/auth/login` · `POST /api/auth/refresh` · `GET /api/auth/me` | Auth |
| `GET/PATCH /api/tenants/me` · `GET /api/tenants/me/dashboard` | Business profile + stats |
| `GET /api/conversations` · `GET /api/conversations/:id` | Inbox + history |
| `POST /api/conversations/:id/reply` | Manual human reply (queued) |
| `POST /api/conversations/:id/pause-ai` · `/resume-ai` | Human takeover |
| `GET/POST /api/conversations/:id/notes` | Internal notes (never sent) |
| `GET /api/products` · `GET/POST/PATCH/DELETE /api/products/:id` | Products |
| `GET /api/faqs` · `GET/POST/PATCH/DELETE /api/faqs/:id` | FAQ knowledge base |
| `GET /api/policies` · `GET/POST/PATCH/DELETE /api/policies/:id` | Policies |
| `GET /api/messages` | Message history (read-only) |
| `GET /api/subscriptions/plans` · `/current` · `GET/POST /api/subscriptions/payments` | Plans + manual payments |
| `GET /api/whatsapp/webhook` | Meta verification |
| `POST /api/whatsapp/webhook` | Meta incoming (signature-checked, 200-first) |
| `POST /api/worker/run` | Cron queue trigger (X-Worker-Secret) |
| `GET /api/admin/overview` · `/tenants` · `/payments` · `/payments/:id/approve|reject` · `PATCH /api/admin/plans/:id` | Super Admin |

## Tenant isolation (mandatory)

- Tenant id comes from the JWT only — never from body/query/URL.
- Every tenant-table query includes `tenant_id = ?`.
- Loading a row by id checks `(id, tenant_id)`; a cross-tenant id returns **404**,
  never 403, so existence is not leaked.
- Webhook events are routed by `phone_number_id` → tenant; unknown numbers are
  logged to `failed_webhooks` and dropped.
- FAQ/Gemini lookups are tenant-scoped; sensitive data is never sent to Gemini.

## Queue / Cron (Hostinger)

- Webhook inserts a `jobs` row (`process_incoming`) and returns 200 immediately.
- Cron (every 1–5 min, exact interval TO CHECK in hPanel) calls either:
  - `POST https://aiagent.erpsuite.store/api/worker/run` with header `X-Worker-Secret`, or
  - `node src/worker/processQueue.js` on the host.
- Jobs: claim atomically (`FOR UPDATE SKIP LOCKED`), backoff 1/5/15/60/240 min,
  max 5 attempts, then `dead` + `failed_webhooks` entry. Deduplication via
  `UNIQUE (tenant_id, wa_message_id)` on messages and `idempotency_key` on jobs.

## What is NOT done yet (blocked / next phases)

- No Hostinger deployment; Node.js/MySQL versions on Hostinger are unverified.
- No Meta App / WABA / phone number yet; Embedded Signup not implemented.
- No frontend yet; no onboarding wizard UI.
- Refresh tokens are JWT-signed (no DB revocation table yet — see schema note).
- Per-plan AI/conversation caps are NULL in the seed data — to be decided before launch.
- Manual payment receiving details: JazzCash 03006873829 / UBL 0312319224005, account title Shawaiz Ali (user decision 2026-12-06; EasyPaisa not offered) —
  they must be provided by the user.
- No tests yet; QA (incl. cross-tenant tests) is a later phase.
