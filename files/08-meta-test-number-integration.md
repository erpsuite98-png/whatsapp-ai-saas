# 08 — Meta Test Number Integration (2026-12-06)

## Verified Meta facts (do not invent others)

- Meta App "erpsuite", App ID `1419527270258251`, Type Business, Development mode, WhatsApp product added.
- Business portfolio "Erpsuite", business ID `1164845869271348`, email `erpsuite98@gmail.com`.
- Step 1 "Claim a WhatsApp test number" — **Completed**.
- Test WABA ID: `1125014660368469`
- Test phone number ID: `1530930656766890`
- Test phone number: `+1 (555) 194-5793`
- Webhook URL: `https://aiagent.erpsuite.store/api/whatsapp/webhook`
- Graph API: **v27.0** — latest in Meta's changelog, released 4 Nov 2026.
  Source: Meta Graph API changelog as reported 3 Dec 2026 (secondary reports
  citing Meta; Meta's own changelog page returned 403 to a direct fetch on
  2026-12-06, so re-confirm at deploy time). v27.0 lists no WhatsApp changes.
  **v21.0 is removed 21 Jan 2027** — the old v21.0 default in this repo has
  been replaced everywhere it was the default. Do not use v21.0.

## Token handling — read this first

A temporary access token was generated via Facebook Login for Business
(scopes `whatsapp_business_management` and `whatsapp_business_messaging`).
**Its value was never shared and is NOT in this repo — do not invent one,
do not paste a fake one.** Copy it from the Meta App dashboard into the
Hostinger env var `WHATSAPP_ACCESS_TOKEN` only. It is **temporary, not for
production**. Per-tenant tokens are stored encrypted
(`whatsapp_accounts.access_token_enc`, AES-256-GCM) — never in plain text,
never in code, never in git.

## Wiring (what changed in this commit)

- `code/backend/src/config/env.js` — `meta` now exposes `appId`
  (`1419527270258251`), `wabaId` (`1125014660368469`), `phoneNumberId`
  (`1530930656766890`), `testPhoneNumber` (`+1 (555) 194-5793`),
  `businessPortfolioId` (`1164845869271348`), `webhookUrl`, and
  `graphApiVersion` default `v27.0`. Test IDs are identifiers, not secrets,
  so they are safe defaults; override via env for a production WABA.
  The access token is env-only and defaults to empty.
- `code/backend/.env.example` — same test IDs, `v27.0`, webhook URL, and a
  `CHANGE_ME_TEMPORARY_TOKEN_FROM_META_DASHBOARD` placeholder for the token.
- `code/backend/src/services/embeddedSignup.js` — status now reports the
  claimed test number (`testNumberClaimed: true`) and the remaining blockers.
- `code/backend/src/services/whatsappClient.js` — version comment updated
  to v27.0; send path unchanged (`POST
  https://graph.facebook.com/v27.0/{phone_number_id}/messages`).
- `code/backend/tests/integration.test.js` — new mocked end-to-end suite
  (see below). `code/backend/tests/whatsapp.test.js` — Embedded Signup
  assertions updated to the verified test IDs.
- Docs: `files/01-architecture-and-phase0-plan.md` §5.3 and
  `files/05-hostinger-deployment-checklist.md` env table updated v21.0 → v27.0.

## What was tested — mocked, NOT live

No live call to Meta was made: there is no token in this repo to call with.
`tests/integration.test.js` (mocked fetch + fake in-memory DB):

1. Config wiring — test IDs, webhook URL, v27.0, empty access token.
2. Webhook GET verification — correct verify token returns the challenge,
   wrong token returns 403.
3. Webhook POST — valid HMAC-SHA256 signature + test-ID payload returns 200
   immediately, message is stored and enqueued; re-delivery of the same
   `wamid` is deduplicated (no second job); bad signature returns 401.
4. Parser — test-ID payload parses to a message routed by
   `phone_number_id` `1530930656766890`; status callbacks parse.
5. Outbound send (mocked Graph) — posts to
   `https://graph.facebook.com/v27.0/1530930656766890/messages` with
   `Bearer TEST_TOKEN_PLACEHOLDER`, correct body; 429 is retryable, 400 is not.
6. Status tracking — `delivered` updates the message and counts usage;
   regressions are ignored.
7. Queue worker — FAQ answers "Atta 10kg ki price kya hai?" from the fake
   tenant DB (PKR 1,200) and sends it once via the mocked Graph client.
8. Human handover — `aiPaused` returns engine `human`, reply `''`.
9. AI router — Gemini fallback via mocked fetch (no live Gemini call);
   429 quota-exhaustion falls back to human handover.

Full suite: backend `npm test` and frontend `npm run build` — see the
commit / handoff report for exact counts.

## Outstanding — user actions / production (NOT started)

- **Business email confirmation** — COMPLETED 2026-12-06 ~05:06–05:10 PKT:
  the link sent to `erpsuite98@gmail.com` was opened and accepted — Meta
  redirected to Business Settings with no error, no pending
  email-confirmation task, and the email is listed as the business contact.
  Caveat: Meta showed no literal "email confirmed" banner/badge. Business
  Verification is separate and still "Unverified" (not started).
- **Temporary token** — copy from the Meta App dashboard into Hostinger
  env (`WHATSAPP_ACCESS_TOKEN`) at deploy time. It expires; a production
  system-user token is a separate step.
- Step 2 Production setup, Step 3 Business verification, App Review
  (`whatsapp_business_messaging`, `whatsapp_business_management`),
  Advanced Access, Tech Provider status, Embedded Signup, and real phone
  number registration — **none started**. Ordinary developer test access
  does not automatically authorise commercial onboarding of other businesses.
- **Live end-to-end test still owed**: once Hostinger is deployed with the
  real temporary token, send a real message to +1 (555) 194-5793, confirm
  the webhook receives it, the AI replies, and the status callbacks arrive.
  That test cannot run from this workspace (no Hostinger access, no token).
