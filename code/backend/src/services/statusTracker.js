// Message status tracking — canonical JS port of
// src/whatsapp/statusTracker.js (archived), adapted to the pool query()
// interface (the archived version used db.execute).
// Matched by (tenant_id, wa_message_id) — tenant-scoped, so a status
// callback can never update another tenant's message (the old thin route
// updated by wa_message_id alone — fixed here).
// Transitions are monotonic: queued -> sent -> delivered -> read.
// 'failed' is terminal; 'deleted' is recorded as failed with error 'deleted'.
const { query } = require('../db/pool');
const STATUS_ORDER = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

async function applyStatusUpdate(tenantId, statusEvent) {
  const { waMessageId, status, pricing, errors } = statusEvent;
  if (!waMessageId) return { updated: false, reason: 'missing_wa_message_id' };
  const dbStatus = status === 'deleted' ? 'failed' : status;
  const errorCode = errors && errors[0] ? String(errors[0].code || '') : (status === 'deleted' ? 'deleted' : null);
  const errorMessage = errors && errors[0] ? (errors[0].message || errors[0].title || null) : null;
  const rows = await query(
    'SELECT id, status FROM messages WHERE tenant_id = ? AND wa_message_id = ? LIMIT 1',
    [tenantId, waMessageId]
  );
  if (!rows || !rows.length) return { updated: false, reason: 'message_not_found' };
  const current = rows[0].status;
  if (current && STATUS_ORDER[current] > STATUS_ORDER[dbStatus] && dbStatus !== 'failed') {
    return { updated: false, reason: 'status_regression_ignored' };
  }
  await query('UPDATE messages SET status = ?, error_code = ?, error_message = ? WHERE id = ?', [dbStatus, errorCode, errorMessage, rows[0].id]);
  if (dbStatus === 'delivered' && pricing && pricing.category) {
    const category = String(pricing.category).toLowerCase();
    const column = category === 'marketing' ? 'marketing_messages'
      : category === 'utility' ? 'utility_messages'
      : category === 'authentication' ? 'auth_messages'
      : 'delivered_service_messages';
    const acct = await query(
      'SELECT c.whatsapp_account_id AS whatsapp_account_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ? LIMIT 1',
      [rows[0].id]
    );
    const accountId = acct && acct[0] ? acct[0].whatsapp_account_id : null;
    if (accountId) {
      // Column name is allow-listed above — never user input.
      await query(
        `INSERT INTO whatsapp_usage (tenant_id, whatsapp_account_id, usage_date, ${column}) VALUES (?, ?, CURDATE(), 1) ON DUPLICATE KEY UPDATE ${column} = ${column} + 1`,
        [tenantId, accountId]
      );
    }
  }
  return { updated: true, messageId: rows[0].id, status: dbStatus };
}

module.exports = { applyStatusUpdate, STATUS_ORDER };
