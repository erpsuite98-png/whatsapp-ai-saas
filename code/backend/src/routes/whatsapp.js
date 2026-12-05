// Meta WhatsApp webhook — GET verification + POST incoming.
// CANONICAL webhook route. This is the ONLY webhook route mounted in
// app.js. The archived src/whatsapp/webhook.js implemented the same route
// a second time (with a db.execute interface and an express.raw() mount
// that conflicts with app.js's express.json() + rawBody capture); it is
// archived and must NOT be mounted beside this one.
//
// POST flow (01-architecture §5.2):
//   1. Verify X-Hub-Signature-256 against the RAW body (req.rawBody,
//      captured by app.js). Mismatch => 401, log, drop. Fail closed if
//      the app secret is not configured.
//   2. Return 200 IMMEDIATELY (Meta times out in ~20s). All DB work and
//      AI processing happen AFTER the 200, in the DB-backed queue.
//      (Fix vs the old route: it did all inserts before answering, so a
//      slow DB could time out Meta and cause duplicate deliveries.)
//   3. Parse the payload with the canonical parser (all message types,
//      not just text), route each event by phone_number_id, deduplicate
//      via UNIQUE (tenant_id, wa_message_id), store, and enqueue a
//      `process_incoming` job for the Cron worker.
//   4. Status callbacks go through the canonical status tracker —
//      tenant-scoped and monotonic. (Fix vs the old route: it updated
//      messages by wa_message_id ALONE, so a status could touch another
//      tenant's row.)
const express = require('express');
const { query } = require('../db/pool');
const config = require('../config/env');
const { verifyMetaSignature } = require('../utils/crypto');
const { detectLanguage } = require('../utils/helpers');
const { parseWebhookPayload } = require('../utils/whatsappParser');
const { applyStatusUpdate } = require('../services/statusTracker');
const { enqueue } = require('../services/queueWorker');

const router = express.Router();

async function logFailedWebhook({ tenantId = null, phoneNumberId = null, failureType, errorMessage, payload = null }) {
  try {
    await query(
      'INSERT INTO failed_webhooks (tenant_id, phone_number_id, failure_type, payload_json, error_message) VALUES (?, ?, ?, ?, ?)',
      [tenantId, phoneNumberId, failureType, payload ? JSON.stringify(payload) : null, errorMessage || null]
    );
  } catch (e) {
    // Logging must never break the webhook ack.
    console.error('[webhook] failed to log failed_webhook:', failureType, e.message); // eslint-disable-line no-console
  }
}

// GET verification: Meta sends hub.mode=subscribe, hub.verify_token, hub.challenge.
router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token && token === config.meta.verifyToken) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// POST incoming — needs the raw body for signature verification (see app.js).
router.post('/webhook', async (req, res) => {
  const signature = req.headers['x-hub-signature-256'];
  const rawBody = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
  // Fail closed: no app secret configured => never accept a webhook.
  if (!config.meta.appSecret || !verifyMetaSignature(config.meta.appSecret, rawBody, signature)) {
    await logFailedWebhook({ failureType: 'signature_mismatch', errorMessage: 'X-Hub-Signature-256 did not match' });
    return res.sendStatus(401);
  }

  // 200 immediately — everything below is best-effort queueing.
  res.sendStatus(200);

  try {
    const bodyText = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
    const { events, errors } = parseWebhookPayload(bodyText);
    for (const err of errors) {
      await logFailedWebhook({ failureType: 'processing_error', errorMessage: err });
    }
    for (const event of events) {
      const [wa] = await query(
        'SELECT tenant_id, id FROM whatsapp_accounts WHERE phone_number_id = ? LIMIT 1',
        [event.phoneNumberId]
      );
      if (!wa) {
        await logFailedWebhook({ phoneNumberId: event.phoneNumberId, failureType: 'unknown_phone', errorMessage: 'No tenant owns this phone_number_id' });
        continue;
      }
      const tenantId = wa.tenant_id;
      if (event.kind === 'status') {
        await applyStatusUpdate(tenantId, event.data);
        continue;
      }
      const msg = event.data;
      const text = msg.bodyText || '';
      const detected = detectLanguage(text);
      await query('UPDATE whatsapp_accounts SET last_webhook_at = NOW() WHERE id = ?', [wa.id]);

      // Upsert customer + conversation (tenant-scoped).
      const cust = await query(
        `INSERT INTO customers (tenant_id, wa_id, display_name, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, NOW(), NOW())
         ON DUPLICATE KEY UPDATE last_seen_at = NOW()`,
        [tenantId, msg.fromWaId, event.contactName || null]
      );
      const customerId = cust.insertId || (await query(
        'SELECT id FROM customers WHERE tenant_id = ? AND wa_id = ? LIMIT 1', [tenantId, msg.fromWaId]
      ))[0].id;
      const conv = await query(
        `INSERT INTO conversations (tenant_id, customer_id, whatsapp_account_id, last_message_at, unread_count)
         VALUES (?, ?, ?, NOW(), 1)
         ON DUPLICATE KEY UPDATE last_message_at = NOW(), unread_count = unread_count + 1`,
        [tenantId, customerId, wa.id]
      );
      const conversationId = conv.insertId || (await query(
        'SELECT id FROM conversations WHERE tenant_id = ? AND customer_id = ? LIMIT 1', [tenantId, customerId]
      ))[0].id;

      // Deduplication: UNIQUE (tenant_id, wa_message_id). affectedRows 0
      // on ON DUPLICATE KEY UPDATE id=id means this message was seen.
      const inserted = await query(
        `INSERT INTO messages (tenant_id, conversation_id, customer_id, wa_message_id, direction, sender_type, message_type, body_text, detected_language, status, wa_timestamp)
         VALUES (?, ?, ?, ?, 'inbound', 'customer', ?, ?, ?, 'delivered', ?)
         ON DUPLICATE KEY UPDATE id = id`,
        [tenantId, conversationId, customerId, msg.waMessageId, msg.dbType, text, detected,
         msg.timestamp ? msg.timestamp : new Date()]
      );
      if (inserted.affectedRows === 0) continue; // already seen — do not re-queue

      await enqueue(tenantId, 'process_incoming', {
        tenantId, conversationId, messageId: inserted.insertId, customerText: text,
      }, { idempotencyKey: `in-${tenantId}-${msg.waMessageId}` });
    }
  } catch (e) {
    // Never let a processing error turn into a Meta retry storm: the 200
    // was already sent. Log it for the failed-webhooks screen.
    console.error('[webhook] post-processing error:', e); // eslint-disable-line no-console
    await logFailedWebhook({ failureType: 'processing_error', errorMessage: `Webhook post-processing failed: ${e.message}` });
  }
});

module.exports = router;
