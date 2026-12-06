# AiSuite Frontend — WhatsApp AI Assistant SaaS (from Erpsuite)

React + TypeScript + Vite SPA for `https://aiagent.erpsuite.store`.

## Live web version (GitHub Pages)
```bash
GITHUB_PAGES=1 npm run build   # base '/whatsapp-ai-saas/', dist/ -> gh-pages branch
```
Live at https://erpsuite98-png.github.io/whatsapp-ai-saas/ — static frontend
only; the backend at aiagent.erpsuite.store is not live yet, so login /
register / inbox need the backend before they work. SPA fallback:
`dist/404.html` is a copy of `dist/index.html`.
Do NOT touch `erpsuite.store` (main site).

## Stack
- React 18 + TypeScript + Vite 5, react-router-dom 6
- Mobile-first responsive CSS (no UI framework — zero extra cost)
- Polling (5–10 s) for inbox/dashboard — **no WebSockets**, per Hostinger constraints (architecture `01-architecture-and-phase0-plan.md` §2)

## Run
```bash
npm install
cp .env.example .env   # VITE_API_URL=https://aiagent.erpsuite.store
npm run dev            # http://localhost:5173
npm run build          # tsc + vite build -> dist/
npm run typecheck
```

## Structure
- `src/api/client.ts` — **single API client**, JWT from localStorage, base URL from `VITE_API_URL`. Tenant is never sent from the client; the server derives it from the JWT.
- `src/api/types.ts` — shared types + `PLANS` (Trial 7d free, Starter PKR 999, Growth PKR 1,999, Business PKR 3,999)
- `src/i18n.ts` — UI strings in English / Roman Urdu / Urdu
- `src/context/AuthContext.tsx` — login/register/logout, JWT storage
- `src/hooks/usePolling.ts` — polling hook
- `src/pages/` — Landing, Login, Register, Onboarding (14 steps, `pages/onboarding/steps.tsx`), Dashboard, Inbox, KnowledgeBase, Products, Settings, Billing, Admin, NotFound
- `src/components/` — Layout (sidebar), StatCard, ChartPlaceholder, ChatBubble

## Pages / routes
| Route | Page |
|---|---|
| `/` | Landing |
| `/login`, `/register` | Auth (trial starts on register) |
| `/onboarding` | 14-step wizard: Account → Business Name → Industry → Description → Address/Location → Opening Hours → Products/Services → Price List → FAQs → Delivery/Return Policies → AI Instructions → Connect WhatsApp → Test AI → Activate AI Agent |
| `/dashboard` | Owner dashboard: stats cards + chart placeholders |
| `/inbox` | WhatsApp-style inbox: conversation list, chat view, Pause/Resume AI, human handover, internal notes, search/filter, polling |
| `/knowledge`, `/products`, `/settings` | Knowledge base, products/prices, settings |
| `/billing` | Plans + billing-transparency placeholder |
| `/admin` | Super-admin shell (role-gated in `Layout.tsx`, `role === 'admin'`) |

## API endpoints expected (backend, not yet built)
`POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/me`,
`GET /api/dashboard`, `GET /api/inbox/conversations`, `GET /api/inbox/conversations/:id/messages`,
`POST /api/inbox/conversations/:id/messages`, `POST /api/inbox/conversations/:id/pause-ai|resume-ai`,
`POST /api/onboarding`, `GET /api/billing/plans`.
Until the backend is live, pages show sample/zero data and clearly say so — **no fake data is presented as real**.

## Blocked / not yet done
- Backend does not exist yet — all API calls fail gracefully with a visible notice.
- Meta Embedded Signup (onboarding step 12) and Test AI (step 13) need the Meta App + WABA — in progress separately, not wired here.
- No real credentials, tokens, or API keys anywhere in this code. `VITE_API_URL` only.
- Chart library not added yet — `ChartPlaceholder` uses CSS bars until real dashboard data exists.
- Hostinger Node.js version still UNVERIFIED — deployment method (Node app vs PHP fallback) is not decided; see `files/03-phase0-hostinger-checklist.md`.
