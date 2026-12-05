# 06 — Security Implementation Checklist
## WhatsApp AI Assistant — aiagent.erpsuite.store

**Date:** 2026-12-06
**Status:** Code written in `code/backend/src/security/`. **NOT TESTED, NOT DEPLOYED.**
No Hostinger access yet, no Meta App yet — live verification is blocked (see §9).
Nothing in this file claims a control works in production until QA test
`SEC-*` in `files/04-qa-test-plan.md` passes against the deployed app.

Dependencies the code assumes (add to `package.json` at backend build time,
record the exact versions then — do NOT install blindly on Hostinger first):
`bcrypt`, `jsonwebtoken`, `express-rate-limit`, `helmet`, `mysql2`.
Node.js >= 18 is assumed — **UNVERIFIED / TO CHECK** on Hostinger (see file 03 §B).

---

## 1. Password hashing — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/password.ts` — bcrypt, cost factor **12**
      (`BCRYPT_COST = 12`), minimum 8 characters, rejects >128 chars
      (bcrypt truncates past 72 bytes; the explicit reject prevents silent truncation).
- [x] `verifyPassword()` uses `bcrypt.compare` (timing-safe for the hash).
- [x] `needsRehash()` — re-hash on login if a stored hash used a lower cost.
- [ ] **Not yet done:** a `refresh_tokens` table for refresh-token rotation
      (see §3). Add it in a migration before enabling refresh tokens.
- [ ] **Not yet done:** failed-login lockout per account (in addition to the
      per-IP `authLimiter`). Record the policy when it is added
      (e.g. 5 failures → 15-min lock, logged in `audit_logs`).
- Rule: plaintext passwords are never stored, logged, or emailed. Ever.

## 2. JWT authentication — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/auth.ts`
      - Access token: HS256, **15-minute** expiry.
      - Refresh token: HS256, **7-day** expiry, with `kind: 'refresh'` — a refresh
        token is rejected when presented as an access token.
      - Secret from env `JWT_SECRET` only, minimum 32 characters; the app
        refuses to start a token operation without it.
      - `requireAuth` reads `Authorization: Bearer <token>`; failures return
        401 with a generic message, never a stack trace or the JWT error detail.
      - `requireRole('owner' | 'staff' | 'super_admin')` — 403 for a wrong role.
- [ ] **Not yet done:** refresh-token storage (hashed token in DB) and rotation
      on use; logout must delete the refresh-token row. Access tokens are
      short-lived and are NOT individually revoked — do not promise otherwise.
- [ ] **Not yet done:** decide and record — Bearer header (current) vs HttpOnly
      cookie. If cookies are ever adopted, CSRF (see §5) becomes mandatory.

## 3. Tenant authorisation — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/tenant.ts`
      - `requireTenant`: resolves the tenant from the JWT only; rejects
        super-admin sessions on tenant routes (they use separate admin routes).
      - `sessionTenantId()`: throws if no tenant is in the session.
      - `tenantRowOrNull()`: a row whose `tenant_id` does not match the session
        is treated as not existing — the route returns **404, not 403**,
        so a guessed id cannot confirm that another tenant's record exists.
      - `TENANT_WHERE = 'tenant_id = ?'` — a reminder; the tenant id is always
        a bound parameter, never interpolated.
- [x] Schema support: every tenant-owned table in `02-database-schema.sql`
      carries `tenant_id`, indexed, with a foreign key to `tenants`.
- [ ] **Not yet done:** QA cross-tenant tests — SEC-TENANT-01…05 in file 04.
      These must pass before launch. This is the highest-risk area in the product.

## 4. Encrypted tokens — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/encryption.ts` — AES-256-GCM.
      - Key from env `ENCRYPTION_KEY` only, must decode to exactly 32 bytes
        (base64 or 64-char hex). Wrong length → explicit error, no fallback.
      - Fresh random 96-bit IV per encryption; stored format is
        `base64(iv):base64(authTag):base64(ciphertext)`.
      - `rotateToken()` for key rotation (decrypt with old key, re-encrypt
        with new key, one row at a time).
- [x] Schema: `whatsapp_accounts.access_token_enc` (TEXT). The Meta app secret
      is never stored — only `app_secret_hash`.
- [ ] **Not yet done:** generate the real `ENCRYPTION_KEY` (32 random bytes)
      at deployment time and store it in Hostinger env vars, never in the repo.
- [ ] **Not yet done:** token-expiry monitoring Cron (warn 30 / 7 / 1 day before
      expiry; expired token pauses AI replies — see architecture doc §5.4).

## 5. CSRF / XSS / SQL injection — IMPLEMENTED IN CODE, NOT TESTED

### CSRF
- [x] `code/backend/src/security/csrf.ts` — double-submit cookie token
      (`generateCsrfToken`, `requireCsrf`, timing-safe compare, GET/HEAD/OPTIONS exempt).
- [x] **Status: NOT ACTIVE by default, by design.** The API uses Bearer JWTs,
      which browsers do not send automatically, so classic cookie-CSRF does
      not apply. Activate `requireCsrf` ONLY if auth is ever switched to
      HttpOnly cookies. Do not switch to cookie auth without it.

### XSS
- [x] `code/backend/src/security/headers.ts` — `helmet()` with CSP
      (`default-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'`,
      `object-src 'none'`), HSTS (1 year, subdomains), `Referrer-Policy: no-referrer`,
      `x-powered-by` disabled.
- [x] `escapeHtml()` for the rare non-JSON response. The API is JSON-only;
      `JSON.stringify` already escapes. React escapes output by default.
- [ ] **Rule for frontend builders:** never use `dangerouslySetInnerHTML` with
      user / tenant / customer data. A violation fails QA test SEC-XSS-01.

### SQL injection
- [x] `code/backend/src/db/db.ts` — parameterised queries only (`?` placeholders,
      bound parameters via `mysql2/promise`). Dynamic sort columns are allow-listed
      (`SORT_COLUMNS`); anything else falls back to a safe default.
- [x] `escapeLikeTerm()` for LIKE searches (`%`, `_`, `\` escaped, `ESCAPE '\\'`).
- [ ] **Not yet done:** Hostinger DB user with least privilege — SELECT / INSERT /
      UPDATE / DELETE on this app's database only; no DROP, GRANT, FILE, and no
      access to other databases. Record the user in file 05 at deployment time.

## 6. Rate limiting — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/rateLimit.ts` (express-rate-limit, draft-7 headers)
      - Auth: **10 / 15 min per IP** (`authLimiter`).
      - General API: **300 / 15 min per IP** (`apiLimiter`, applied in `index.ts`).
      - AI: **60 / 1 min per tenant** (`aiLimiter`) — one tenant's loop must not
        exhaust the shared Gemini Free Tier quota for everyone else.
      - Webhook: **600 / 1 min** (`webhookLimiter`) — generous, because Meta
        retries; abuse is stopped by signature verification first.
      - All return **429 + Retry-After**, never a stack trace.
- [ ] **Limitation to record:** the store is in-memory per process. If the app
      ever runs as more than one process, move the store to MySQL
      (a `rate_limits` table) — do not silently let per-process limits be bypassed.
- [ ] **Not yet done:** tune limits from real traffic after launch and record changes.

## 7. Webhook signature verification — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/webhookVerify.ts`
      - `X-Hub-Signature-256 = HMAC-SHA256(app_secret, raw body)`, compared with
        `crypto.timingSafeEqual` (never `===` on hex strings).
      - App secret from env `META_APP_SECRET` only. The route **must** use
        `express.raw({ type: 'application/json' })` so the raw body survives —
        if body parsing already consumed it, verification fails closed (500/401).
      - Mismatch → **401**, log to `failed_webhooks`
        (`failure_type=signature_mismatch`), drop the payload, no stack trace.
      - GET verification: challenge returned ONLY when `hub.mode=subscribe`
        AND `hub.verify_token` matches env `META_VERIFY_TOKEN`; otherwise 403.
- [ ] **Not yet done:** live test against a real Meta test number (SEC-WEB-01…04
      in file 04). No Meta App exists yet — **BLOCKED**.

## 8. Audit logging — IMPLEMENTED IN CODE, NOT TESTED

- [x] `code/backend/src/security/audit.ts`
      - `logAudit()` inserts into `audit_logs` (schema 02) with tenant/user/action/
        entity/details/ip. `scrubDetails()` strips any key containing
        `password | token | secret | api_key | otp | card` before storage.
      - `logAdminTenantView()` — super-admin viewing a tenant's customer data
        requires a reason (≥5 chars) and is audited **before** the data is returned.
- [x] Actions to log: login success/failure, subscription changes, payment
      approvals/rejections, admin tenant views, AI pause/resume, token reconnects,
      WhatsApp connect/disconnect, plan changes.
- [ ] **Not yet done:** retention policy in code (keep ≥12 months; archive,
      do not delete silently). Add the archive Cron in Phase 6.

## 9. Secrets, headers, backups — CHECKLIST

- [ ] `.env` is never committed, never in the public web root. `.env.example`
      contains placeholders only (no real values — see file 05 §3).
- [ ] Secrets required at deployment: `DB_HOST, DB_USER, DB_PASSWORD, DB_NAME,
      JWT_SECRET, ENCRYPTION_KEY, META_APP_ID, META_APP_SECRET,
      META_VERIFY_TOKEN, GEMINI_API_KEY`. All env-only.
- [ ] Security headers applied via `applySecurityHeaders()` — see §5.
- [ ] Backup: Hostinger backup schedule **TO CHECK**; plus daily `mysqldump`
      via Cron to a non-public directory, 7-day retention (confirm storage quota).
- [ ] Restore test before launch (QA test SEC-BKP-01 in file 04).

## 10. What is still BLOCKED (do not invent)

- Hostinger access **NOT received** — Node.js version, MySQL version, Cron
  minimum interval, env-var method are all UNVERIFIED (file 03).
- Meta App **NOT created** — no App ID, app secret, verify token, test WABA or
  test phone number exist yet. Webhook signature tests cannot run.
- Gemini API key **NOT created** — no key, no confirmed Free Tier model.
- Per-plan AI / conversation caps **NOT decided** by the user (schema leaves them NULL).
- Manual-payment receiving details (JazzCash / EasyPaisa / bank) **NOT provided**
  — do not invent account numbers.
- `refresh_tokens` table migration, per-account failed-login lockout, and the
  audit-archive Cron are designed above but **not yet written** — they are
  Phase 1 / Phase 6 work, not silent omissions.
