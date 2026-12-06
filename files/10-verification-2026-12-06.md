# External verification — 2026-12-06

Research-only re-check of the three external figures the code depends on.
No code was changed as a result of this check. Nothing here is a live
integration test — all three items must still be re-confirmed at deploy time
against the provider's own pages with the real project credentials.

## 1. Meta Graph API version — code uses v27.0

- **Meta's own changelog could NOT be fetched:** `developers.facebook.com/docs/graph-api/changelog` returned HTTP 403, and so did the WhatsApp pricing page. v27.0 is therefore **not primary-verified** in this check.
- Secondary sources citing Meta, all mutually consistent (checked 2026-12-06):
  - ConferBot, "Graph API Version Calendar", table "as shown on 3 December 2026": "The newest Graph API version is v27.0, released on 4 November 2026. The next removal is v21.0 on 21 January 2027, followed by v22.0 on 20 May 2027 and v23.0 on 8 October 2027." — https://www.conferbot.com/blog/graph-api-version-calendar
  - Paper Eagle AI, last checked 14 Nov 2026, re-read 30 Nov 2026: "On 4 November 2026, Meta released version 27.0 of its Graph API… Graph API v21.0 is 'deprecated and removed' on 21 January 2027." — https://papereagleai.com/news/meta-graph-api-v27-ai-disclosure.html
  - PPC Land, summarising Meta's developer-blog post: "Meta today released Graph API v27.0 and Marketing API v27.0… confirms that Graph API v21.0 will be removed from the platform on January 21, 2027." — https://ppc.land/metas-api-v27-may-add-catalog-products-to-new-ads-by-default/
  - Meta for Developers on LinkedIn, 2026-11-20: "Graph API v27.0 and Marketing API v27.0 are out… Graph API v21.0 is removed on January 21, 2027." — https://www.linkedin.com/posts/meta-for-developers_graphapi-marketingapi-developertools-activity-7529680279377035264-LG2x
- **Verdict:** keep v27.0 in the code. Re-confirm from Meta's own changelog at deploy time (Meta 403 here). v21.0 must not be used — it is removed 21 Jan 2027.

## 2. Gemini free-tier model — code default is `gemini-2.5-flash-lite`

- **Official Google AI Studio pricing page, fetched directly 2026-12-06:** https://aistudio.google.com/docs/pricing — "Gemini 2.5 Flash-Lite" (`gemini-2.5-flash-lite`): Free Tier input and output "Free of charge"; paid $0.10 / 1M input, $0.40 / 1M output.
- **Official Google AI Studio models page, fetched directly 2026-12-06:** https://aistudio.google.com/docs/models — "`gemini-2.5-flash-lite` is not deprecated and will continue to be served until further notice through the API." Note: "`gemini-2.5-flash` (not Lite) *is* deprecated and now routes to `gemini-3.5-flash-lite`"; that does NOT apply to the Lite model.
- **Risk flagged (same page):** "To ensure reliable performance for everyone, we are limiting access to the 2.5 models to users who have actively used them in the past. … For any new projects, use our latest models: Gemini 4 Hydrogen or 3.5 Flash-Lite." This project (Google Cloud project "erpsuite") was created 2026-12-06, i.e. it is a new project.
- **Numeric free-tier limits:** the public rate-limits page (https://aistudio.google.com/docs/rate-limits) has no interactive RPM/TPM/RPD table for `gemini-2.5-flash-lite`; limits are per project and visible only in the AI Studio rate-limit page for the `erpsuite` project. Do not quote numeric limits from public docs.
- **Fallback candidate (official pricing page):** `gemini-3.5-flash-lite` — Free Tier input/output "Free of charge", badge "Stable", "Our fastest, most cost-effective 3.5 model". Do NOT switch to `gemini-3-flash-preview` (pricing page calls it "Our legacy Flash model", badge "Preview").
- **Verdict:** default stays `gemini-2.5-flash-lite` — still valid, free-tier, not deprecated as of 2026-12-06. **Test it with the real project key before launch**; if it is unavailable/limited for this new project, the citable fallback is `gemini-3.5-flash-lite`.

## 3. WhatsApp Cloud API free service-message allowance / Pakistan pricing

- **Meta's own pricing page could NOT be fetched:** https://developers.facebook.com/docs/whatsapp/pricing returned HTTP 403. All figures below are **secondary-sourced, not primary-verified**.
- Consistent across independent secondary sources (DEV Community, CampaignHQ last updated 6 Nov 2026, Aissist, ProPakistani 15 Sep 2026, Ezitech checked 11 Nov 2026, Calypso, ioSnack — all citing Meta's USD rate card effective 1 Oct 2026):
  - **1,000 free service messages per business phone number per month**, effective 1 Oct 2026; Meta charges from the 1,001st delivered service message; unused allowance does not roll over; without a payment method on file Meta delivers the first 1,000 then stops.
  - Per-message pricing since 1 Jul 2025; charged only when delivered. Utility templates inside the 24-hour customer-service window, free since Jul 2025, are charged again from 1 Oct 2026.
  - **Pakistan rates (USD, effective 1 Oct 2026): Marketing $0.0473, Utility $0.0150, Authentication $0.0150, Authentication-international $0.0750, Service $0.0150** (after the first 1,000 free). Pakistan utility/service rose from $0.0100 to $0.0150 (+50%) on 1 Oct 2026.
- **Verdict:** the billing code may use "1,000 free service messages / number / month, then $0.0150 per delivered service message (Pakistan)" as the current figure, but **only as a secondary-sourced figure — verify at deploy time** against Meta's own pricing page / USD rate card before billing users. Rates can change quarterly (next possible change noted as 1 Jan 2027). Do NOT hard-code these rates as permanent; the code currently keeps the free allowance as `null` / `TO_CHECK_META_PRICING` and that is still the correct state until primary verification.
