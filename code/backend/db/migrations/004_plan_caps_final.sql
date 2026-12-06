-- Migration 004 — final per-plan caps (2026-12-06).
-- User APPROVED the proposed caps as FINAL (files/09-pending-decisions.md §a):
-- trial 100 AI msgs / 50 conversations (7-day trial period),
-- starter 500 / 300, growth 2000 / 1000, business 5000 / 3000 per month.
-- Applies the same values to a database seeded with NULL caps before this
-- decision. 001_initial_schema.sql now seeds these values for new installs,
-- so this migration is a no-op there. Idempotent: safe to re-run.
-- Apply after 001_initial_schema.sql:
--   mysql -u <user> -p <db> < 004_plan_caps_final.sql
UPDATE plans SET ai_messages_per_month = 100, conversations_per_month = 50 WHERE slug = 'trial';
UPDATE plans SET ai_messages_per_month = 500, conversations_per_month = 300 WHERE slug = 'starter';
UPDATE plans SET ai_messages_per_month = 2000, conversations_per_month = 1000 WHERE slug = 'growth';
UPDATE plans SET ai_messages_per_month = 5000, conversations_per_month = 3000 WHERE slug = 'business';
