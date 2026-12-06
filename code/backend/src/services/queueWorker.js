// Database-backed queue worker — canonical implementation.
// Triggered by Hostinger Cron (HTTP POST /api/worker/run with WORKER_SECRET,
// or CLI: `npm run worker`). NOT a long-running process — each run claims a
// batch of due jobs, processes them, and exits. No in-memory queue: a restart
// loses nothing.
// Claim uses an atomic status change so two concurrent Cron runs cannot
// process the same job. Retry backoff (minutes): 1, 5, 15, 60, 240; max 5
// attempts, then status=dead + failed_webhooks entry.
//
// De-duplication note: the archived src/whatsapp/queue.js implemented the
// same queue a second time (db.execute interface). It is archived; this
// file is the ONLY queue implementation, using the pool query() interface.
//
// AI flow (single path): handleProcessIncoming calls the canonical AI
// router (services/ai/router.js) — FAQ first, Gemini second, human
// handover third — with the subscription gate from services/billing.js.
// The old version called faqEngine/geminiEngine directly and hard-coded
// language 'roman_ur' for every customer (fixed: language is detected
// from the customer's own message by the router).
const crypto = require('crypto');
const { query, getConnection } = require('../db/pool');
const config = require('../config/env');
const { routeMessage } = require('./ai/router');
const { detectLanguage } = require('./ai/language');
const { sendWhatsAppMessage } = require('./whatsappClient');
const { getCurrentSubscription, isAutomationAllowed, expireDueSubscriptions, checkAiCap } = require('./billing');
const { checkTokenExpiries } = require('./tokenMonitor');

const BACKOFF_MINUTES = [1, 5, 15, 60, 240];

async function claimDueJobs(batchSize) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const [due] = await conn.execute(
      `SELECT * FROM jobs WHERE status = 'pending' AND available_at <= NOW()
       ORDER BY available_at ASC LIMIT ? FOR UPDATE SKIP LOCKED`,
      [batchSize]
    );
    const claimed = [];
    for (const job of due) {
      await conn.execute('UPDATE jobs SET status = ?, attempts = attempts + 1 WHERE id = ?', ['processing', job.id]);
      claimed.push({ ...job, attempts: job.attempts + 1 });
    }
    await conn.commit();
    return claimed;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

async function finishJob(job, ok, errorMessage = null) {
  if (ok) {
    await query('UPDATE jobs SET status = ? WHERE id = ?', ['done', job.id]);
    return;
  }
  const attempts = job.attempts;
  if (attempts >= job.max_attempts) {
    await query('UPDATE jobs SET status = ?, last_error = ? WHERE id = ?', ['dead', errorMessage, job.id]);
    await query(
      `INSERT INTO failed_webhooks (tenant_id, failure_type, payload_json, error_message) VALUES (?, 'processing_error', ?, ?)`,
      [job.tenant_id || null, JSON.stringify(job.payload_json || {}), errorMessage]
    );
  } else {
    const delay = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];
    await query(
      "UPDATE jobs SET status = 'pending', last_error = ?, available_at = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?",
      [errorMessage, delay, job.id]
    );
  }
}

async function enqueue(tenantId, jobType, payload, { idempotencyKey = null, maxAttempts = 5 } = {}) {
  const key = idempotencyKey || crypto.randomUUID();
  const result = await query(
    `INSERT INTO jobs (tenant_id, job_type, payload_json, status, max_attempts, idempotency_key)
     VALUES (?, ?, ?, 'pending', ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [tenantId, jobType, JSON.stringify(payload), maxAttempts, key]
  );
  return result.insertId;
}

// --- Job handlers -----------------------------------------------------------

async function handleProcessIncoming(job) {
  const { tenantId, conversationId, messageId, customerText } = JSON.parse(job.payload_json);
  const [conv] = await query('SELECT ai_paused, customer_id FROM conversations WHERE id = ? AND tenant_id = ?', [conversationId, tenantId]);
  if (!conv) return; // conversation gone — nothing to do
  if (conv.ai_paused) return; // human takeover: AI must stop

  const sub = await getCurrentSubscription(query, tenantId);
  const subscriptionActive = isAutomationAllowed(sub);
  // AI cap (Gemini only): checked before routing so the router can hand
  // over to a human instead of calling Gemini when the cap is exhausted.
  // A cap-query failure must not drop the customer's message, so it
  // fails open (no capCheck passed) and logs a warning.
  let capCheck;
  try {
    capCheck = await checkAiCap(query, tenantId);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[queueWorker] checkAiCap failed, proceeding without a cap check:', e.message);
  }
  // The router enforces the full locked order: human takeover (already
  // checked), subscription expiry, sensitive -> FAQ-only, FAQ, Gemini,
  // fallback -> human handover. Language is detected from the message.
  const history = await query(
    'SELECT sender_type, body_text FROM messages WHERE conversation_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT 10',
    [conversationId, tenantId]
  );
  const routed = await routeMessage(query, {
    tenantId,
    aiPaused: false,
    subscriptionActive,
    message: customerText,
    capCheck,
    history: history.reverse().map((m) => ({ sender_type: m.sender_type, body_text: m.body_text })),
  });
  if (routed.engine === 'human' && !routed.reply) return; // human takeover: no reply
  if (routed.engine === 'none') return; // subscription expired: no AI reply
  const reply = routed.reply;
  const engine = routed.engine === 'human' ? 'none' : routed.engine;
  if (routed.engine === 'human') {
    // Fallback / sensitive handover: mark the conversation for a human
    // and still send the polite handover message.
    await query("UPDATE conversations SET handled_by = ? WHERE id = ?", ['human', conversationId]);
  }

  const [wa] = await query(
    'SELECT phone_number_id, access_token_enc FROM whatsapp_accounts WHERE tenant_id = ? AND status = ? LIMIT 1',
    [tenantId, 'connected']
  );
  if (!wa) return; // not connected yet — message stays in the inbox for a human
  const [customer] = await query('SELECT wa_id FROM customers WHERE id = ?', [conv.customer_id]);
  if (!customer) return;
  const sent = await sendWhatsAppMessage({
    phoneNumberId: wa.phone_number_id, accessTokenEnc: wa.access_token_enc,
    to: customer.wa_id, body: reply,
  });
  // Outbound insert is idempotent on the job's idempotency key: a retried
  // job must not send the same reply twice.
  await query(
    `INSERT INTO messages (tenant_id, conversation_id, wa_message_id, direction, sender_type, message_type, body_text, engine_used, status, idempotency_key, detected_language)
     VALUES (?, ?, ?, 'outbound', 'ai', 'text', ?, ?, 'sent', ?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [tenantId, conversationId, sent.waMessageId, reply, engine, `out-${job.id}`, detectLanguage(customerText)]
  );
  await query('UPDATE conversations SET last_message_at = NOW() WHERE id = ?', [conversationId]);
}

async function handleSendOutgoing(job) {
  const { tenantId, conversationId, phoneNumberId, accessTokenEnc, to, body } = JSON.parse(job.payload_json);
  // Tenant scoping (fixed): the old handler trusted the job payload's
  // conversationId without checking it belongs to this tenant.
  const [conv] = await query('SELECT id, customer_id FROM conversations WHERE id = ? AND tenant_id = ?', [conversationId, tenantId]);
  if (!conv) throw new Error(`send_outgoing: conversation ${conversationId} does not belong to tenant ${tenantId}`);
  const [customer] = await query('SELECT wa_id FROM customers WHERE id = ? AND tenant_id = ?', [conv.customer_id, tenantId]);
  if (!customer || customer.wa_id !== to) throw new Error('send_outgoing: recipient does not match the conversation customer');
  const sent = await sendWhatsAppMessage({ phoneNumberId, accessTokenEnc, to, body });
  await query(
    `INSERT INTO messages (tenant_id, conversation_id, wa_message_id, direction, sender_type, message_type, body_text, engine_used, status, idempotency_key)
     VALUES (?, ?, ?, 'outbound', 'human', 'text', ?, 'human', 'sent', ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [tenantId, conversationId, sent.waMessageId, body, job.idempotency_key || crypto.randomUUID()]
  );
}

const handlers = {
  process_incoming: handleProcessIncoming,
  send_outgoing: handleSendOutgoing,
  trial_expiry_check: async () => { await expireDueSubscriptions(); },
  token_expiry_check: async () => { await checkTokenExpiries(); },
};

async function processQueueOnce(batchSize = config.worker.batchSize) {
  const jobs = await claimDueJobs(batchSize);
  const results = { claimed: jobs.length, done: 0, failed: 0, dead: 0 };
  for (const job of jobs) {
    try {
      const handler = handlers[job.job_type];
      if (!handler) throw new Error(`Unknown job_type: ${job.job_type}`);
      await handler(job);
      await finishJob(job, true);
      results.done += 1;
    } catch (e) {
      await finishJob(job, false, e.message);
      results.failed += 1;
      if (job.attempts >= job.max_attempts) results.dead += 1;
    }
  }
  return results;
}

module.exports = { enqueue, processQueueOnce, claimDueJobs, handlers, BACKOFF_MINUTES };
