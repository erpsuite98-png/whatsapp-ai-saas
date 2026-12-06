-- Migration 003 — tenant contact phone (2026-12-06).
-- Adds tenants.contact_phone: the business phone number the AI may quote
-- when a customer asks for the business's number (e.g. "aap ka number
-- kya hai"). NULL = not provided; the FAQ engine must NEVER invent a
-- number when this is NULL — it falls through instead.
-- NOTE: 001_initial_schema.sql is historical and is NOT edited; this
-- migration is the only place the column is added.
-- Apply after 001_initial_schema.sql:
--   mysql -u <user> -p <db> < 003_tenant_contact_phone.sql
ALTER TABLE tenants ADD COLUMN contact_phone VARCHAR(20) NULL AFTER city;
