// Super Admin (role-gated, tenant_id NULL). Aggregate counts only by default.
// Viewing a tenant's customer messages requires an explicit support action,
// logged in audit_logs. No bulk export of customer data is provided here.
const express = require('express');
const { query } = require('../db/pool');
const billing = require('../services/billing');
const { ApiError } = require('../utils/helpers');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();

router.get('/overview', async (req, res, next) => {
  try {
    const [[tenants], [trial], [paid], [expired], [wa], [jobs], [failed]] = await Promise.all([
      query("SELECT COUNT(*) AS n FROM tenants WHERE status = 'active'"),
      query("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'trial'"),
      query("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'active'"),
      query("SELECT COUNT(*) AS n FROM subscriptions WHERE status = 'expired'"),
      query("SELECT COUNT(*) AS n FROM whatsapp_accounts WHERE status = 'connected'"),
      query("SELECT COUNT(*) AS n FROM jobs WHERE status = 'pending'"),
      query('SELECT COUNT(*) AS n FROM failed_webhooks WHERE created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)'),
    ]);
    const [revenue] = await query(
      "SELECT COALESCE(SUM(amount_pkr), 0) AS total FROM payments WHERE status = 'approved'"
    );
    res.json({ data: {
      totalBusinesses: tenants.n, trialAccounts: trial.n, paidAccounts: paid.n,
      expiredAccounts: expired.n, connectedWhatsAppNumbers: wa.n,
      pendingJobs: jobs.n, failedWebhooks24h: failed.n, revenuePkr: Number(revenue.total),
    } });
  } catch (e) { next(e); }
});

router.get('/tenants', async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT t.id, t.business_name, t.industry, t.status, t.created_at,
              s.status AS subscription_status, s.ends_at, p.name AS plan_name
       FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id = t.id
       LEFT JOIN plans p ON p.id = s.plan_id
       ORDER BY t.created_at DESC LIMIT 100`
    );
    res.json({ data: rows });
  } catch (e) { next(e); }
});

// Manual payment approvals queue.
router.get('/payments', async (req, res, next) => {
  try {
    const status = req.query.status || 'pending';
    const rows = await query(
      `SELECT pay.*, t.business_name, p.name AS plan_name
       FROM payments pay JOIN tenants t ON t.id = pay.tenant_id JOIN plans p ON p.id = pay.plan_id
       WHERE pay.status = ? ORDER BY pay.created_at ASC LIMIT 100`,
      [status]
    );
    res.json({ data: rows });
  } catch (e) { next(e); }
});

// Approve a payment -> activates the subscription for the chosen period.
// Canonical path: services/billing.js approvePayment (transactional).
// The old inline version updated the subscription directly and ignored
// trial_used, period extension and downgrade rules — fixed by routing
// through billing.js.
router.post('/payments/:id/approve', async (req, res, next) => {
  try {
    const { payment, subscription } = await billing.approvePayment(
      Number(req.params.id), req.user.id, req.body.reviewNote || null
    );
    await auditLog({ tenantId: payment.tenant_id, userId: req.user.id, action: 'payment_approved', entityType: 'payment', entityId: payment.id });
    res.json({ data: { id: payment.id, status: 'approved', subscription } });
  } catch (e) {
    if (e.message && (e.message.startsWith('PAYMENT_NOT_FOUND') || e.message.startsWith('PAYMENT_ALREADY_REVIEWED'))) {
      return next(new ApiError(404, e.message));
    }
    next(e);
  }
});

router.post('/payments/:id/reject', async (req, res, next) => {
  try {
    // Rejecting without a reason was allowed before — the canonical
    // billing rule requires one (ported from archived billing/payments.ts).
    const payment = await billing.rejectPayment(Number(req.params.id), req.user.id, req.body.reviewNote || req.body.reason || '');
    await auditLog({ tenantId: payment.tenant_id, userId: req.user.id, action: 'payment_rejected', entityType: 'payment', entityId: payment.id });
    res.json({ data: { id: payment.id, status: 'rejected' } });
  } catch (e) {
    if (e.message && e.message.startsWith('REJECT_REASON_REQUIRED')) return next(new ApiError(400, e.message));
    if (e.message && (e.message.startsWith('PAYMENT_NOT_FOUND') || e.message.startsWith('PAYMENT_ALREADY_REVIEWED'))) {
      return next(new ApiError(404, e.message));
    }
    next(e);
  }
});

// Plan prices are configurable here (Admin Panel), not by tenants.
router.patch('/plans/:id', async (req, res, next) => {
  try {
    const fields = ['name', 'price_pkr_monthly', 'ai_messages_per_month', 'conversations_per_month', 'is_active']
      .filter((f) => req.body[f] !== undefined);
    if (!fields.length) throw new ApiError(400, 'No valid fields provided');
    await query(
      `UPDATE plans SET ${fields.map((f) => `\`${f}\` = ?`).join(', ')} WHERE id = ?`,
      [...fields.map((f) => req.body[f]), req.params.id]
    );
    await auditLog({ userId: req.user.id, action: 'plan_updated', entityType: 'plan', entityId: Number(req.params.id) });
    const [plan] = await query('SELECT * FROM plans WHERE id = ?', [req.params.id]);
    res.json({ data: plan });
  } catch (e) { next(e); }
});

router.get('/failed-webhooks', async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM failed_webhooks ORDER BY created_at DESC LIMIT 100');
    res.json({ data: rows });
  } catch (e) { next(e); }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const rows = await query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100');
    res.json({ data: rows });
  } catch (e) { next(e); }
});

module.exports = router;
