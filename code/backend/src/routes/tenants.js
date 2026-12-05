// Tenants / business profile (onboarding steps 2–11) + dashboard summary.
// A tenant can only read/update its OWN profile — id must equal req.tenantId.
const express = require('express');
const { query } = require('../db/pool');
const { ApiError } = require('../utils/helpers');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();
const PROFILE_FIELDS = ['business_name', 'industry', 'description', 'address', 'city', 'location_lat', 'location_lng', 'opening_hours_json', 'ai_instructions', 'default_language'];

router.get('/me', async (req, res, next) => {
  try {
    const [tenant] = await query('SELECT * FROM tenants WHERE id = ? LIMIT 1', [req.tenantId]);
    if (!tenant) throw new ApiError(404, 'Business not found');
    res.json({ data: tenant });
  } catch (e) { next(e); }
});

router.patch('/me', async (req, res, next) => {
  try {
    const fields = PROFILE_FIELDS.filter((f) => req.body[f] !== undefined);
    if (!fields.length) throw new ApiError(400, 'No valid fields provided');
    const values = fields.map((f) => (f === 'opening_hours_json' && typeof req.body[f] !== 'string' ? JSON.stringify(req.body[f]) : req.body[f]));
    await query(
      `UPDATE tenants SET ${fields.map((f) => `\`${f}\` = ?`).join(', ')} WHERE id = ?`,
      [...values, req.tenantId]
    );
    const [tenant] = await query('SELECT * FROM tenants WHERE id = ? LIMIT 1', [req.tenantId]);
    await auditLog({ tenantId: req.tenantId, userId: req.user.id, action: 'tenant_update', entityType: 'tenant', entityId: req.tenantId });
    res.json({ data: tenant });
  } catch (e) { next(e); }
});

// Owner dashboard summary — real counts from tenant-scoped tables only.
router.get('/me/dashboard', async (req, res, next) => {
  try {
    const t = req.tenantId;
    const [[conv], [today], [ai], [human], [unanswered], [cust], [sub]] = await Promise.all([
      query('SELECT COUNT(*) AS n FROM conversations WHERE tenant_id = ?', [t]),
      query('SELECT COUNT(*) AS n FROM conversations WHERE tenant_id = ? AND DATE(created_at) = CURDATE()', [t]),
      query("SELECT COUNT(*) AS n FROM messages WHERE tenant_id = ? AND sender_type = 'ai'", [t]),
      query("SELECT COUNT(*) AS n FROM messages WHERE tenant_id = ? AND sender_type = 'human'", [t]),
      query("SELECT COUNT(*) AS n FROM conversations WHERE tenant_id = ? AND unread_count > 0 AND handled_by = 'ai'", [t]),
      query('SELECT COUNT(*) AS n FROM customers WHERE tenant_id = ?', [t]),
      query(`SELECT s.status, s.ends_at, p.name AS plan_name, p.price_pkr_monthly
             FROM subscriptions s JOIN plans p ON p.id = s.plan_id
             WHERE s.tenant_id = ? ORDER BY s.created_at DESC LIMIT 1`, [t]),
    ]);
    res.json({
      data: {
        totalConversations: conv.n, todayConversations: today.n,
        aiReplies: ai.n, humanReplies: human.n, unanswered: unanswered.n,
        totalCustomers: cust.n,
        subscription: sub || null,
        trialDaysRemaining: sub && sub.ends_at ? Math.max(0, Math.ceil((new Date(sub.ends_at) - Date.now()) / 86400000)) : null,
      },
    });
  } catch (e) { next(e); }
});

module.exports = router;
