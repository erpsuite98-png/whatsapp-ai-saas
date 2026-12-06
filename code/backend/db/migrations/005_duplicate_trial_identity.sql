-- Migration 005 — duplicate-trial identity columns (2026-12-06).
-- User decision (files/09-pending-decisions.md §c, DECIDED 2026-12-06):
-- a second trial MUST be refused. Same WhatsApp phone, same owner CNIC, or
-- same business registration alone is enough to hard-block a second trial
-- (in addition to the existing blocks: tenant trial_used=1, owner email
-- already used a trial). See checkTrialEligibility() in
-- code/backend/src/services/billing.js.
-- Both columns are OPTIONAL (NULL = not provided). They are collected at
-- registration (optional fields) and in onboarding step 2, and are only
-- used for the duplicate-trial check — never sent to Gemini or shown to
-- other tenants. CNIC / registration values are identity data: do not
-- expose them in API responses or logs.
-- Apply after 001_initial_schema.sql:
--   mysql -u <user> -p <db> < 005_duplicate_trial_identity.sql
ALTER TABLE tenants ADD COLUMN owner_cnic VARCHAR(20) NULL AFTER contact_phone;
ALTER TABLE tenants ADD COLUMN business_registration VARCHAR(100) NULL AFTER owner_cnic;
