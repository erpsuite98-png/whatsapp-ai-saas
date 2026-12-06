// Subscriptions + manual payments (tenant side).
// Plans are read-only here; prices are configurable only from Admin Panel.
// Payment submission is proof-only — never card details.
//
// SECURITY FIX (2026-12-06, dedup): the old route trusted a
// client-supplied `amountPkr` and stored it. The amount is now ALWAYS
// computed server-side from the DB plan row and billing period
// (services/billing.js calculatePeriodAmount). Any client-sent amount
// (amountPkr / amount_pkr / amount) is REJECTED with 400, and any card
// field is rejected too. See tests/billing.test.js.
const express = require('express');
const { query } = require('../db/pool');
const billing = require('../services/billing');
const { ApiError } = require('../utils/helpers');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();

router.get('/plans', async (req, res, next) => {
  try {
    const plans = await query("SELECT id, slug, name, price_pkr_monthly, trial_days, features_json FROM plans WHERE is_active = 1 ORDER BY price_pkr_monthly ASC");
    res.json({ data: plans });
  } catch (e) { next(e); }
});

router.get('/current', async (req, res, next) => {
  try {
    const sub = await billing.getCurrentSubscription(query, req.tenantId);
    if (!sub) throw new ApiError(404, 'No subscription found');
    res.json({ data: { ...sub, ...billing.subscriptionStatusForOwner(sub) } });
  } catch (e) { next(e); }
});

// Start the 7-day trial once. Eligibility (duplicate-trial refusal:
// same email / phone / CNIC / business registration) is enforced in
// services/billing.js.
router.post('/trial/start', async (req, res, next) => {
  try {
    // Pass the tenant's stored identity signals when available, so a
    // second trial is refused on phone / CNIC / registration too. If the
    // identity columns do not exist yet (migration 005 not applied), fall
    // back to the email-only check rather than failing the request.
    let signals = { ownerEmail: req.user.email };
    try {
      const rows = await query('SELECT contact_phone, owner_cnic, business_registration FROM tenants WHERE id = ? LIMIT 1', [req.tenantId]);
      if (rows[0]) signals = { ownerEmail: req.user.email, contactPhone: rows[0].contact_phone || null, cnic: rows[0].owner_cnic || null, businessRegistration: rows[0].business_registration || null };
    } catch (e) { console.warn('[subscriptions] tenant identity lookup skipped:', e.message); }
    const sub = await billing.startTrial(req.tenantId, signals, req.user.id);
    res.status(201).json({ data: sub });
  } catch (e) {
    next(e.message && e.message.startsWith('TRIAL_NOT_ALLOWED') ? new ApiError(409, e.message) : e);
  }
});

// Payment instructions: server-computed amount + receiving details
// (JazzCash 03006873829 / UBL 0312319224005, account title Shawaiz Ali —
// user decision 2026-12-06, see services/billing.js).
router.get('/payments/instructions', async (req, res, next) => {
  try {
    const { planSlug, billingPeriod } = req.query;
    if (!planSlug || !billingPeriod) throw new ApiError(400, 'planSlug and billingPeriod are required');
    const plan = await billing.getPlanBySlug(query, planSlug);
    if (!plan) throw new ApiError(404, 'Plan not found');
    res.json({ data: billing.getPaymentInstructions(plan, billingPeriod) });
  } catch (e) { next(e); }
});

router.get('/payments', async (req, res, next) => {
  try {
    const rows = await query(
      'SELECT * FROM payments WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 50',
      [req.tenantId]
    );
    res.json({ data: rows });
  } catch (e) { next(e); }
});

// Submit a manual payment proof for a plan + period. Admin approves it;
// approval activates the subscription (see admin route).
// Body: { planSlug, billingPeriod, method, transactionRef, senderName, proofUrl }
// NOTE: do NOT send amountPkr/amount — it is computed server-side and any
// client amount is rejected. Do NOT send card details — they are rejected.
router.post('/payments', async (req, res, next) => {
  try {
    const { planSlug, planId, billingPeriod, method, transactionRef, senderName, proofUrl } = req.body;
    // Accept planId (old clients) or planSlug; resolve to a slug.
    let slug = planSlug;
    if (!slug && planId) {
      const plan = await billing.getPlanById(query, planId);
      if (!plan) throw new ApiError(404, 'Plan not found');
      slug = plan.slug;
    }
    if (!slug || !method) throw new ApiError(400, 'planSlug (or planId) and method are required');
    const payment = await billing.submitManualPayment({
      tenantId: req.tenantId, planSlug: slug, billingPeriod: billingPeriod || 'monthly',
      method, transactionRef, senderName, proofUrl, rawBody: req.body,
    });
    await auditLog({ tenantId: req.tenantId, userId: req.user.id, action: 'payment_submitted', entityType: 'payment', entityId: payment.id });
    res.status(201).json({ data: payment });
  } catch (e) {
    if (e.message && (e.message.startsWith('CLIENT_AMOUNT_REJECTED') || e.message.startsWith('CARD_DETAILS_REJECTED'))) {
      return next(new ApiError(400, e.message));
    }
    if (e.message && (e.message.startsWith('INVALID_') || e.message.startsWith('TRANSACTION_REF_REQUIRED') || e.message.startsWith('SENDER_NAME_REQUIRED'))) {
      return next(new ApiError(400, e.message));
    }
    next(e);
  }
});

// Billing transparency: per-number WhatsApp usage + AI usage.
router.get('/usage', async (req, res, next) => {
  try {
    res.json({ data: await billing.getBillingTransparency(req.tenantId) });
  } catch (e) { next(e); }
});

module.exports = router;
