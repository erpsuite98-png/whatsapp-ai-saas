# 03 — Phase 0 Hostinger Checklist
## WhatsApp AI Assistant — aiagent.erpsuite.store

**Purpose:** exact steps to run once Hostinger access is provided.
**Status:** 2026-12-06 — access NOT yet received. Nothing below is verified.
User said Hostinger access will be provided and the version is to be checked by the agent.
Do not deploy anything live until every item has a recorded result.

---

## A. Access received — record first

- [ ] Access method received: hPanel login / FTP / SSH / other: _______________
- [ ] Date/time access received: _______________
- [ ] Who provided it: user (Hostinger Business hosting, existing account)
- [ ] Confirm: main site erpsuite.store will NOT be touched — work only on
      subdomain aiagent.erpsuite.store

## B. Node.js — the decisive check

- [ ] Is Node.js available on this Hostinger Business plan? Yes / No
- [ ] Node.js version: `node -v` → _______________
- [ ] npm version: `npm -v` → _______________
- [ ] How are Node apps run here? (hPanel Node.js selector / app setup / startup file / port)
- [ ] Can a Node app listen on a port and stay up, or is it request-triggered only?
- [ ] If Node is unavailable / too old (< 18): STOP — record result, do NOT deploy.
      Fallback to discuss with user: PHP thin webhook receiver writing to the
      same MySQL queue (see architecture doc §2). Do not choose silently.

## C. Subdomain aiagent.erpsuite.store

- [ ] Subdomain exists in hPanel? Yes / No — if no, create it (document root: _______________)
- [ ] DNS resolves: `dig aiagent.erpsuite.store` / `nslookup` → _______________
- [ ] SSL certificate active and https://aiagent.erpsuite.store reachable? Yes / No
- [ ] SSL type: free Hostinger SSL / Let's Encrypt / other: _______________
- [ ] Document root / app root path on server: _______________

## D. MySQL

- [ ] MySQL version: _______________
- [ ] Database created for this project: name _______________
- [ ] DB user created (least privilege, not root): _______________
- [ ] Connectivity test from the app server: OK / Failed (record error)
- [ ] Max connections / limits noted: _______________
- [ ] Run `files/02-database-schema.sql` in a TEST database first — record result.
      Do NOT run it on any existing production database.

## E. Environment variables & secrets

- [ ] How are env vars set on this hosting? (hPanel UI / .env file in app root / other)
- [ ] Confirm `.env` will NOT be committed to any repo and is outside the public web root.
- [ ] Placeholders prepared (no real values yet):
      DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, JWT_SECRET, ENCRYPTION_KEY,
      META_APP_ID, META_APP_SECRET, META_VERIFY_TOKEN, GEMINI_API_KEY

## F. Cron Jobs

- [ ] Cron Jobs available on this plan? Yes / No
- [ ] Minimum interval allowed: _______________ minutes
- [ ] Queue-worker invocation method: URL (curl) / CLI (`node .../processQueue.js`)
- [ ] Cron entries to create (after deployment, not now):
      - Queue worker every 1–5 min
      - Token-expiry check daily
      - Trial/subscription-expiry check daily
      - Daily MySQL backup

## G. Webhook reachability

- [ ] Public HTTPS POST to https://aiagent.erpsuite.store/api/whatsapp/webhook
      reachable from the internet? (test with curl from outside, record status code)
- [ ] GET verification returns the challenge only with the correct verify token?
- [ ] Wrong token → 403? Wrong signature → 401? (record results)

## H. File permissions & storage

- [ ] Writable directories identified (uploads / logs): _______________
- [ ] Uploads stored OUTSIDE the public web root? Yes / No
- [ ] Disk quota / free space: _______________
- [ ] Backup / restore options in hPanel noted: _______________

## I. Resource limits

- [ ] Memory / CPU / process limits noted: _______________
- [ ] Any limit that would break the DB-backed queue worker? Yes / No (details)

## J. PHP version (only if the §B fallback is needed)

- [ ] PHP version: _______________ (record only; no decision until §B is known)

---

## Decisions still BLOCKED — without Meta / Gemini

These cannot be completed in Phase 0. Do not invent them.

### Meta — user does NOT have a Meta Developer or Business Manager account yet (2026-12-06)
These will need to be created from scratch. Blocked until then:

- [ ] Create Meta Developer account + Meta Business Manager account
- [ ] Create Meta Developer App (type: Business)
- [ ] Add WhatsApp product to the app
- [ ] Business Verification — status: NOT STARTED
- [ ] App Review for `whatsapp_business_messaging` / `whatsapp_business_management` — NOT STARTED
- [ ] Advanced Access — NOT STARTED
- [ ] Tech Provider status — research whether required for onboarding other businesses; NOT STARTED
- [ ] Embedded Signup flow — implement only after the above; NOT STARTED
- [ ] Test WABA + test phone number — NOT CREATED
- [ ] System user + token management — NOT SET UP
- [ ] Webhook URL + verify token registered in Meta App — NOT DONE

### Gemini — user does NOT have a Gemini API key yet (2026-12-06)

- [ ] Create Google AI Studio / Gemini API key (user's Google account)
- [ ] Confirm eligible Free Tier model name at that time (do not hard-code a model now)
- [ ] Record free-tier quota / rate limits; set per-tenant caps in the code
- [ ] Confirm data policy; record the privacy disclosure wording for onboarding

### User decisions — DECIDED 2026-12-06 (see files/09-pending-decisions.md)

- [x] Exact per-plan AI-message and conversation caps: Trial 100/50, Starter 500/300, Growth 2,000/1,000, Business 5,000/3,000
- [x] Payment receiving details: JazzCash 03006873829 / UBL 0312319224005, account title Shawaiz Ali; EasyPaisa NOT offered; no period discounts
- [x] Duplicate-trial rule: REFUSE a second trial — same phone, CNIC, or business registration alone hard-blocks
- [x] Brand name: AiSuite from Erpsuite (display brand AiSuite); subdomain aiagent.erpsuite.store unchanged

---

## Sign-off

Phase 0 is complete only when sections B–I all have recorded results and the
architecture document is updated with the real Node.js / MySQL versions.
Do not start Phase 1 deployment until then.
