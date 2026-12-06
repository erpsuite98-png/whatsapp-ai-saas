# 05 — Hostinger Deployment Checklist
## WhatsApp AI Assistant — aiagent.erpsuite.store

**Date:** 2026-12-06
**Status: NOT DEPLOYED. Nothing below is verified.**
Phase 0 checklist (file 03) must be completed first — Node.js version, MySQL,
subdomain + SSL, Cron interval and env-var method are all still
**UNVERIFIED / TO CHECK** until Hostinger access is provided.
Do not run any step in §4 against a live database or the main site.
Work ONLY on aiagent.erpsuite.store. Never touch erpsuite.store or any other domain.

---

## 1. Deployment principles (locked)

- **Stateless HTTP only.** No permanently running worker is assumed. Every
  request must work without in-memory state; state lives in MySQL.
- **Database-backed queue.** Background work goes through the `jobs` table,
  processed by Hostinger Cron — never an in-memory queue, never a long-lived process.
- **No Docker, Redis, or inbound WebSockets** unless the Phase 0 check proves
  they exist on this Hostinger Business plan (file 03 §B). Inbox updates use polling.
- **No secrets in code or in the repo.** Env vars only (see §3).
- **Back up before every deployment.** Never overwrite existing production files
  without a backup that has been verified restorable (QA SEC-BKP-01).

## 2. Pre-deployment gates (all must be recorded)

| # | Gate | How to verify | Result |
|---|---|---|---|
| 1 | Node.js available, version recorded | `node -v`, `npm -v` (file 03 §B) | UNVERIFIED |
| 2 | MySQL DB + least-privilege user created | Connect from the app server (file 03 §D) | UNVERIFIED |
| 3 | Subdomain `aiagent.erpsuite.store` resolves + SSL live | `dig`, `curl -I https://aiagent.erpsuite.store/` | UNVERIFIED |
| 4 | Schema applied to a TEST database first | Run `02-database-schema.sql`, record result | UNVERIFIED |
| 5 | Meta App exists (App ID, app secret, verify token) | Meta App dashboard — **NOT CREATED YET** | BLOCKED |
| 6 | Gemini API key exists | Google AI Studio — **NOT CREATED YET** | BLOCKED |
| 7 | QA plan (file 04) — launch-gate tests identified | SEC-TENANT, WEB, SUB, AI, INB, TOK, SEC sets | DONE (plan only) |
| 8 | Rollback plan written (§7) | Below, before the first deploy | NOT DONE |

If Node.js is unavailable or too old (< 18): STOP. Do not deploy the Node app.
Discuss the PHP thin-webhook-receiver fallback with the user first (architecture
doc §2). Do not choose it silently.

## 3. Environment variables (env only — never in code, never committed)

Set these in Hostinger by the method recorded in file 03 §E (hPanel UI / `.env`
file in the app root, outside the public web root). `.env.example` in the repo
contains **placeholders only** — e.g. `DB_PASSWORD=CHANGE_ME`.

| Variable | Purpose | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Enables production error handling (no stack traces) |
| `DB_HOST` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Hostinger MySQL | Least-privilege user (file 06 §5); password from hPanel, never in chat |
| `JWT_SECRET` | JWT signing | ≥32 random chars; rotate only with a planned re-login |
| `ENCRYPTION_KEY` | AES-256-GCM token encryption | Exactly 32 bytes, base64 or hex (see `encryption.ts`) |
| `META_APP_ID` / `WHATSAPP_APP_ID` | Meta App | `1419527270258251` (App "erpsuite", Development mode, verified 2026-12-06) |
| `WHATSAPP_WABA_ID` | Test WABA | `1125014660368469` (verified 2026-12-06) |
| `WHATSAPP_PHONE_NUMBER_ID` | Test phone number | `1530930656766890` — test number +1 (555) 194-5793 |
| `WHATSAPP_ACCESS_TOKEN` | Temporary Meta token | Copy from Meta App dashboard into env only — temporary, never commit; business email confirmation to erpsuite98@gmail.com still pending |
| `META_APP_SECRET` | Webhook HMAC | Env only; never log, never store in the DB |
| `META_VERIFY_TOKEN` | Webhook GET verification | Random string; must match the value in the Meta App |
| `META_GRAPH_API_VERSION` / `WHATSAPP_GRAPH_API_VERSION` | `v27.0` | Latest in Meta's changelog (4 Nov 2026); v21.0 removed 21 Jan 2027 — re-confirm at deploy |
| `GEMINI_API_KEY` | Gemini Free Tier | Env only; key created 2026-12-06 (erpsuite project, Free tier, Enabled) — copy from AI Studio, never in code |
| `APP_BASE_URL` | `https://aiagent.erpsuite.store` | Used for webhook URLs and links in messages |

After setting env vars, verify with a smoke endpoint that returns only
`{"status":"ok"}` — never echo env values, tokens, or secrets.

## 4. Deployment steps (in order — record the result of each)

1. [ ] Back up the current subdomain directory + database (if any). Record backup location.
2. [ ] Upload the backend (`code/backend/`) to the app root recorded in file 03 §C.
      Uploads / logs directories go OUTSIDE the public web root.
3. [ ] `npm ci` (or `npm install` if no lockfile yet) in the app root. Record the Node/npm versions used.
4. [ ] Set env vars (§3). Confirm `.env` is outside the public web root and not committed.
5. [ ] Apply the schema to the project database: `mysql < 02-database-schema.sql`.
      Confirm the 21 tables + plan seeds exist; confirm `tenant_id` is present on
      every tenant-owned table.
6. [ ] Start the Node app by the Hostinger method recorded in file 03 §B
      (Node.js selector / startup file / port). Record the startup command + port.
7. [ ] Smoke test: `GET https://aiagent.erpsuite.store/api/health` → 200 `{"status":"ok"}`.
8. [ ] Security headers check: `curl -I https://aiagent.erpsuite.store/` — CSP, HSTS,
      X-Content-Type-Options, Referrer-Policy present; no `x-powered-by` (QA SEC-06).
9. [ ] Webhook GET verification (QA WEB-01/02): correct token → challenge;
      wrong token → 403.
10. [ ] Register the webhook URL + verify token in the Meta App (once the App exists).
11. [ ] Create Cron Jobs (§5) and confirm the first queue-worker run in the logs.
12. [ ] Run the QA launch-gate set (file 04 §11) against this deployment.
      No real business is onboarded until every launch-gate test is PASS.

## 5. Cron Jobs (Hostinger Cron — exact interval TO CHECK in file 03 §F)

Create these only after deployment, with the minimum interval Hostinger allows
(record it here — do not assume 1 minute is available):

| Job | Schedule | Command / URL (record the real one) |
|---|---|---|
| Queue worker | Every 1–5 min | `node <app>/dist/worker/processQueue.js` OR `curl https://aiagent.erpsuite.store/api/worker/process-queue` (with a secret header — never a public, unauthenticated trigger) |
| Token-expiry check | Daily | Same worker, `job_type=token_expiry_check` — warn 30 / 7 / 1 day before expiry |
| Trial / subscription-expiry check | Daily | Same worker, `job_type=trial_expiry_check` — expired trials pause AI |
| Daily MySQL backup | Daily | `mysqldump` to a non-public directory, 7-day retention (confirm quota) |
| Audit-log archive | Monthly (Phase 6) | Archive `audit_logs` older than 12 months; do not delete silently |

Worker safety: the worker claims jobs with an atomic status change
(`SELECT ... FOR UPDATE SKIP LOCKED` if the MySQL version supports it, else an
atomic claim — **TO CHECK**), processes them, and marks them done/failed with
retry counts. Backoff: 1, 5, 15, 60, 240 min; max 5 attempts, then `dead`.

## 6. Webhook reachability (verify from outside Hostinger)

- [ ] Public HTTPS POST to `https://aiagent.erpsuite.store/api/whatsapp/webhook`
      is reachable from the internet (test with `curl` from outside, record status).
- [ ] Valid signature → 200 (message queued, no AI work inline — QA WEB-03, WEB-12).
- [ ] Invalid / missing signature → 401, payload dropped, `failed_webhooks` row (QA WEB-04/05).
- [ ] Unknown `phone_number_id` → logged + dropped, never another tenant's (QA WEB-06).
- [ ] Meta App webhook subscription is active (once the App exists) and the
      verify token in Meta matches `META_VERIFY_TOKEN`.

## 7. Rollback plan (write the real values at deployment time)

- **Code rollback:** keep the previous release directory (e.g. `releases/<date>/`)
  and a symlink/pointer to the current one. Rollback = point the app back to
  the previous release and restart; record the command used.
- **Database rollback:** every migration must have a down-migration. Never roll
  back by restoring a backup over live data without the user's explicit approval
  (restoring loses newer rows). Record the down-migration for each release.
- **Secrets rollback:** env vars are changed in hPanel only; record the previous
  values' location (securely, never in this file) before changing them.
- **If the deploy fails smoke tests (§4 steps 7–9):** stop, roll back the code,
  keep the database as-is, and report the failure — do not retry the same deploy
  unchanged.

## 8. Post-deployment checks (first 24 hours)

- [ ] Queue worker runs on schedule; no jobs stuck in `pending` > 15 min.
- [ ] `failed_webhooks` is empty or only contains explained entries.
- [ ] No 5xx errors in the app logs; error rate recorded.
- [ ] Gemini usage is 0 or as expected; no quota-exhausted events.
- [ ] Owner dashboard + inbox load on desktop and on Android.
- [ ] Actual operating cost recorded (Hostinger = existing plan, $0 extra;
      Gemini Free Tier = $0; Meta messaging = tenant's own charges) — do not
      promise unlimited free AI or WhatsApp usage.

## 9. Blocked / unverified (do not invent)

- Hostinger access **NOT received** — Node.js, MySQL, Cron, SSL, env-var method
  are all UNVERIFIED (file 03). No deployment step above can run until then.
- Meta App **NOT created** — webhook registration (§4 step 10, §6) cannot run.
- Gemini API key **NOT created** — `GEMINI_API_KEY` cannot be set.
- Per-plan AI / conversation caps **NOT decided**; manual-payment receiving
  details **NOT provided**; brand display name **NOT decided**.
