-- ============================================================================
-- 02 — MySQL Database Schema
-- WhatsApp AI Assistant — Multi-Tenant SaaS
-- aiagent.erpsuite.store
-- Date: 2026-12-06 | Phase 0 preparation ONLY
-- ----------------------------------------------------------------------------
-- No real credentials, tokens, NTNs or API keys in this file.
-- Placeholders only (e.g. 'CHANGE_ME', 'ENC:<encrypted>').
-- Every tenant-owned table carries tenant_id (BIGINT, NOT NULL).
-- Tenant is resolved server-side from the authenticated JWT — never trusted
-- from a client-supplied tenant_id parameter.
-- Character set utf8mb4 (required for Urdu script + emoji in WhatsApp messages).
-- Engine: InnoDB. MySQL version on Hostinger: UNVERIFIED / TO CHECK.
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ----------------------------------------------------------------------------
-- Global / platform tables (no tenant_id — they OWN tenants)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS plans (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug              VARCHAR(50) NOT NULL,          -- trial, starter, growth, business
  name              VARCHAR(100) NOT NULL,         -- 'Starter'
  price_pkr_monthly DECIMAL(10,2) NOT NULL DEFAULT 0.00, -- 999.00 / 1999.00 / 3999.00
  trial_days        INT NOT NULL DEFAULT 0,         -- 7 for trial plan only
  max_businesses    INT NOT NULL DEFAULT 1,
  max_whatsapp_accounts INT NOT NULL DEFAULT 1,
  max_ai_agents     INT NOT NULL DEFAULT 1,
  ai_messages_per_month INT NULL,                   -- APPROVED/FINAL caps 2026-12-06 (files/09-pending-decisions.md §a); NULL only if a DB was seeded before the final caps — never "unlimited"
  conversations_per_month INT NULL,                 -- NULL = NOT YET CONFIGURED, never "unlimited"; set per plan before launch
  features_json     JSON NULL,                      -- e.g. {"analytics":"basic","support":"email"}
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_plans_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Subscription plans. Prices configurable from Admin Panel.';

CREATE TABLE IF NOT EXISTS tenants (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug              VARCHAR(100) NOT NULL,          -- URL-safe business slug
  business_name     VARCHAR(200) NOT NULL,
  industry          VARCHAR(100) NULL,              -- onboarding step 3
  description       TEXT NULL,                      -- step 4
  address           VARCHAR(500) NULL,              -- step 5
  city              VARCHAR(100) NULL,
  contact_phone     VARCHAR(20) NULL,               -- migration 003: business phone the AI may quote; NULL = not provided, never invent one
  owner_cnic        VARCHAR(20) NULL,               -- migration 005: owner CNIC, duplicate-trial identity check (optional, stored as given)
  business_registration VARCHAR(100) NULL,          -- migration 005: business registration / NTN, duplicate-trial identity check (optional)
  location_lat      DECIMAL(10,7) NULL,
  location_lng      DECIMAL(10,7) NULL,
  opening_hours_json JSON NULL,                     -- step 6, e.g. {"mon":{"open":"09:00","close":"21:00"}}
  ai_instructions   TEXT NULL,                      -- step 11: how the AI should behave
  default_language  ENUM('ur','roman_ur','en') NOT NULL DEFAULT 'roman_ur',
  status            ENUM('active','suspended','deleted') NOT NULL DEFAULT 'active',
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenants_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='One row per business (tenant). One signup = one tenant in Phase 1.';

CREATE TABLE IF NOT EXISTS users (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NULL,           -- NULL for super-admin users
  email             VARCHAR(255) NOT NULL,
  password_hash     VARCHAR(255) NOT NULL,          -- bcrypt/argon2 — never store plaintext
  full_name         VARCHAR(200) NULL,
  role              ENUM('owner','staff','super_admin') NOT NULL DEFAULT 'owner',
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  email_verified_at TIMESTAMP NULL,
  last_login_at     TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_email (email),
  KEY idx_users_tenant (tenant_id),
  CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Owner/staff belong to a tenant; super_admin has tenant_id NULL.';

CREATE TABLE IF NOT EXISTS migrations (
  id                INT NOT NULL AUTO_INCREMENT,
  name              VARCHAR(255) NOT NULL,          -- e.g. 001_create_tenants.sql
  applied_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_migrations_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- Tenant-owned tables — ALL carry tenant_id, indexed, FK to tenants
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS whatsapp_accounts (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  waba_id           VARCHAR(100) NULL,              -- Meta WhatsApp Business Account ID
  phone_number_id   VARCHAR(100) NULL,              -- Meta phone_number_id (webhook routing key)
  display_phone     VARCHAR(50) NULL,               -- e.g. +92 3XX XXXXXXX
  access_token_enc  TEXT NULL,                      -- AES-256-GCM encrypted; key in env ONLY. Placeholder: 'ENC:CHANGE_ME'
  token_expires_at  TIMESTAMP NULL,
  verify_token      VARCHAR(255) NULL,              -- webhook verify token (per account or global env)
  app_secret_hash   VARCHAR(255) NULL,              -- hash only, never the secret itself
  status            ENUM('pending','connected','token_expired','disconnected') NOT NULL DEFAULT 'pending',
  connected_at      TIMESTAMP NULL,
  last_webhook_at   TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_wa_phone_number_id (phone_number_id),
  KEY idx_wa_tenant (tenant_id),
  CONSTRAINT fk_wa_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='One WhatsApp connection per tenant (trial). Token encrypted at rest.';

CREATE TABLE IF NOT EXISTS subscriptions (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  plan_id           BIGINT UNSIGNED NOT NULL,
  billing_period    ENUM('monthly','quarterly','half_yearly','annual') NOT NULL DEFAULT 'monthly',
  status            ENUM('trial','active','expired','cancelled','past_due') NOT NULL DEFAULT 'trial',
  starts_at         TIMESTAMP NULL,
  ends_at           TIMESTAMP NULL,                 -- trial: created_at + 7 days
  trial_used        TINYINT(1) NOT NULL DEFAULT 0, -- 1 = trial already consumed; blocks duplicate trials
  auto_renew        TINYINT(1) NOT NULL DEFAULT 0, -- manual payments in Phase 1: no auto-charge
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sub_tenant (tenant_id),
  KEY idx_sub_status_ends (status, ends_at),
  CONSTRAINT fk_sub_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_plan FOREIGN KEY (plan_id) REFERENCES plans (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Trial expiry pauses AI; history is preserved. See subscription_events.';

CREATE TABLE IF NOT EXISTS subscription_events (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  subscription_id   BIGINT UNSIGNED NOT NULL,
  event_type        VARCHAR(50) NOT NULL,           -- trial_started, trial_expired, activated, upgraded, downgraded, cancelled, payment_approved, payment_rejected
  note              TEXT NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_subev_tenant (tenant_id),
  KEY idx_subev_sub (subscription_id),
  CONSTRAINT fk_subev_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_subev_sub FOREIGN KEY (subscription_id) REFERENCES subscriptions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  subscription_id   BIGINT UNSIGNED NULL,
  plan_id           BIGINT UNSIGNED NOT NULL,
  billing_period    ENUM('monthly','quarterly','half_yearly','annual') NOT NULL DEFAULT 'monthly',
  amount_pkr        DECIMAL(10,2) NOT NULL,
  method            ENUM('jazzcash','easypaisa','bank_transfer','other') NOT NULL DEFAULT 'other',
  -- Payment details below are TO CHECK: exact JazzCash/EasyPaisa/bank accounts
  -- to be provided by the user. Do NOT invent them.
  transaction_ref   VARCHAR(100) NULL,              -- sender-provided transaction id
  sender_name       VARCHAR(200) NULL,
  proof_url         VARCHAR(500) NULL,              -- uploaded proof (non-public path)
  status            ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by_user_id BIGINT UNSIGNED NULL,         -- super-admin who approved/rejected
  review_note       TEXT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pay_tenant (tenant_id),
  KEY idx_pay_status (status),
  CONSTRAINT fk_pay_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_pay_plan FOREIGN KEY (plan_id) REFERENCES plans (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Manual payment verification only. NEVER store card details.';

CREATE TABLE IF NOT EXISTS customers (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  wa_id             VARCHAR(50) NOT NULL,           -- WhatsApp id (phone, e.g. 923001234567)
  display_name      VARCHAR(200) NULL,
  language_pref     ENUM('ur','roman_ur','en') NULL,
  first_seen_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at      TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_cust_tenant_wa (tenant_id, wa_id),
  KEY idx_cust_tenant (tenant_id),
  CONSTRAINT fk_cust_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS conversations (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  customer_id       BIGINT UNSIGNED NOT NULL,
  whatsapp_account_id BIGINT UNSIGNED NULL,
  status            ENUM('open','closed') NOT NULL DEFAULT 'open',
  handled_by        ENUM('ai','human') NOT NULL DEFAULT 'ai',
  ai_paused         TINYINT(1) NOT NULL DEFAULT 0, -- 1 = human takeover / Pause AI; worker must check this before any AI reply
  paused_by_user_id BIGINT UNSIGNED NULL,
  paused_at         TIMESTAMP NULL,
  unread_count      INT NOT NULL DEFAULT 0,
  last_message_at   TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_conv_tenant_customer (tenant_id, customer_id),
  KEY idx_conv_tenant_last (tenant_id, last_message_at),
  KEY idx_conv_unread (tenant_id, unread_count),
  CONSTRAINT fk_conv_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT fk_conv_wa FOREIGN KEY (whatsapp_account_id) REFERENCES whatsapp_accounts (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS messages (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  conversation_id   BIGINT UNSIGNED NOT NULL,
  customer_id       BIGINT UNSIGNED NULL,
  wa_message_id     VARCHAR(100) NULL,              -- Meta message id; UNIQUE per tenant (deduplication)
  direction         ENUM('inbound','outbound') NOT NULL,
  sender_type       ENUM('customer','ai','human','system') NOT NULL,
  message_type      ENUM('text','image','audio','document','location','template','other') NOT NULL DEFAULT 'text',
  body_text         TEXT NULL,
  media_url         VARCHAR(500) NULL,
  detected_language ENUM('ur','roman_ur','en') NULL,
  engine_used       ENUM('faq','gemini','human','none') NULL,
  status            ENUM('queued','sent','delivered','read','failed') NULL,
  error_code        VARCHAR(50) NULL,
  error_message     TEXT NULL,
  idempotency_key   VARCHAR(100) NULL,              -- UUID for outbound retries; prevents double sends
  wa_timestamp      TIMESTAMP NULL,                 -- timestamp from Meta
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_msg_tenant_wa (tenant_id, wa_message_id),
  KEY idx_msg_conv (conversation_id, created_at),
  KEY idx_msg_tenant_created (tenant_id, created_at),
  CONSTRAINT fk_msg_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_conv FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='wa_message_id unique per tenant = incoming deduplication.';

CREATE TABLE IF NOT EXISTS internal_notes (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  conversation_id   BIGINT UNSIGNED NOT NULL,
  user_id           BIGINT UNSIGNED NOT NULL,       -- staff/owner who wrote it
  note              TEXT NOT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notes_conv (conversation_id, created_at),
  CONSTRAINT fk_notes_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_notes_conv FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Internal notes are NEVER sent to the customer.';

CREATE TABLE IF NOT EXISTS products (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  name              VARCHAR(200) NOT NULL,
  sku               VARCHAR(100) NULL,
  description       TEXT NULL,
  price_pkr         DECIMAL(10,2) NULL,
  is_available      TINYINT(1) NOT NULL DEFAULT 1,
  category          VARCHAR(100) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_prod_tenant_name (tenant_id, name),
  FULLTEXT KEY ft_prod_name_desc (name, description),
  CONSTRAINT fk_prod_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Price/availability answers MUST come from here — AI must never invent them.';

CREATE TABLE IF NOT EXISTS faqs (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  question          VARCHAR(500) NOT NULL,
  answer            TEXT NOT NULL,
  keywords          VARCHAR(500) NULL,              -- comma-separated match keywords
  category          VARCHAR(100) NULL,              -- pricing, hours, delivery, policy, other
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_faq_tenant (tenant_id, is_active),
  FULLTEXT KEY ft_faq_qa (question, answer, keywords),
  CONSTRAINT fk_faq_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Engine A (Smart FAQ) knowledge base.';

CREATE TABLE IF NOT EXISTS policies (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  policy_type       ENUM('delivery','return','payment','other') NOT NULL,
  title             VARCHAR(200) NOT NULL,
  body              TEXT NOT NULL,
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pol_tenant_type (tenant_id, policy_type),
  CONSTRAINT fk_pol_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- AI usage, billing safety, queue, logs — all tenant-scoped where applicable
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ai_usage (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  usage_date        DATE NOT NULL,
  engine            ENUM('faq','gemini') NOT NULL,
  requests          INT NOT NULL DEFAULT 0,
  tokens_in         INT NOT NULL DEFAULT 0,
  tokens_out        INT NOT NULL DEFAULT 0,
  fallback_count    INT NOT NULL DEFAULT 0,
  quota_exhausted_count INT NOT NULL DEFAULT 0,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_aiusage_tenant_date_engine (tenant_id, usage_date, engine),
  CONSTRAINT fk_aiusage_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS whatsapp_usage (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NOT NULL,
  whatsapp_account_id BIGINT UNSIGNED NOT NULL,
  usage_date        DATE NOT NULL,
  free_service_messages INT NOT NULL DEFAULT 0,
  delivered_service_messages INT NOT NULL DEFAULT 0,
  marketing_messages INT NOT NULL DEFAULT 0,
  utility_messages  INT NOT NULL DEFAULT 0,
  auth_messages     INT NOT NULL DEFAULT 0,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_wausage_acct_date (whatsapp_account_id, usage_date),
  KEY idx_wausage_tenant (tenant_id, usage_date),
  CONSTRAINT fk_wausage_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE,
  CONSTRAINT fk_wausage_acct FOREIGN KEY (whatsapp_account_id) REFERENCES whatsapp_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Per-number billing safety. Free allowance figure: TO CHECK against current Meta pricing.';

CREATE TABLE IF NOT EXISTS jobs (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NULL,           -- NULL for platform-level jobs
  job_type          VARCHAR(50) NOT NULL,           -- process_incoming, send_outgoing, token_expiry_check, trial_expiry_check, daily_summary
  payload_json      JSON NOT NULL,
  status            ENUM('pending','processing','done','failed','dead') NOT NULL DEFAULT 'pending',
  attempts          INT NOT NULL DEFAULT 0,
  max_attempts      INT NOT NULL DEFAULT 5,
  available_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_error        TEXT NULL,
  idempotency_key   VARCHAR(100) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_jobs_due (status, available_at),
  KEY idx_jobs_tenant (tenant_id),
  UNIQUE KEY uk_jobs_idem (idempotency_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Database-backed queue. Cron worker claims pending jobs; no in-memory queue.';

CREATE TABLE IF NOT EXISTS failed_webhooks (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NULL,
  phone_number_id   VARCHAR(100) NULL,
  failure_type      VARCHAR(50) NOT NULL,           -- signature_mismatch, unknown_phone, verify_failed, processing_error, meta_error
  payload_json      JSON NULL,
  error_message     TEXT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_fw_tenant (tenant_id, created_at),
  KEY idx_fw_type (failure_type, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  tenant_id         BIGINT UNSIGNED NULL,           -- NULL for platform/super-admin actions
  user_id           BIGINT UNSIGNED NULL,
  action            VARCHAR(100) NOT NULL,          -- login, subscription_change, payment_approved, admin_view_tenant, ai_pause, token_reconnect
  entity_type       VARCHAR(50) NULL,
  entity_id         BIGINT UNSIGNED NULL,
  details_json      JSON NULL,
  ip_address        VARCHAR(45) NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_tenant (tenant_id, created_at),
  KEY idx_audit_user (user_id, created_at),
  KEY idx_audit_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS industry_templates (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  industry          VARCHAR(100) NOT NULL,          -- e.g. 'grocery', 'clothing', 'restaurant'
  name              VARCHAR(200) NOT NULL,
  faqs_json         JSON NULL,                      -- seed FAQs for this industry
  products_json     JSON NULL,
  ai_instructions   TEXT NULL,
  is_active         TINYINT(1) NOT NULL DEFAULT 1,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_templates_industry (industry)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Super Admin manages industry templates for onboarding.';

-- ----------------------------------------------------------------------------
-- Seed data — plans only. Prices are the user's final decisions.
-- No real accounts, tokens or credentials are seeded.
-- ----------------------------------------------------------------------------

INSERT INTO plans (slug, name, price_pkr_monthly, trial_days, max_businesses, max_whatsapp_accounts, max_ai_agents, ai_messages_per_month, conversations_per_month, features_json)
VALUES
  ('trial',    'Free Trial', 0.00,    7, 1, 1, 1, 100, 50, '{"analytics":"basic"}'),
  ('starter',  'Starter',    999.00,  0, 1, 1, 1, 500, 300, '{"analytics":"basic"}'),
  ('growth',   'Growth',     1999.00, 0, 1, 1, 1, 2000, 1000, '{"analytics":"standard"}'),
  ('business', 'Business',   3999.00, 0, 1, 1, 1, 5000, 3000, '{"analytics":"advanced"}')
ON DUPLICATE KEY UPDATE name = VALUES(name), price_pkr_monthly = VALUES(price_pkr_monthly), ai_messages_per_month = VALUES(ai_messages_per_month), conversations_per_month = VALUES(conversations_per_month);

-- NOTE: per-plan caps are FINAL, approved by the user 2026-12-06
-- (files/09-pending-decisions.md §a): trial 100/50, starter 500/300,
-- growth 2000/1000, business 5000/3000 (AI messages / conversations per month;
-- trial caps apply to the 7-day trial period). Do NOT promise unlimited
-- free AI or WhatsApp usage. Migration 004 applies the same caps to a DB
-- seeded with NULL caps before this decision.
