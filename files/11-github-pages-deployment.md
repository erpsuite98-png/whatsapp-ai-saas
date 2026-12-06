# 11 — GitHub Pages live web version (AiSuite from Erpsuite)

**Date:** 2026-12-06
**Live URL:** https://erpsuite98-png.github.io/whatsapp-ai-saas/
**Repo:** erpsuite98-png/whatsapp-ai-saas — source on `main`, built static site on `gh-pages`

## What this is

The **static web version** of the AiSuite frontend (React 18 + TypeScript + Vite 5).
It is the full structure of the app as web pages — landing, login, register,
dashboard, inbox, onboarding (14 steps), knowledge base, products, settings,
billing/plans, super admin — built with `GITHUB_PAGES=1 npm run build` from
`code/frontend/` (Vite base `/whatsapp-ai-saas/`, `BrowserRouter` basename from
`import.meta.env.BASE_URL`, `dist/404.html` = copy of `dist/index.html` as the
SPA fallback so client-side routes work on Pages).

## Branding and decisions baked in (user-approved 2026-12-06)

- Brand: **AiSuite from Erpsuite** (display brand AiSuite).
- Plans: Trial 7 days free — 100 AI messages / 50 conversations; Starter
  PKR 999/month — 500 / 300; Growth PKR 1,999/month — 2,000 / 1,000;
  Business PKR 3,999/month — 5,000 / 3,000.
- Manual payments: JazzCash 03006873829 and UBL bank transfer 0312319224005,
  account title Shawaiz Ali. No EasyPaisa. No period discounts (quarterly 3×,
  half-yearly 6×, annual 12× monthly price).
- Duplicate-trial rule: same phone, CNIC, or business registration alone is
  enough to refuse a second trial (hard block). Backend enforcement of this
  rule is a backend change; the web version shows the rule in the docs.

## What works on the live Pages site

- All pages render and all client-side routes work (landing, /login,
  /register, and the protected /dashboard, /inbox, /onboarding, /knowledge,
  /products, /settings, /billing, /admin — protected routes redirect to
  /login when no token is stored).
- Plans, caps, and payment details are visible on the Billing page.
- Onboarding wizard (14 steps) renders; answers are kept locally in the form
  when the backend is not reachable.

## What does NOT work yet (honest)

- **The backend is NOT live.** `VITE_API_URL` points at
  https://aiagent.erpsuite.store, which is not deployed yet (Hostinger
  access not received; deployment only after the user approves). So login,
  register, dashboard data, inbox, onboarding save, and manual replies show
  the "backend not live yet" message until Hostinger deployment happens.
  Nothing on the Pages site talks to a live Meta or Gemini service.
- The live WhatsApp test (real message to the Meta test number) still needs
  Hostinger deployment with the real temporary token.

## Rebuild / redeploy

```bash
cd code/frontend
GITHUB_PAGES=1 npm run build   # base '/whatsapp-ai-saas/'
cp dist/index.html dist/404.html
# push dist/ to the gh-pages branch (snapshot push), source changes to main first
```

The Hostinger build is unaffected: without `GITHUB_PAGES=1` the Vite base
stays `/`, as aiagent.erpsuite.store needs.
