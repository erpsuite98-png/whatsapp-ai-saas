// Conversations + inbox: list, history, manual reply, Pause/Resume AI,
// human handover, internal notes. All scoped to the tenant; a conversation
// belonging to another tenant returns 404.
const express = require('express');
const { query } = require('../db/pool');
const { requireTenantRow, listTenantRows, countTenantRows } = require('../db/tenant');
const { parsePagination, pageResponse, ApiError } = require('../utils/helpers');
const { enqueue } = require('../services/queueWorker');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const { limit, offset, page } = parsePagination(req);
    let where = ''; const params = [];
    if (req.query.unread === '1') { where += ' AND c.unread_count > 0'; }
    if (req.query.handled_by) { where += ' AND c.handled_by = ?'; params.push(req.query.handled_by); }
    if (req.query.q) { where += ' AND cu.display_name LIKE ?'; params.push(`%${req.query.q}%`); }
    const rows = await query(
      `SELECT c.*, cu.wa_id, cu.display_name AS customer_name,
              (SELECT m.body_text FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_message_body,
              (SELECT m.detected_language FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_language
       FROM conversations c JOIN customers cu ON cu.id = c.customer_id
       WHERE c.tenant_id = ? ${where} ORDER BY c.last_message_at DESC LIMIT ? OFFSET ?`,
      [req.tenantId, ...params, limit, offset]
    );
    const total = await countTenantRows('conversations', req.tenantId, { where, params });
    res.json(pageResponse(rows, total, { limit, page }));
  } catch (e) { next(e); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const conv = await requireTenantRow('conversations', req.params.id, req.tenantId);
    const { limit, offset, page } = parsePagination(req);
    const messages = await query(
      'SELECT * FROM messages WHERE conversation_id = ? AND tenant_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [conv.id, req.tenantId, limit, offset]
    );
    const [total] = await query(
      'SELECT COUNT(*) AS total FROM messages WHERE conversation_id = ? AND tenant_id = ?',
      [conv.id, req.tenantId]
    );
    res.json({ data: conv, messages: pageResponse(messages.reverse(), total.total, { limit, page }) });
  } catch (e) { next(e); }
});

// Mark a conversation as read (clears unread badge).
router.post('/:id/read', async (req, res, next) => {
  try {
    await requireTenantRow('conversations', req.params.id, req.tenantId, 'id');
    await query('UPDATE conversations SET unread_count = 0 WHERE id = ? AND tenant_id = ?', [req.params.id, req.tenantId]);
    res.json({ data: { id: Number(req.params.id), unread_count: 0 } });
  } catch (e) { next(e); }
});

// Manual human reply: recorded + queued for sending via the tenant's WhatsApp
// account. The worker sends it; AI is paused for this conversation while a
// human is handling it (handled_by=human).
router.post('/:id/reply', async (req, res, next) => {
  try {
    const conv = await requireTenantRow('conversations', req.params.id, req.tenantId);
    const { body } = req.body;
    if (!body || !String(body).trim()) throw new ApiError(400, 'Reply body is required');
    const [wa] = await query(
      "SELECT phone_number_id, access_token_enc FROM whatsapp_accounts WHERE tenant_id = ? AND status = 'connected' LIMIT 1",
      [req.tenantId]
    );
    if (!wa) throw new ApiError(409, 'WhatsApp is not connected for this business');
    const [customer] = await query('SELECT wa_id FROM customers WHERE id = ?', [conv.customer_id]);
    const jobId = await enqueue(req.tenantId, 'send_outgoing', {
      tenantId: req.tenantId, conversationId: conv.id,
      phoneNumberId: wa.phone_number_id, accessTokenEnc: wa.access_token_enc,
      to: customer.wa_id, body: String(body).trim(),
    });
    await query("UPDATE conversations SET handled_by = 'human', ai_paused = 1 WHERE id = ?", [conv.id]);
    res.status(202).json({ data: { jobId, status: 'queued' } });
  } catch (e) { next(e); }
});

// Pause AI (human takeover) / Resume AI.
router.post('/:id/pause-ai', async (req, res, next) => {
  try {
    await requireTenantRow('conversations', req.params.id, req.tenantId, 'id');
    await query(
      "UPDATE conversations SET ai_paused = 1, handled_by = 'human', paused_by_user_id = ?, paused_at = NOW() WHERE id = ? AND tenant_id = ?",
      [req.user.id, req.params.id, req.tenantId]
    );
    await auditLog({ tenantId: req.tenantId, userId: req.user.id, action: 'ai_pause', entityType: 'conversation', entityId: Number(req.params.id) });
    res.json({ data: { id: Number(req.params.id), ai_paused: 1 } });
  } catch (e) { next(e); }
});

router.post('/:id/resume-ai', async (req, res, next) => {
  try {
    await requireTenantRow('conversations', req.params.id, req.tenantId, 'id');
    await query(
      "UPDATE conversations SET ai_paused = 0, handled_by = 'ai', paused_by_user_id = NULL, paused_at = NULL WHERE id = ? AND tenant_id = ?",
      [req.params.id, req.tenantId]
    );
    await auditLog({ tenantId: req.tenantId, userId: req.user.id, action: 'ai_resume', entityType: 'conversation', entityId: Number(req.params.id) });
    res.json({ data: { id: Number(req.params.id), ai_paused: 0 } });
  } catch (e) { next(e); }
});

// Internal notes — never sent to the customer.
router.get('/:id/notes', async (req, res, next) => {
  try {
    await requireTenantRow('conversations', req.params.id, req.tenantId, 'id');
    const notes = await query(
      'SELECT * FROM internal_notes WHERE conversation_id = ? AND tenant_id = ? ORDER BY created_at DESC',
      [req.params.id, req.tenantId]
    );
    res.json({ data: notes });
  } catch (e) { next(e); }
});

router.post('/:id/notes', async (req, res, next) => {
  try {
    await requireTenantRow('conversations', req.params.id, req.tenantId, 'id');
    if (!req.body.note || !String(req.body.note).trim()) throw new ApiError(400, 'note is required');
    const result = await query(
      'INSERT INTO internal_notes (tenant_id, conversation_id, user_id, note) VALUES (?, ?, ?, ?)',
      [req.tenantId, req.params.id, req.user.id, String(req.body.note).trim()]
    );
    const [note] = await query('SELECT * FROM internal_notes WHERE id = ?', [result.insertId]);
    res.status(201).json({ data: note });
  } catch (e) { next(e); }
});

module.exports = router;
