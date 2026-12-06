# 09 — Pending Decisions (what the user must decide)
## WhatsApp AI Assistant SaaS — aiagent.erpsuite.store

**Date:** 2026-12-06
**Status:** OPEN — nothing in this file is decided until the user answers.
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
- The frontend does NOT render any cap as "unlimited" (verified 2026-12-06:
  `code/frontend/src/pages/Billing.tsx` shows only vague feature strings —
  "Limited AI usage", "More AI usage", "Highest AI usage" — and
  `code/frontend/src/pages/Dashboard.tsx` shows usage counts only). Once caps
  are approved, those feature strings should be replaced with the real
  numbers; that is a small frontend wording change, not yet done.

### PROPOSED ONLY — needs user approval, do not treat as final

| Plan | Price / month | AI messages / month | Conversations / month |
|---|---|---|---|
| Free Trial (7 days) | PKR 0 | 100 | 50 |
| Starter | PKR 999 | 500 | 300 |
| Growth | PKR 1,999 | 2,000 | 1,000 |
| Business | PKR 3,999 | 5,000 | 3,000 |

These are a **starting proposal only**, scaled to the price tiers. The user
may change any number, including setting different numbers per plan or
different ratios. The trial caps apply to the 7-day trial period (not a
full month).

**Exact question for the user:** Do you approve the caps in the table above
exactly as written, or which numbers do you want changed (state the new
number per plan)?

**What happens after approval:** the approved numbers are set in the `plans`
table (admin endpoint or seed update) and the enforcement check — already
written and wired (see above) — starts blocking Gemini replies over the cap
with a human handover, and QA test BIL-04 is run.

---

## b. Manual-payment receiving details

**Current state (verified 2026-12-06):** placeholders only, in code and docs.
`getPaymentInstructions()` in `code/backend/src/services/billing.js`
returns `TO BE PROVIDED BY THE BUSINESS OWNER — DO NOT PAY UNTIL SHOWN`
for every method. **No account numbers have been invented, anywhere.**
Paid subscriptions cannot be sold until real receiving details exist,
because owners would have nowhere to pay.

**Exact checklist — the user must supply all of the following for each
method they want to offer:**

| Method | Needed |
|---|---|
| JazzCash | Account number + account-holder name |
| EasyPaisa | Account number + account-holder name |
| Bank transfer | Bank name + account title + IBAN / account number |

**Exact questions for the user:**
1. Which of the three methods do you want to offer — JazzCash, EasyPaisa,
   bank transfer, or a subset?
2. For each method you offer, what is the account number (and IBAN, for
   bank) and the exact account-holder / account-title name as it appears
   on the account?

**Rule:** the supplied details go into Hostinger env vars / admin
configuration at deployment time. They must never be committed to the repo
in a form that ends up in git history — the values in code today are
placeholders and stay placeholders until deployment.

---

## c. Duplicate-trial rules

**Current behaviour (verified in `code/backend/src/services/billing.js`,
`checkTrialEligibility()` + `startTrial()`, and covered by local tests
2026-12-06 — see QA plan local run):**

1. **Hard block** — this tenant's subscription already has `trial_used = 1`.
   No second trial, ever, for that tenant.
2. **Hard block** — the owner's email already used a trial on another
   tenant. No second trial for that email.
3. **Admin review only (NOT auto-blocked)** — the same WhatsApp display
   phone or the same business name used a trial on another tenant. The trial
   is not auto-started; it returns `requiresAdminReview: true` and a human
   admin must review it before the trial can start.

So today: same phone or same business name alone does **not** refuse a
second trial — it only flags it for review. Same email alone **does**
refuse it.

**Exact question for the user:** Is the same WhatsApp phone number alone
enough to refuse a second trial? Is the same CNIC / business registration
alone enough? Answer yes/no for each identifier, and say which identifiers
(in which combination) should hard-block a second trial:
- Same WhatsApp phone number alone → refuse? (yes / no)
- Same CNIC number alone → refuse? (yes / no)
- Same business registration / NTN alone → refuse? (yes / no)
- Same business name alone → refuse? (yes / no — currently review-only)
- Same device / IP alone → refuse? (yes / no — currently not checked at all)

**Note:** if CNIC / registration is to be checked, the registration /
onboarding flow must collect it first — it is not collected today. Until
the user decides, the soft signals stay review-only; the rule must not be
silently tightened or loosened.

---

## d. Period discounts

**Current state (verified 2026-12-06):** discounts are **0 for every
period** in `code/backend/src/services/billing.js`
(`PERIOD_DISCOUNTS = { monthly: 0, quarterly: 0, half_yearly: 0, annual: 0 }`)
and in `04-subscription-billing.md` §1. Amounts are straight multiples:
monthly 1×, quarterly 3×, half-yearly 6×, annual 12× the monthly price
(e.g. Starter annual = PKR 11,988; Growth quarterly = PKR 5,997).
No discount has been approved.

**Exact question for the user:** Do you want any discount percentage for
longer periods, or keep all discounts at 0? If yes, state the % for each
period: quarterly ___%, half-yearly ___%, annual ___% (monthly stays 0%).

---

## e. Brand name

**Current state:** the working name is **"erpsuite"** and the subdomain is
**aiagent.erpsuite.store**. That name is provisional — it was carried over
from the user's existing ERP business (erpsuite.store) and has never been
confirmed as the SaaS display brand. `files/03-phase0-hostinger-checklist.md`
line 124 still lists the display name as TBD.

**Exact question for the user:** Do you want to keep **"erpsuite"** as the
SaaS display brand name (shown on the landing page, dashboard, and
customer-facing messages), or a different name? If different, state the
exact display name.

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
4. **Frontend plan feature strings — vague, not wrong:** `Billing.tsx`
   renders "Limited AI usage" (Trial), "More AI usage" / "More conversations"
   (Growth), "Highest AI usage" (Business) from `code/frontend/src/api/types.ts`
   lines 6–11. These are not numeric caps and do not say "unlimited", so no
   fix is required now. Once the user approves caps (§a above), replace
   these strings with the real numbers (e.g. "500 AI messages / month").
   No frontend file was edited in this pass.
5. **No other TODO / FIXME / XXX / TBD hits** in live code or docs outside
   the items already listed in this file. The remaining `TODO` in
   `04-subscription-billing.md` §2 is the duplicate-trial rule (§c above);
   the brand TBD in file 03 is §e above.

---

## Decision log

| Date | Decision | Decided by |
|---|---|---|
| 2026-12-06 | This file created; all items OPEN | — |
| | | |
