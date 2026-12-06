# Goal — WhatsApp AI Assistant Multi-Tenant SaaS

**Product:** AiSuite from Erpsuite — WhatsApp AI Assistant for Pakistani businesses (display brand **AiSuite**, from Erpsuite)
**Subdomain:** https://aiagent.erpsuite.store (SaaS lives here only)
**Main site:** https://erpsuite.store — DO NOT TOUCH

## Final decisions (do not change without user approval)

- Official Meta WhatsApp Cloud API only. No unofficial automation, no Twilio.
- Hosting: existing Hostinger Business hosting. Zero extra infrastructure budget.
- Stack: React + TypeScript frontend, Node.js + Express backend, Hostinger MySQL.
- AI: Google Gemini Free Tier where appropriate + custom MySQL-backed FAQ engine.
  Urdu / Roman Urdu / English. Do not transmit sensitive customer data to Gemini by default.
  Never invent prices / availability / policies.
- Business model: 7-day free trial, then Starter PKR 999/month, Growth PKR 1,999/month,
  Business PKR 3,999/month — configurable from Admin Panel.
  Monthly / 3-month / 6-month / annual. Manual payment verification first.
  Never store card details.
- Per-plan caps (FINAL, user-approved 2026-12-06): Trial 100 AI msgs / 50
  conversations (7 days); Starter 500 / 300; Growth 2,000 / 1,000; Business
  5,000 / 3,000 per month. Period discounts: NONE (all 0).
- Manual payments: JazzCash 03006873829 and UBL bank transfer 0312319224005,
  account title Shawaiz Ali. EasyPaisa NOT offered.
- Duplicate-trial rule (DECIDED 2026-12-06): a second trial MUST be refused —
  same phone, CNIC, or business registration alone hard-blocks a trial.
- Target: Pakistani non-technical shop owners. 14-step onboarding wizard.
- Architecture: multi-tenant, strict tenant isolation. Webhook + database-backed queue
  + Hostinger Cron Jobs. Do NOT assume Docker, Redis, persistent workers or inbound WebSockets.

## Status

- 2026-12-06: Phase 0 preparation started. No credentials received yet.
  No live Hostinger / Meta deployment done. No Meta approvals invented.
- 2026-12-06 ~04:45 PKT: Meta test number created — business portfolio
  "Erpsuite" (business ID 1164845869271348), test WABA ID 1125014660368469,
  test phone number ID 1530930656766890, test number +1 (555) 194-5793.
  Business email confirmed ~05:06–05:10 PKT (link accepted, no pending
  task; no literal "email confirmed" banner shown). Business Verification
  still "Unverified" (separate step, not started).
  No temporary access token generated. No Business Verification / App
  Review / Advanced Access / Tech Provider / Embedded Signup started.
- 2026-12-06: remaining pending items completed (code + docs): cap
  enforcement (`checkAiCap`/`checkConversationCap`, calendar-month window,
  wired into router/worker), tenant contact-phone field (migration 003),
  `refresh_tokens` revocation (migration 002 + auth code), per-account
  failed-login lockout, proposed caps + pending-decisions doc
  (`files/09-pending-decisions.md`), QA plan marked (25/91 PASS local,
  66 still need live Hostinger/Meta or manual checks),
  external verification (`files/10-verification-2026-12-06.md`).
  Final decisions applied 2026-12-06 (caps, payments incl. account title,
  no discounts, brand AiSuite, duplicate-trial refusal) — see files/09 and
  the 2026-12-06 status entry below.
- 2026-12-06: final user decisions applied and pushed to GitHub: caps set in
  the seed (migration 004), payment receiving details in billing.js
  (JazzCash / UBL, title Shawaiz Ali), discounts confirmed 0, brand AiSuite
  from Erpsuite (frontend + docs), duplicate-trial refusal hard-blocked on
  phone / CNIC / business registration (migration 005 + billing.js).
  Still blocked on the USER: Hostinger access, production Meta steps,
  live WhatsApp test — see files/09.
- Phase 0 files:
  - `files/01-architecture-and-phase0-plan.md`
  - `files/02-database-schema.sql`
  - `files/03-phase0-hostinger-checklist.md`

## Blocked / unverified (TO CHECK once access is given)

- Hostinger Node.js version, MySQL access, Cron Jobs, SSL, file permissions, resource limits
- Subdomain aiagent.erpsuite.store DNS / SSL status
- Meta Business Manager / Developer App / WABA / phone number status
- Gemini API key / Free Tier model and quota
- Tech Provider status, Business Verification, App Review, Advanced Access, Embedded Signup

## Next step

User said: "Version tum khud dekh lyna hostinger ka access main tumhy dy dyta hu"
— i.e. user will provide Hostinger access; coordinator to check the version / environment
itself once access is provided. Do not proceed to live deployment until that check is done
and the Phase 0 checklist is completed.
