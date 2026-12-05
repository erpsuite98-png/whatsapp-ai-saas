// Token expiry monitoring — canonical JS port of
// src/whatsapp/tokenMonitor.js (archived), adapted to pool query().
// 30 / 7 / 1 day(s) before expiry: owner is warned in the dashboard.
// Expired: account status -> 'token_expired', AI replies pause, owner is
// told to reconnect. Never auto-retry with an expired token.
// Token validity is whatever Meta returns at connect time; do NOT
// hard-code a duration here.
const { query } = require('../db/pool');
const WARNING_DAYS = [30, 7, 1];

function daysUntil(date) {
  if (!date) return null;
  return Math.floor((new Date(date).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
}
function expiryState(tokenExpiresAt) {
  if (!tokenExpiresAt) return { state: 'unknown', daysLeft: null };
  const daysLeft = daysUntil(tokenExpiresAt);
  if (daysLeft < 0) return { state: 'expired', daysLeft };
  if (daysLeft <= 1) return { state: 'expires_in_1_day', daysLeft };
  if (daysLeft <= 7) return { state: 'expires_in_7_days', daysLeft };
  if (daysLeft <= 30) return { state: 'expires_in_30_days', daysLeft };
  return { state: 'ok', daysLeft };
}

async function checkTokenExpiries() {
  const rows = await query(
    "SELECT id, tenant_id, waba_id, phone_number_id, display_phone, token_expires_at, status FROM whatsapp_accounts WHERE status IN ('connected', 'token_expired')"
  );
  const warnings = [];
  const expired = [];
  for (const acct of rows || []) {
    const state = expiryState(acct.token_expires_at);
    if (state.state === 'expired') {
      expired.push({ ...acct, daysLeft: state.daysLeft });
      if (acct.status !== 'token_expired') {
        await query("UPDATE whatsapp_accounts SET status = 'token_expired', updated_at = NOW() WHERE id = ?", [acct.id]);
        await query(
          'INSERT INTO audit_logs (tenant_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?)',
          [acct.tenant_id, 'token_expired', 'whatsapp_account', acct.id, JSON.stringify({ phone_number_id: acct.phone_number_id, daysLeft: state.daysLeft })]
        );
      }
    } else if (state.state !== 'ok' && state.state !== 'unknown') {
      warnings.push({ ...acct, daysLeft: state.daysLeft, state: state.state });
    }
  }
  return { warnings, expired, checkedAt: new Date().toISOString() };
}

module.exports = { checkTokenExpiries, expiryState, daysUntil, WARNING_DAYS };
