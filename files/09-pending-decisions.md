# 09 — Pending Decisions (what the user must decide)
## WhatsApp AI Assistant SaaS — aiagent.erpsuite.store

**Date:** 2026-12-06
**Status:** MOSTLY DECIDED 2026-12-06 — caps, payments, discounts, brand and the duplicate-trial rule are decided (see §a–§e). Still OPEN: Hostinger access and production Meta steps (§f).
**Purpose:** the single list of every decision that only the user (the business
owner) can make. Each section states the current state, then the exact
question. No number, account, or name in this file is final unless the user
says so. Nothing here has been invented as fact — proposals are labelled
PROPOSED ONLY.

Related files: `04-subscription-billing.md` (billing rules), `02-database-schema.sql`
(plans seed), `06-security-implementation.md` (deployment security setup),
`04-qa-test-plan.md` (local run 2026-12-06), `08-meta-test-number-integration.md`
(Meta test number status).

---

## a. Per-plan AI / conversation caps

**Current state (verified 2026-12-06):**
- `ai_messages_per_month` and `conversations_per_month` are **NULL for all
  four plans** in the seed (`files/02-database-schema.sql` lines 420–428,
  `code/backend/db/migrations/001_initial_schema.sql`).
- **NULL means NOT CONFIGURED — never "unlimited".** The schema comment on
  lines 32–33 of `files/02-database-schema.sql` was corrected 2026-12-06
  (was "NULL = unlimited"; now "NOT YET CONFIGURED"). The migration file
  already says the correct thing ("NOT YET CONFIGURED").
- The backend reads the cap columns (`getPlanBySlug()` in
  `code/backend/src/services/billing.js`) and the admin route
  (`code/backend/src/routes/admin.js`) can update them. **Enforcement now
  exists (added 2026-12-06):** `checkAiCap()` and `checkConversationCap()`
  in `billing.js` (calendar-month window, matching the per-month columns),
  wired into the AI router (step 4b, Gemini only — FAQ answers are free and
  unaffected) via `code/backend/src/services/queueWorker.js`, with tests in
  `code/backend/tests/caps.test.js`. Until the user approves cap numbers and
  they are set in the `plans` table, the check fails OPEN (allowed) with a
  warning — caps are not yet configured, so QA test BIL-04 still cannot pass
  until the numbers are approved and seeded.
- The frontend now renders the real caps (2026-12-06):
  `code/frontend/src/api/types.ts` shows "100 AI messages / 7 days" and
  "50 conversations / 7 days" (Trial), "500 AI messages / month" / "300
  conversations / month" (Starter), "2,000 / 1,000" (Growth) and
  "5,000 / 3,000" (Business). No cap is rendered as "unlimited".

### APPROVED / FINAL — user decision 2026-12-06 ("Plans yehi rehny do")

| Plan | Price / month | AI messages / month | Conversations / month |
|---|---|---|---|
| Free Trial (7 days) | PKR 0 | 100 | 50 |
| Starter | PKR 999 | 500 | 300 |
| Growth | PKR 1,999 | 2,000 | 1,000 |
| Business | PKR 3,999 | 5,000 | 3,000 |

These numbers are **FINAL, approved by the user 2026-12-06** ("Plans yehi
rehny do"). They are set in the seed (`files/02-database-schema.sql` and
`code/backend/db/migrations/001_initial_schema.sql`) and in migration
`004_plan_caps_final.sql` for a DB seeded with NULL caps before this
decision; `PLAN_SEED` in `code/backend/src/services/billing.js` carries the
same values, and the frontend plan features render them (see
`code/frontend/src/api/types.ts`). The trial caps apply to the 7-day trial
period (not a full month). Enforcement (`checkAiCap` /
`checkConversationCap`, calendar-month window) blocks Gemini replies over
the cap with a human handover; FAQ answers are free and unaffected.

---

## b. Manual-payment receiving details

**DECIDED 2026-12-06 — final receiving details (user-supplied):**

| Method | Account | Account title |
|---|---|---|
| JazzCash | 03006873829 | Shawaiz Ali |
| UBL bank transfer | 0312319224005 | Shawaiz Ali |

- **EasyPaisa is NOT offered** — the user gave no EasyPaisa account.
- Account-holder / account-title name is **DECIDED: "Shawaiz Ali"** for
  both methods (user update 2026-12-06).
- These details live in `PAYMENT_RECEIVING_DETAILS` in
  `code/backend/src/services/billing.js` and are returned by
  `getPaymentInstructions()` (and shown on the frontend Billing page) so
  owners know where to pay. They are receiving accounts, not secrets, and
  must never be put in test files — tests import the constant instead.
  No IBAN was provided for UBL; only the account number above was given.

---

## c. Duplicate-trial rules

**DECIDED 2026-12-06 — user: "Refuse krni h" (a second trial MUST be refused).**

`checkTrialEligibility()` in `code/backend/src/services/billing.js` now
**hard-blocks** a second trial (`allowed: false`, `requiresAdminReview:
false`) if ANY of these matches a tenant that already used a trial:

1. This tenant's subscription already has `trial_used = 1`.
2. The owner's email already used a trial on another tenant.
3. The same WhatsApp / business phone — `whatsapp_accounts.display_phone`
   or `tenants.contact_phone` — used a trial on another tenant
   (`phone_trial_used`). Was admin-review only; now a hard block.
4. The same owner CNIC — `tenants.owner_cnic` — used a trial
   (`cnic_trial_used`). New column, migration
   `005_duplicate_trial_identity.sql`.
5. The same business registration / NTN —
   `tenants.business_registration` — used a trial
   (`registration_trial_used`). New column, migration 005.

Same business NAME alone still does **not** hard-block — it only flags
admin review (`requiresAdminReview: true`). The user did not decide that
a name alone refuses a trial, and a name alone is not a reliable identity.
Same device / IP is still not checked at all.

**Collection:** CNIC and business registration are optional fields at
registration (`code/frontend/src/pages/Register.tsx`,
`POST /api/auth/register`) and in onboarding step 2
(`code/frontend/src/pages/onboarding/steps.tsx`,
`POST /api/onboarding` step 2). They are only checked when supplied.
Limitation to be honest about: a CNIC / registration supplied only in
onboarding (after the trial already started at registration) cannot
retroactively refuse that trial — the check bites at registration and at
any later `POST /api/billing/trial/start` attempt. `POST
/api/billing/trial/start` now passes the tenant's stored contact phone,
CNIC and registration as signals (best-effort if migration 005 is not
applied yet). The CNIC / registration queries are guarded so a DB without
migration 005 does not break trial start — apply migration 005 for full
enforcement.

---

## d. Period discounts

**Current state (verified 2026-12-06):** discounts are **0 for every
period** in `code/backend/src/services/billing.js`
(`PERIOD_DISCOUNTS = { monthly: 0, quarterly: 0, half_yearly: 0, annual: 0 }`)
and in `04-subscription-billing.md` §1. Amounts are straight multiples:
monthly 1×, quarterly 3×, half-yearly 6×, annual 12× the monthly price
(e.g. Starter annual = PKR 11,988; Growth quarterly = PKR 5,997).
No discount has been approved.

**DECIDED 2026-12-06 — user: "No discount".** All period discounts stay
**0** (final). Amounts are straight multiples: monthly 1×, quarterly 3×,
half-yearly 6×, annual 12× the monthly price (e.g. Starter annual =
PKR 11,988; Growth quarterly = PKR 5,997). `PERIOD_DISCOUNTS` in
`code/backend/src/services/billing.js` is `{ monthly: 0, quarterly: 0,
half_yearly: 0, annual: 0 }` and the frontend Billing page states
"No discount".

---

## e. Brand name

**DECIDED 2026-12-06 — user: "AiSuite from Erpsuite".** Display brand is
**AiSuite**, from Erpsuite. Applied consistently: frontend landing page,
sidebar, welcome strings (`AiSuite`), `index.html` title, frontend README,
project README, GOAL.md, and this file. The subdomain stays
**aiagent.erpsuite.store** and the webhook stays
`https://aiagent.erpsuite.store/api/whatsapp/webhook`. The Meta app name
("erpsuite") and the erpsuite.store main site are unchanged.

---

## f. Other user-blocked items

### Hostinger access — NOT RECEIVED
No Hostinger access has been given yet. Node.js version, MySQL version,
Cron minimum interval, env-var method, SSL, and file permissions are all
UNVERIFIED (see file 03). Nothing can be deployed or live-tested until the
user provides access. **Question:** when will Hostinger access be provided,
and by which method (login / collaborator / hPanel)?

### Meta production steps — NOT STARTED
The Meta test number is done (App "erpsuite", App ID `1419527270258251`,
test WABA `1125014660368469`, test number +1 (555) 194-5793 — see file 08).
These production steps have **not started** and need the user's business
documents and a real phone number:
- Business Verification (business documents required)
- App Review (`whatsapp_business_messaging`, `whatsapp_business_management`)
- Advanced Access for those permissions
- Tech Provider status
- Embedded Signup
- Real phone number registration (a real business number, not the test number)

**Question:** will the user provide the business documents and the real
phone number for these steps, and when?

### Gemini API key — ALREADY CREATED, no action
A Gemini API key was already created 2026-12-06 (Google Cloud project
"erpsuite", Project ID `gen-lang-client-0891011822`, Free tier, billing NOT
enabled). The key itself is not stored in chat or code. **No action needed
from the user** except that at deployment time the key is stored as the
`GEMINI_API_KEY` env var in Hostinger — never in the repo. (Note:
`06-security-implementation.md` §10 still says "Gemini API key NOT
created" — that line is out of date; the key now exists.)

### Business email confirmation — COMPLETED (with one caveat), 2026-12-06
- Meta's "Confirm your business email" link sent ~04:47 PKT was opened and
  accepted ~05:06–05:10 PKT (browser task): it redirected to Business
  Settings with no error, no pending email-confirmation task, no alert, and
  `erpsuite98@gmail.com` is listed as the business contact, with
  notifications set to that address. To-dos showed "You've completely
  caught up".
- Caveat: Meta showed **no literal "email confirmed" banner or badge**, so
  there is no screenshot-able confirmation label — the evidence is the clean
  redirect plus the absence of any pending task/alert. Business Verification
  is a separate step and still shows "Unverified" (not started).
- GOAL.md and file 08 have been updated to record this; no user action
  remains on email confirmation.

---

## Remaining placeholders (found by TODO sweep, 2026-12-06)

Sweep covered the whole workspace excluding `_archived-duplicates` and
`node_modules`, for `TODO / FIXME / XXX / TO_CHECK / TBD` and for any UI
text rendering a cap as "unlimited". Results:

1. **`files/02-database-schema.sql` lines 32–33 — FIXED 2026-12-06:** the
   comment said `NULL = unlimited`; it now says "NULL = NOT YET CONFIGURED,
   never 'unlimited'". (This also resolves item 2 below.)
2. **`files/07-dedup-report.md` line 78 — now true:** its claim that the
   schema comment was changed to "NOT YET CONFIGURED" now matches
   `files/02-database-schema.sql` as well as the migration file.
3. **Meta free service-message allowance — TO CHECK:** `META_FREE_SERVICE_ALLOWANCE`
   is `null` in the billing code (`04-subscription-billing.md` §5) until
   verified against current Meta pricing. The transparency payload reports
   `meta_free_allowance_status: "TO_CHECK_META_PRICING"`. **Question for the
   user / deploy step:** verify the current Meta free-allowance figure at
   launch time; do not hard-code a guessed number. (Secondary sources checked
   2026-12-06 suggest 1,000 free service messages/number/month, then
   $0.0150/msg in Pakistan, effective 1 Oct 2026 — see
   `files/10-verification-2026-12-06.md`; Meta's own pricing page returned
   403, so this is NOT primary-verified.)
4. **Frontend plan feature strings — DONE 2026-12-06:** `code/frontend/src/api/types.ts`
   now renders the real caps (Trial "100 AI messages / 7 days", "50
   conversations / 7 days"; Starter "500 AI messages / month", "300
   conversations / month"; Growth "2,000 / 1,000"; Business "5,000 /
   3,000"). No cap is rendered as "unlimited".
5. **No other TODO / FIXME / XXX / TBD hits** in live code or docs outside
   the items already listed in this file. The `TODO` in
   `04-subscription-billing.md` §2 (duplicate-trial rule) is now DECIDED
   (§c above); the brand TBD in file 03 is now DECIDED (§e above).

---

## Decision log

| Date | Decision | Decided by |
|---|---|---|
| 2026-12-06 | This file created; all items OPEN | — |
| 2026-12-06 | Per-plan caps APPROVED as proposed (trial 100/50, starter 500/300, growth 2000/1000, business 5000/3000) | User |
| 2026-12-06 | Manual payments: JazzCash 03006873829, UBL 0312319224005; EasyPaisa NOT offered | User |
| 2026-12-06 | Account title DECIDED: "Shawaiz Ali" (both methods) | User |
| 2026-12-06 | Period discounts: NONE, all 0 | User |
| 2026-12-06 | Brand: "AiSuite from Erpsuite" (display AiSuite) | User |
| 2026-12-06 | Duplicate-trial rule: REFUSE a second trial — same phone, CNIC, or business registration alone hard-blocks | User |
