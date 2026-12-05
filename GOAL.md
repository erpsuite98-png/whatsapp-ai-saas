# Goal — WhatsApp AI Assistant Multi-Tenant SaaS

**Product:** WhatsApp AI Assistant for Pakistani businesses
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
- Target: Pakistani non-technical shop owners. 14-step onboarding wizard.
- Architecture: multi-tenant, strict tenant isolation. Webhook + database-backed queue
  + Hostinger Cron Jobs. Do NOT assume Docker, Redis, persistent workers or inbound WebSockets.

## Status

- 2026-12-06: Phase 0 preparation started. No credentials received yet.
  No live Hostinger / Meta deployment done. No Meta approvals invented.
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
