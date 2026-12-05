// Owner dashboard — flat shape matching the frontend's DashboardStats
// (frontend/src/api/types.ts). The old backend only exposed
// GET /api/tenants/me/dashboard with a different shape, so the frontend's
// GET /api/dashboard call had no matching route at all (contract bug,
// found during dedup). This route is the canonical dashboard endpoint;
// tenants/me/dashboard is kept as an alias for backwards compatibility.
const express = require('express');
const { query } = require('../db/pool');
const billing = require('../services/billing');

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const t = req.tenantId;
    const [[conv], [today], [ai], [human], [unanswered], [cust], [aiUsage], [waUsage], sub] = await Promise.all([
      query('SELECT COUNT(*) AS n FROM conversations WHERE tenant_id = ?', [t]),
      query('SELECT COUNT(*) AS n FROM conversations WHERE tenant_id = ? AND DATE(created_at) = CURDATE()', [t]),
      query("SELECT COUNT(*) AS n FROM messages WHERE tenant_id = ? AND sender_type = 'ai'", [t]),
      query("SELECT COUNT(*) AS n FROM messages WHERE tenant_id = ? AND sender_type = 'human'", [t]),
      query("SELECT COUNT(*) AS n FROM conversations WHERE tenant_id = ? AND unread_count > 0 AND handled_by = 'ai'", [t]),
      query('SELECT COUNT(*) AS n FROM customers WHERE tenant_id = ?', [t]),
      query('SELECT COALESCE(SUM(requests), 0) AS n FROM ai_usage WHERE tenant_id = ?', [t]),
      query('SELECT COALESCE(SUM(delivered_service_messages + marketing_messages + utility_messages + auth_messages), 0) AS n FROM whatsapp_usage WHERE tenant_id = ?', [t]),
      billing.getCurrentSubscription(query, t),
    ]);
    const status = billing.subscriptionStatusForOwner(sub);
    res.json({
      totalConversations: Number(conv.n), todayConversations: Number(today.n),
      aiReplies: Number(ai.n), humanReplies: Number(human.n), unanswered: Number(unanswered.n),
      totalCustomers: Number(cust.n), aiUsage: Number(aiUsage.n), whatsappUsage: Number(waUsage.n),
      trialDaysLeft: status.days_remaining, subscriptionStatus: sub ? sub.status : 'none',
    });
  } catch (e) { next(e); }
});

module.exports = router;
