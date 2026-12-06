# 04 — Subscription & Billing
## WhatsApp AI Assistant SaaS — aiagent.erpsuite.store
**Date:** 2026-12-06 | **Status:** Implemented, unit-tested. No live deployment, no gateway. Receiving accounts are the user's real accounts (see §4).

Code: `code/backend/src/billing/` — `types.ts`, `plans.ts`, `trial.ts`,
`subscriptionService.ts`, `payments.ts`, `usage.ts`, `admin.ts`, `routes.ts`, `index.ts`
Tests: `code/backend/src/billing/__tests__/billing.test.ts`
(fakes the DB — no live MySQL needed)
Run: `cd code/backend && node --experimental-strip-types --test src/billing/__tests__/billing.test.ts`
Schema tables used: `plans`, `subscriptions`, `subscription_events`, `payments`,
`whatsapp_usage`, `ai_usage`, `audit_logs` (see `02-database-schema.sql`).

## 1. Plans (seeded — DB is the source of truth at runtime)

| Plan | Price | Trial |
|---|---|---|
| Free Trial | PKR 0 | 7 days, 1 business / 1 WhatsApp / 1 AI agent, 100 AI messages / 50 conversations (trial period) |
| Starter | PKR 999 / month | 500 AI messages / month, 300 conversations / month |
| Growth | PKR 1,999 / month | 2,000 AI messages / month, 1,000 conversations / month |
| Business | PKR 3,999 / month | 5,000 AI messages / month, 3,000 conversations / month |

Caps are FINAL, approved by the user 2026-12-06 (see `09-pending-decisions.md` §a).

Prices are configurable from the Admin Panel (`PUT /api/admin/billing/plans/:slug`).
A price change applies to **new** subscriptions / renewals only — it never rewrites
an already-paid period. Period discounts are all **0** — user decided "No discount" on 2026-12-06 (final). Amounts: monthly = 1×, quarterly = 3×, half-yearly = 6×, annual = 12×
monthly price (e.g. Starter annual = PKR 11,988). Month-end is clamped
(31 Jan + 1 month = 28 Feb).

## 2. Trial — once per business

`startTrial()` enforces, in order:
1. **Hard block** — this tenant's subscription already has `trial_used = 1`.
2. **Hard block** — the owner's email already used a trial on another tenant.
3. **Hard block (DECIDED 2026-12-06: "Refuse krni h")** — the same WhatsApp /
   business phone, the same owner CNIC (`tenants.owner_cnic`), or the same
   business registration (`tenants.business_registration`) used a trial on
   another tenant. Each identifier alone is enough to refuse.
4. **Admin review only** — same business name used a trial elsewhere: the
   trial is *not* auto-started; `requiresAdminReview: true`. A name alone
   does not refuse a trial. Same device / IP is not checked at all.

CNIC and business registration are optional fields at registration and in
onboarding step 2 (migration 005); they are only checked when supplied.

Trial expiry: status → `expired`, AI automation **pauses** (`isAutomationAllowed()`
is the single gate the WhatsApp worker / AI engine must call). **History is
preserved** — expiry never deletes conversations, messages, customers or products.

## 3. Paid lifecycle

- **Manual payment → admin approval → activation.** Approving a payment is the
  *only* path that activates a paid subscription (`approvePayment()` runs in a
  transaction: payment → approved, subscription → `active`, events + audit).
  If the same plan's period is still running, the new period **extends** it;
  otherwise a fresh period starts now.
- **Upgrade:** immediate, new period starts now (after the manual payment is approved).
- **Downgrade:** takes effect at the **end of the current paid period** — the
  owner keeps what they already paid for. The intent is recorded as a
  `downgrade_scheduled` subscription event and applied by the expiry cron.
- **Expiry cron:** `expireSubscriptions()` (Hostinger Cron, e.g. hourly) expires
  trials / paid periods past `ends_at`, logs `trial_expired` / `expired`, and
  applies any scheduled downgrade. It never deletes tenant data.
- Every change is logged in `subscription_events` + `audit_logs`.

## 4. Manual payments (Phase 1 — no gateway, no cards)

Flow: owner picks plan + period → system shows amount + instructions →
owner pays **outside the app** (JazzCash / UBL bank transfer) →
owner submits method + transaction reference + sender name + proof →
admin approves or rejects (with reason) in Super Admin.

- **Never store card details.** Any request containing card fields
  (`card_number`, `cvv`, `expiry`, …) is rejected with
  `CARD_DETAILS_REJECTED` and nothing is stored (tested).
- **Receiving details (DECIDED 2026-12-06):** `getPaymentInstructions()`
  returns JazzCash 03006873829 and UBL bank transfer 0312319224005, both
  account title "Shawaiz Ali" (see `09-pending-decisions.md` §b).
  EasyPaisa is NOT offered.

## 5. Per-WhatsApp-number usage tracking

Recorded per `whatsapp_accounts` row, per day (`whatsapp_usage` /
`ai_usage`, upserted by date):
free / delivered service messages, marketing, utility, authentication
messages; FAQ vs Gemini requests, tokens in/out, fallbacks, quota-exhausted
events. Message counts are derived from `messages` (inbound/outbound,
AI vs human replies).

`getBillingTransparency()` powers the owner-dashboard billing screen:
period totals by message category, AI usage, and plan caps. It states
explicitly that **Meta charges the tenant's own WABA, not the SaaS owner**,
and it computes **no PKR cost estimate** for Meta messages.

> **TO CHECK — do not hard-code:** Meta's current free service-message
> allowance is `null` in `usage.ts` (`META_FREE_SERVICE_ALLOWANCE`) until
> verified against current Meta pricing. The transparency payload reports
> `meta_free_allowance_status: "TO_CHECK_META_PRICING"` until then.

## 6. Admin endpoints (Super Admin, role-gated)

| Endpoint | Purpose |
|---|---|
| `GET /api/admin/billing/payments/pending` | Manual-payment approval queue |
| `POST /api/admin/billing/payments/:id/approve` | Approve → activates subscription |
| `POST /api/admin/billing/payments/:id/reject` | Reject (reason required) |
| `GET /api/admin/billing/subscriptions` | Trial / paid / expired overview + counts |
| `GET /api/admin/billing/revenue` | Revenue from **approved** payments only |
| `PUT /api/admin/billing/plans/:slug` | Configurable price / caps (trial price must stay PKR 0) |

Owner endpoints: `GET /api/billing/plans`, `GET /api/billing/subscription`,
`POST /api/billing/trial/start`, `GET /api/billing/payment-instructions`,
`POST /api/billing/payments`, `GET /api/billing/payments`,
`POST /api/billing/subscription/change-plan`, `GET /api/billing/transparency`.
Tenant is always taken from the JWT by `requireTenant` — never from a
client-supplied `tenant_id`.

## 7. Integration note — read before wiring this in

This module is written in **TypeScript** (`src/billing/*.ts`, run with
Node's type-stripping: `node --experimental-strip-types …`).
The rest of the backend currently being built in parallel is **JavaScript
(CommonJS)** — `src/services/subscriptionService.js` and
`src/routes/subscriptions.js` already cover a thinner slice of the same
lifecycle (trial start by `trial_used` only, expiry, plans list, payment
submission). This TS module is the fuller implementation per the billing
spec (email-level duplicate-trial block, admin-review signals, server-side
pricing, upgrade/downgrade, per-number usage, transparency, admin approval
endpoints). The coordinator must pick **one** canonical implementation
before launch — either transpile this module into the JS app, or port its
extra logic into the JS services. Do **not** run both side by side: they
would both write `subscriptions` / `payments` and could double-activate.

One defect flagged in the JS route (not fixed here — it is outside this
module's scope): `src/routes/subscriptions.js` accepts a client-supplied
`amountPkr` for a payment. Amounts must be computed server-side from the
plan + period (`calculatePeriodAmount()` in this module), never trusted
from the request body.

## 8. Blocked / not yet decided (do not launch without these)

1. **Per-plan AI / conversation caps** — `ai_messages_per_month` and
   `conversations_per_month` are NULL in the seed. The UI must not render
   NULL as "unlimited". Exact numbers needed from the user.
2. **Manual-payment receiving details** — DECIDED 2026-12-06: JazzCash 03006873829 / UBL 0312319224005, account title Shawaiz Ali; EasyPaisa not offered.
   numbers and account-holder name not yet provided by the user.
3. **Duplicate-trial matching rules** — see §2 TODO.
4. **Meta free allowance + current pricing** — see §5 TO CHECK.
5. **Period discounts** — all 0 until the user approves one.
6. Live verification still pending: Hostinger Node/MySQL check, Meta test
   number, Gemini key stored as `GEMINI_API_KEY` env var (never in code).
