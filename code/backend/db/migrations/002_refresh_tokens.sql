-- Migration 002 — refresh token revocation (2026-12-06).
-- Adds refresh_tokens so a refresh token can be revoked on logout
-- (POST /api/auth/logout) and rejected on refresh after revocation.
-- Only the SHA-256 hash of the token is stored, never the token itself.
-- Tokens issued before this migration have no stored row and are treated
-- as "not revoked" (there is nothing to revoke yet).
-- Apply after 001_initial_schema.sql:
--   mysql -u <user> -p <db> < 002_refresh_tokens.sql
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  tenant_id   BIGINT UNSIGNED NULL,
  token_hash  CHAR(64) NOT NULL,              -- SHA-256 hex of the refresh token
  expires_at  DATETIME NOT NULL,
  revoked_at  DATETIME NULL,                  -- set on logout; NULL = still valid
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_refresh_token_hash (token_hash),
  KEY idx_refresh_user (user_id),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_refresh_tenant FOREIGN KEY (tenant_id) REFERENCES tenants (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='Revocable refresh tokens. Only token hashes are stored, never raw tokens.';
