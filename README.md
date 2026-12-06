# AiSuite from Erpsuite — WhatsApp AI Assistant, Multi-Tenant SaaS

**AiSuite from Erpsuite** — WhatsApp AI Assistant for Pakistani businesses, at **https://aiagent.erpsuite.store**.

- **Official Meta WhatsApp Cloud API only** — no unofficial automation, no Twilio.
- **AI:** Google Gemini Free Tier + custom MySQL-backed FAQ engine. Urdu / Roman Urdu / English.
- **Business model:** 7-day free trial, then Starter PKR 999/month, Growth PKR 1,999/month, Business PKR 3,999/month (configurable from the Admin Panel). Per-plan caps (FINAL 2026-12-06): Trial 100 AI msgs / 50 conversations; Starter 500 / 300; Growth 2,000 / 1,000; Business 5,000 / 3,000 per month. No period discounts. Manual payment verification first (JazzCash 03006873829 / UBL 0312319224005, account title Shawaiz Ali); card details are never stored.
- **Hosting:** Hostinger Business hosting, Hostinger MySQL. Zero extra infrastructure budget. Webhook + database-backed queue + Cron Jobs; no Docker, Redis, persistent workers or inbound WebSockets assumed.
- **Stack:** React + TypeScript frontend, Node.js + Express backend (CommonJS, no build step), MySQL.

## Structure

- `code/backend/` — Express API, WhatsApp webhook, AI engines (FAQ + Gemini), billing, queue worker, tests (`npm test`)
- `code/frontend/` — React + TypeScript SPA: 14-step onboarding wizard, owner dashboard, WhatsApp inbox, billing, super-admin
- `files/` — architecture, database schema (`02-database-schema.sql`), AI routing, QA test plan, subscription/billing spec, security implementation, Hostinger checklists, de-duplication report
- `GOAL.md` — locked decisions and status

## Setup

```bash
# Backend
cd code/backend
cp .env.example .env   # fill in real values — never commit .env
npm install
npm test               # backend unit tests
npm start              # or npm run worker:once for the queue worker

# Frontend
cd code/frontend
cp .env.example .env   # VITE_API_URL=https://aiagent.erpsuite.store
npm install
npm run build
```

All secrets (Meta tokens, Gemini API key, JWT secrets, DB password) come from
environment variables only — never hard-code them.

## Status

- Backend, frontend, AI engines, WhatsApp module, billing and security are
  built and unit-tested locally. No live deployment yet.
- Meta Developer App `erpsuite` exists (Development mode); test WhatsApp
  Business Account / test phone number pending the 1-hour new-account rule.
- Gemini API key exists (Free tier, Enabled, billing not enabled); set it as
  `GEMINI_API_KEY` in Hostinger env vars at deploy time.
- Do **not** deploy to Hostinger until GitHub testing is confirmed okay.
- See `files/07-dedup-report.md` for the de-duplication work and
  `files/04-qa-test-plan.md` for the 91-test launch-gate plan (not run yet).
