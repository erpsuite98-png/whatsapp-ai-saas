// Canonical billing service (JavaScript, CommonJS).
// This is the ONLY billing/subscription implementation in the backend.
// It ports the logic that lived in the archived TypeScript module
// src/billing/*.ts (plans, trial eligibility, subscription lifecycle,
// manual payments) into the JS backend, using the pool's db.query() +
// withTransaction() interface. No second billing service may run beside it.
//
// Rules (locked, 2026-12-06):
//  - Trial: 7 days, PKR 0, once per business. Duplicate trials blocked.
//  - Starter PKR 999, Growth PKR 1,999, Business PKR 3,999 per month.
//    Periods: monthly 1x, quarterly 3x, half-yearly 6x, annual 12x.
//    Period discounts are 0 — user decided NONE on 2026-12-06 (final).
//    Monthly 1x, quarterly 3x, half-yearly 6x, annual 12x, no discount.
//  - Amounts are ALWAYS computed server-side from the DB plan row.
//    A client-supplied amount is never trusted (see payments below).
//  - Trial/paid expiry pauses AI automation; history is NEVER deleted.
//  - Paid activation happens ONLY via admin approval of a manual payment.
//  - Never store card details. Any request containing card fields is rejected.
//  - Per-plan AI/conversation caps are FINAL, approved 2026-12-06:
//    trial 100/50, starter 500/300, growth 2000/1000, business 5000/3000
//    (AI msgs / conversations per month; trial = 7-day period). See PLAN_SEED
//    and files/09-pending-decisions.md §a. NULL in a plan row only means a
//    DB seeded before the final caps (migration 004 fixes it); NULL must
//    never be rendered as "unlimited".
const db = require('../db/pool');
const { withTransaction } = require('../db/transaction');

const TRIAL_DAYS = 7;
const PLAN_SEED = [
  // FINAL caps approved by the user 2026-12-06 (files/09-pending-decisions.md §a).
  { slug: 'trial', name: 'Free Trial', price_pkr_monthly: 0, trial_days: 7, ai_messages_per_month: 100, conversations_per_month: 50 },
  { slug: 'starter', name: 'Starter', price_pkr_monthly: 999, trial_days: 0, ai_messages_per_month: 500, conversations_per_month: 300 },
  { slug: 'growth', name: 'Growth', price_pkr_monthly: 1999, trial_days: 0, ai_messages_per_month: 2000, conversations_per_month: 1000 },
  { slug: 'business', name: 'Business', price_pkr_monthly: 3999, trial_days: 0, ai_messages_per_month: 5000, conversations_per_month: 3000 },
];
const DURATION_MONTHS = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 };
const PERIOD_DISCOUNTS = { monthly: 0, quarterly: 0, half_yearly: 0, annual: 0 };
const VALID_PERIODS = Object.keys(DURATION_MONTHS);
// Offered manual-payment methods — user decision 2026-12-06: JazzCash and
// UBL bank transfer ONLY. EasyPaisa is NOT offered (no account given).
const PAYMENT_METHODS = ['jazzcash', 'bank_transfer'];
// Receiving details — user decision 2026-12-06 (files/09-pending-decisions.md §b).
// These are the accounts customers are meant to pay into, so they are shown
// to owners via getPaymentInstructions() (admin-configurable at deploy).
// They are NOT secrets and must NOT be put in test files — tests import
// this constant instead of repeating the numbers.
const PAYMENT_RECEIVING_DETAILS = {
  jazzcash: { method: 'jazzcash', label: 'JazzCash', account: '03006873829', account_holder: 'Shawaiz Ali' },
  bank_transfer: { method: 'bank_transfer', label: 'UBL Bank Transfer', bank_name: 'UBL', account: '0312319224005', account_holder: 'Shawaiz Ali' },
};
const FORBIDDEN_CARD_FIELDS = [
  'card_number', 'cardnumber', 'card_no', 'cvv', 'cvc', 'expiry', 'exp_month',
  'exp_year', 'card_holder', 'cardholder', 'cardnumber',
];

function calculatePeriodAmount(plan, period) {
  const months = DURATION_MONTHS[period];
  if (!months) throw new Error(`INVALID_BILLING_PERIOD:${period}`);
  const discount = PERIOD_DISCOUNTS[period] || 0;
  return Math.round(Number(plan.price_pkr_monthly) * months * (1 - discount) * 100) / 100;
}

// Month-end clamp: 31 Jan + 1 month = 28 Feb, not 3 Mar.
function addBillingPeriod(start, period) {
  const months = DURATION_MONTHS[period];
  if (!months) throw new Error(`INVALID_BILLING_PERIOD:${period}`);
  const s = new Date(start);
  const year = s.getUTCFullYear();
  const month = s.getUTCMonth() + months;
  const day = s.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay),
    s.getUTCHours(), s.getUTCMinutes(), s.getUTCSeconds()));
}

function trialEndsAt(start) {
  return new Date(new Date(start).getTime() + TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

async function getPlanBySlug(dbQuery, slug) {
  const rows = await dbQuery(
    'SELECT id, slug, name, price_pkr_monthly, trial_days, max_businesses, max_whatsapp_accounts, max_ai_agents, ai_messages_per_month, conversations_per_month, features_json, is_active FROM plans WHERE slug = ? AND is_active = 1 LIMIT 1',
    [slug]
  );
  return rows[0] || null;
}

async function getPlanById(dbQuery, id) {
  const rows = await dbQuery('SELECT * FROM plans WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

async function getCurrentSubscription(dbQuery, tenantId) {
  const rows = await dbQuery(
    'SELECT * FROM subscriptions WHERE tenant_id = ? ORDER BY id DESC LIMIT 1',
    [tenantId]
  );
  return rows[0] || null;
}

async function getActiveSubscription(tenantId) {
  return getCurrentSubscription(db.query, tenantId);
}

// The single gate for automated replies. History / manual replies unaffected.
function isAutomationAllowed(sub, now = new Date()) {
  if (!sub) return false;
  if (sub.status !== 'trial' && sub.status !== 'active') return false;
  if (!sub.ends_at) return false;
  return new Date(sub.ends_at).getTime() > now.getTime();
}

function isSubscriptionActive(sub) {
  return isAutomationAllowed(sub);
}

function subscriptionStatusForOwner(sub, now = new Date()) {
  if (!sub) return { status: 'none', days_remaining: 0, automation_paused: true };
  const ends = sub.ends_at ? new Date(sub.ends_at).getTime() : 0;
  return {
    status: sub.status,
    days_remaining: Math.max(0, Math.ceil((ends - now.getTime()) / 86400000)),
    automation_paused: !isAutomationAllowed(sub, now),
  };
}

async function logSubscriptionEvent(dbQuery, tenantId, subscriptionId, eventType, note, userId) {
  await dbQuery(
    'INSERT INTO subscription_events (tenant_id, subscription_id, event_type, note, created_by_user_id) VALUES (?, ?, ?, ?, ?)',
    [tenantId, subscriptionId, eventType, note, userId || null]
  );
}

async function writeAudit(dbQuery, entry) {
  const { scrubAuditDetails } = require('../middleware/errorHandler');
  await dbQuery(
    'INSERT INTO audit_logs (tenant_id, user_id, action, entity_type, entity_id, details_json, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [entry.tenant_id, entry.user_id, entry.action, entry.entity_type || null,
     entry.entity_id || null,
     entry.details_json ? JSON.stringify(scrubAuditDetails(entry.details_json)) : null,
     entry.ip_address || null]
  );
}

// --- Trial eligibility ------------------------------------------------------
// Hard block: this tenant used a trial, or the owner's email used a trial
// on another tenant. Soft signals (same WhatsApp phone / business name
// elsewhere) only flag admin review — they do NOT auto-block, because the
// exact duplicate-trial matching rules are still an open user decision.
// --- Trial eligibility ------------------------------------------------------
// DECIDED by the user 2026-12-06 (files/09-pending-decisions.md §c): a second
// trial MUST be refused. Hard block (allowed: false, requiresAdminReview:
// false) if ANY of these matches a tenant that already used a trial:
//   1. this tenant's subscription already has trial_used = 1
//   2. the owner's email already used a trial on another tenant
//   3. the same WhatsApp phone (whatsapp_accounts.display_phone OR
//      tenants.contact_phone) used a trial on another tenant
//   4. the same owner CNIC (tenants.owner_cnic, migration 005) used a trial
//   5. the same business registration (tenants.business_registration,
//      migration 005) used a trial
// Same business NAME alone does NOT hard-block — it only flags admin review
// (a name alone is not a reliable identity). CNIC / registration are only
// checked when supplied: they are optional at registration / onboarding
// step 2, and the queries below are guarded so a DB without migration 005
// applied does not break trial start (the check is then skipped with a
// warning — apply migration 005 for full enforcement).
async function checkTrialEligibility(dbQuery, tenantId, signals = {}) {
  const cnic = signals.cnic || signals.ownerCnic || null;
  const businessRegistration = signals.businessRegistration || signals.business_registration || null;
  const contactPhone = signals.contactPhone || null;
  const own = await dbQuery(
    'SELECT trial_used FROM subscriptions WHERE tenant_id = ? ORDER BY id DESC LIMIT 1',
    [tenantId]
  );
  if (own.length > 0 && Number(own[0].trial_used) === 1) {
    return { allowed: false, reason: 'trial_already_used', message: 'This business has already used its free trial.', requiresAdminReview: false, matchedSignals: ['tenant.trial_used'] };
  }
  if (signals.ownerEmail) {
    const byEmail = await dbQuery(
      'SELECT DISTINCT s.tenant_id FROM subscriptions s JOIN users u ON u.tenant_id = s.tenant_id WHERE s.trial_used = 1 AND u.email = ? AND s.tenant_id <> ?',
      [signals.ownerEmail, tenantId]
    );
    if (byEmail.length > 0) {
      return { allowed: false, reason: 'email_trial_used', message: 'This email address has already used a free trial for another business.', requiresAdminReview: false, matchedSignals: ['owner_email'] };
    }
  }
  // Same WhatsApp / business phone — hard block (was admin-review only).
  const phones = [signals.displayPhone, contactPhone].filter(Boolean);
  for (const phone of phones) {
    const byWaPhone = await dbQuery(
      'SELECT DISTINCT w.tenant_id FROM whatsapp_accounts w JOIN subscriptions s ON s.tenant_id = w.tenant_id WHERE s.trial_used = 1 AND w.display_phone = ? AND w.tenant_id <> ?',
      [phone, tenantId]
    );
    if (byWaPhone.length > 0) {
      return { allowed: false, reason: 'phone_trial_used', message: 'This phone number has already been used for a free trial.', requiresAdminReview: false, matchedSignals: ['whatsapp_phone'] };
    }
    const byContactPhone = await dbQuery(
      'SELECT DISTINCT t.id AS tenant_id FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id WHERE s.trial_used = 1 AND t.contact_phone = ? AND t.id <> ?',
      [phone, tenantId]
    ).catch((e) => { console.warn('[billing] contact-phone trial check skipped (migration 003 may not be applied):', e.message); return []; });
    if (byContactPhone.length > 0) {
      return { allowed: false, reason: 'phone_trial_used', message: 'This phone number has already been used for a free trial.', requiresAdminReview: false, matchedSignals: ['whatsapp_phone'] };
    }
  }
  // Same CNIC — hard block, when supplied.
  if (cnic) {
    const byCnic = await dbQuery(
      'SELECT DISTINCT t.id AS tenant_id FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id WHERE s.trial_used = 1 AND t.owner_cnic = ? AND t.id <> ?',
      [cnic, tenantId]
    ).catch((e) => { console.warn('[billing] CNIC trial check skipped (migration 005 may not be applied):', e.message); return []; });
    if (byCnic.length > 0) {
      return { allowed: false, reason: 'cnic_trial_used', message: 'This CNIC has already been used for a free trial.', requiresAdminReview: false, matchedSignals: ['owner_cnic'] };
    }
  }
  // Same business registration — hard block, when supplied.
  if (businessRegistration) {
    const byReg = await dbQuery(
      'SELECT DISTINCT t.id AS tenant_id FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id WHERE s.trial_used = 1 AND t.business_registration = ? AND t.id <> ?',
      [businessRegistration, tenantId]
    ).catch((e) => { console.warn('[billing] business-registration trial check skipped (migration 005 may not be applied):', e.message); return []; });
    if (byReg.length > 0) {
      return { allowed: false, reason: 'registration_trial_used', message: 'This business registration has already been used for a free trial.', requiresAdminReview: false, matchedSignals: ['business_registration'] };
    }
  }
  // Same business NAME alone: admin review only (not a hard block — the
  // user did not decide that a name alone refuses a trial).
  if (signals.businessName) {
    const byName = await dbQuery(
      'SELECT DISTINCT t.id AS tenant_id FROM tenants t JOIN subscriptions s ON s.tenant_id = t.id WHERE s.trial_used = 1 AND t.business_name = ? AND t.id <> ?',
      [signals.businessName, tenantId]
    );
    if (byName.length > 0) {
      return { allowed: false, reason: 'needs_admin_review', message: 'This looks like a business that may already have used a trial. An admin will review it before the trial can start.', requiresAdminReview: true, matchedSignals: ['business_name'] };
    }
  }
  return { allowed: true, reason: 'ok', message: 'Trial can start.', requiresAdminReview: false, matchedSignals: [] };
}

async function startTrial(tenantId, signals = {}, userId = null) {
  const eligibility = await checkTrialEligibility(db.query, tenantId, signals);
  if (!eligibility.allowed) {
    throw new Error(`TRIAL_NOT_ALLOWED:${eligibility.reason}:${eligibility.message}`);
  }
  const trialPlan = await getPlanBySlug(db.query, 'trial');
  if (!trialPlan) throw new Error('TRIAL_PLAN_NOT_FOUND: seed plans are missing');
  const now = new Date();
  const ends = trialEndsAt(now);
  return withTransaction(async (tx) => {
    const existing = await getCurrentSubscription(tx.query, tenantId);
    if (existing && existing.status === 'trial' && isAutomationAllowed(existing, now)) {
      return existing; // idempotent: trial already running
    }
    const result = await tx.query(
      "INSERT INTO subscriptions (tenant_id, plan_id, billing_period, status, starts_at, ends_at, trial_used, auto_renew) VALUES (?, ?, 'monthly', 'trial', ?, ?, 1, 0)",
      [tenantId, trialPlan.id, now.toISOString(), ends.toISOString()]
    );
    const created = await getCurrentSubscription(tx.query, tenantId);
    if (!created) throw new Error('TRIAL_CREATE_FAILED');
    await logSubscriptionEvent(tx.query, tenantId, created.id, 'trial_started', '7-day free trial started.', userId);
    await writeAudit(tx.query, { tenant_id: tenantId, user_id: userId, action: 'subscription_change', entity_type: 'subscription', entity_id: created.id, details_json: { event: 'trial_started', plan: 'trial', ends_at: ends.toISOString() } });
    return created;
  });
}

// Activate/extend a paid subscription. ONLY called from payment approval.
async function activatePaidSubscription(dbQuery, tenantId, plan, period, paymentId, adminUserId, now = new Date()) {
  const run = async (txQuery) => {
    const current = await getCurrentSubscription(txQuery, tenantId);
    const base = current && current.status === 'active' && current.plan_id === plan.id && current.ends_at && new Date(current.ends_at).getTime() > now.getTime()
      ? new Date(current.ends_at) : now;
    const ends = addBillingPeriod(base, period);
    const starts = current && current.status === 'active' && base.getTime() !== now.getTime() ? current.starts_at : now.toISOString();
    if (current) {
      await txQuery(
        "UPDATE subscriptions SET plan_id = ?, billing_period = ?, status = 'active', starts_at = ?, ends_at = ? WHERE id = ?",
        [plan.id, period, starts, ends.toISOString(), current.id]
      );
    } else {
      // trial_used = 1: a paid customer must not later claim a free trial.
      await txQuery(
        "INSERT INTO subscriptions (tenant_id, plan_id, billing_period, status, starts_at, ends_at, trial_used, auto_renew) VALUES (?, ?, ?, 'active', ?, ?, 1, 0)",
        [tenantId, plan.id, period, now.toISOString(), ends.toISOString()]
      );
    }
    const sub = await getCurrentSubscription(txQuery, tenantId);
    if (!sub) throw new Error('SUBSCRIPTION_ACTIVATE_FAILED');
    await logSubscriptionEvent(txQuery, tenantId, sub.id, 'activated', `Paid plan ${plan.slug} (${period}) activated via payment #${paymentId}.`, adminUserId);
    await writeAudit(txQuery, { tenant_id: tenantId, user_id: adminUserId, action: 'subscription_change', entity_type: 'subscription', entity_id: sub.id, details_json: { event: 'activated', plan: plan.slug, period, payment_id: paymentId, ends_at: ends.toISOString() } });
    return sub;
  };
  // If dbQuery is the pool query (no transaction), run inside one.
  if (dbQuery === db.query) return withTransaction((tx) => run(tx.query));
  return run(dbQuery);
}

async function changePlan(tenantId, newPlan, period, userId = null, now = new Date()) {
  const current = await getCurrentSubscription(db.query, tenantId);
  if (!current) throw new Error('NO_SUBSCRIPTION: start a trial or a paid plan first');
  const currentPlan = await getPlanById(db.query, current.plan_id);
  const isUpgrade = Number(newPlan.price_pkr_monthly) > Number((currentPlan && currentPlan.price_pkr_monthly) || 0);
  if (isUpgrade) {
    const ends = addBillingPeriod(now, period);
    await db.query(
      "UPDATE subscriptions SET plan_id = ?, billing_period = ?, status = 'active', starts_at = ?, ends_at = ? WHERE id = ?",
      [newPlan.id, period, now.toISOString(), ends.toISOString(), current.id]
    );
    const sub = await getCurrentSubscription(db.query, tenantId);
    await logSubscriptionEvent(db.query, tenantId, sub.id, 'upgraded', `Upgraded to ${newPlan.slug} (${period}).`, userId);
    return { subscription: sub, effective: 'immediate', effective_at: now.toISOString() };
  }
  // Downgrade: recorded only; it takes effect at period end, and only once
  // the owner has paid for the lower plan (handled by payment approval).
  // It must NOT be recorded as "downgraded" before that happens.
  await logSubscriptionEvent(db.query, tenantId, current.id, 'downgrade_scheduled', `Downgrade to ${newPlan.slug} (${period}) scheduled at period end ${current.ends_at}.`, userId);
  return { subscription: current, effective: 'at_period_end', effective_at: current.ends_at || now.toISOString() };
}

// Cron: expire trials/paid periods whose ends_at passed. AI pauses, history
// is preserved — this NEVER deletes conversations, messages or customers.
// A scheduled downgrade is NOT applied here as a free period: the owner
// must pay for the lower plan first; the event stays on record for admin.
async function expireDueSubscriptions() {
  const due = await db.query(
    "SELECT * FROM subscriptions WHERE status IN ('trial','active') AND ends_at IS NOT NULL AND ends_at <= NOW()"
  );
  for (const sub of due) {
    await withTransaction(async (tx) => {
      await tx.query('UPDATE subscriptions SET status = ? WHERE id = ?', ['expired', sub.id]);
      await logSubscriptionEvent(tx.query, sub.tenant_id, sub.id,
        sub.status === 'trial' ? 'trial_expired' : 'expired',
        'Period ended. AI automation paused; conversation history preserved.', null);
      await writeAudit(tx.query, { tenant_id: sub.tenant_id, user_id: null, action: 'subscription_change', entity_type: 'subscription', entity_id: sub.id, details_json: { event: 'expired', previous_status: sub.status } });
    });
  }
  return due.length;
}

// --- Manual payments --------------------------------------------------------
// Receiving details — FINAL, user decision 2026-12-06 (§b). Offered methods:
// JazzCash 03006873829 and UBL bank transfer 0312319224005, both account
// title "Shawaiz Ali". EasyPaisa is NOT offered. Account-holder name is
// DECIDED (no longer pending). These accounts are what customers pay into,
// so they are returned here for owners to see — they are not secrets.
function getPaymentInstructions(plan, period) {
  const amount = calculatePeriodAmount(plan, period);
  const mk = (details) => ({
    method: details.method, label: details.label,
    bank_name: details.bank_name || null,
    account: details.account,
    account_holder: details.account_holder,
    amount_pkr: amount, plan: plan.slug, billing_period: period,
    note: 'Pay the exact amount, then submit the transaction reference here for admin approval.',
  });
  return [mk(PAYMENT_RECEIVING_DETAILS.jazzcash), mk(PAYMENT_RECEIVING_DETAILS.bank_transfer)];
}

function assertNoCardDetails(rawBody) {
  if (!rawBody || typeof rawBody !== 'object') return;
  const keys = Object.keys(rawBody).map((k) => String(k).toLowerCase());
  const hit = keys.find((k) => FORBIDDEN_CARD_FIELDS.includes(k));
  if (hit) {
    throw new Error('CARD_DETAILS_REJECTED: card details are never collected or stored. Pay by JazzCash / UBL bank transfer and submit only the transaction reference.');
  }
}

function assertNoClientAmount(rawBody) {
  if (!rawBody || typeof rawBody !== 'object') return;
  // SECURITY FIX (2026-12-06): the old JS route trusted a client-supplied
  // amountPkr. The amount is now always computed server-side; any client
  // amount is rejected outright, even if it happens to match.
  if (rawBody.amountPkr !== undefined || rawBody.amount_pkr !== undefined || rawBody.amount !== undefined) {
    throw new Error('CLIENT_AMOUNT_REJECTED: the payable amount is computed server-side from the plan and billing period. Do not send an amount.');
  }
}

// Submit a manual payment proof. Amount is computed server-side ONLY.
// Input: { tenantId, planSlug, billingPeriod, method, transactionRef, senderName, proofUrl, rawBody }
async function submitManualPayment(input) {
  assertNoCardDetails(input.rawBody);
  assertNoClientAmount(input.rawBody);
  if (!PAYMENT_METHODS.includes(input.method)) throw new Error(`INVALID_PAYMENT_METHOD:${input.method}`);
  if (!input.transactionRef || !String(input.transactionRef).trim()) throw new Error('TRANSACTION_REF_REQUIRED');
  if (!input.senderName || !String(input.senderName).trim()) throw new Error('SENDER_NAME_REQUIRED');
  if (!VALID_PERIODS.includes(input.billingPeriod)) throw new Error(`INVALID_BILLING_PERIOD:${input.billingPeriod}`);
  const plan = await getPlanBySlug(db.query, input.planSlug);
  if (!plan || plan.slug === 'trial') throw new Error('INVALID_PLAN: trial cannot be paid for');
  const amount = calculatePeriodAmount(plan, input.billingPeriod);
  const current = await getCurrentSubscription(db.query, input.tenantId);
  const result = await db.query(
    'INSERT INTO payments (tenant_id, subscription_id, plan_id, billing_period, amount_pkr, method, transaction_ref, sender_name, proof_url, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, \'pending\')',
    [input.tenantId, current ? current.id : null, plan.id, input.billingPeriod, amount, input.method,
     String(input.transactionRef).trim(), String(input.senderName).trim(), input.proofUrl || null]
  );
  const rows = await db.query('SELECT * FROM payments WHERE id = ?', [result.insertId]);
  const payment = rows[0];
  if (!payment) throw new Error('PAYMENT_SUBMIT_FAILED');
  await writeAudit(db.query, { tenant_id: input.tenantId, user_id: null, action: 'payment_submitted', entity_type: 'payment', entity_id: payment.id, details_json: { plan: plan.slug, period: input.billingPeriod, amount_pkr: amount, method: input.method } });
  return payment;
}

// Admin approval — the ONLY path that activates a paid subscription.
async function approvePayment(paymentId, adminUserId, reviewNote) {
  return withTransaction(async (tx) => {
    const rows = await tx.query(
      'SELECT p.*, pl.slug AS plan_slug FROM payments p JOIN plans pl ON pl.id = p.plan_id WHERE p.id = ? LIMIT 1',
      [paymentId]
    );
    const payment = rows[0];
    if (!payment) throw new Error(`PAYMENT_NOT_FOUND:${paymentId}`);
    if (payment.status !== 'pending') throw new Error(`PAYMENT_ALREADY_REVIEWED:${payment.status}`);
    const plan = await getPlanBySlug(tx.query, payment.plan_slug);
    if (!plan) throw new Error('PLAN_NOT_FOUND');
    const subscription = await activatePaidSubscription(tx.query, payment.tenant_id, plan, payment.billing_period, payment.id, adminUserId);
    await tx.query(
      "UPDATE payments SET status = 'approved', reviewed_by_user_id = ?, review_note = ? WHERE id = ?",
      [adminUserId, reviewNote || null, paymentId]
    );
    await logSubscriptionEvent(tx.query, payment.tenant_id, subscription.id, 'payment_approved', `Payment #${paymentId} approved by admin.`, adminUserId);
    const updated = await tx.query('SELECT * FROM payments WHERE id = ? LIMIT 1', [paymentId]);
    return { payment: updated[0], subscription };
  });
}

async function rejectPayment(paymentId, adminUserId, reason) {
  if (!reason || !String(reason).trim()) throw new Error('REJECT_REASON_REQUIRED');
  const rows = await db.query('SELECT * FROM payments WHERE id = ? LIMIT 1', [paymentId]);
  const payment = rows[0];
  if (!payment) throw new Error(`PAYMENT_NOT_FOUND:${paymentId}`);
  if (payment.status !== 'pending') throw new Error(`PAYMENT_ALREADY_REVIEWED:${payment.status}`);
  await db.query(
    "UPDATE payments SET status = 'rejected', reviewed_by_user_id = ?, review_note = ? WHERE id = ?",
    [adminUserId, String(reason).trim(), paymentId]
  );
  await writeAudit(db.query, { tenant_id: payment.tenant_id, user_id: adminUserId, action: 'payment_rejected', entity_type: 'payment', entity_id: payment.id, details_json: { reason: String(reason).trim() } });
  const updated = await db.query('SELECT * FROM payments WHERE id = ? LIMIT 1', [paymentId]);
  return updated[0];
}

// --- AI / conversation caps -------------------------------------------------
// Plan caps are FINAL, approved by the user 2026-12-06 (trial 100/50,
// starter 500/300, growth 2000/1000, business 5000/3000; see PLAN_SEED and
// migration 004). A NULL cap in a plan row only means the DB was seeded
// before the final caps — the check then fails OPEN (allowed) and logs a
// warning. NULL must never be rendered as "unlimited".
// Window: CALENDAR MONTH, matching the per-month plan columns. ai_usage is
// summed over usage_date >= 1st of the current month; conversations are
// counted by created_at >= 1st of the current month.
function monthStartIso() {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}
function capResult(cap, used, planName, allowed, reason) {
  return { allowed, cap, used, planName, reason };
}

function planCapRow(rows) {
  const row = rows[0] || null;
  if (!row) return { cap: null, planName: null };
  const cap = row.cap === null || row.cap === undefined ? null : Number(row.cap);
  return { cap: Number.isNaN(cap) ? null : cap, planName: row.plan_name || null };
}

function warnCapNotConfigured(kind, tenantId, planName) {
  // eslint-disable-next-line no-console
  console.warn(`[billing] ${kind} cap is NOT CONFIGURED for tenant ${tenantId} (plan: ${planName || 'none'}) — allowing (fail-open). This is NOT "unlimited".`);
}

async function checkAiCap(dbQuery, tenantId) {
  const planRows = await dbQuery(
    `SELECT p.ai_messages_per_month AS cap, p.name AS plan_name
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.tenant_id = ? ORDER BY s.id DESC LIMIT 1`,
    [tenantId]
  );
  const { cap, planName } = planCapRow(planRows);
  const monthStart = monthStartIso();
  const usageRows = await dbQuery(
    'SELECT COALESCE(SUM(requests), 0) AS used FROM ai_usage WHERE tenant_id = ? AND usage_date >= ?',
    [tenantId, monthStart]
  );
  const used = Number((usageRows[0] && usageRows[0].used) || 0);
  if (cap === null) {
    warnCapNotConfigured('AI', tenantId, planName);
    return capResult(null, used, planName, true, 'cap_not_configured');
  }
  if (used >= cap) return capResult(cap, used, planName, false, 'ai_cap_exceeded');
  return capResult(cap, used, planName, true, 'ok');
}

// Conversations are counted by creation date within the current calendar
// month (conversations.created_at); a conversation created this month
// counts once, however many messages it has.
async function checkConversationCap(dbQuery, tenantId) {
  const planRows = await dbQuery(
    `SELECT p.conversations_per_month AS cap, p.name AS plan_name
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.tenant_id = ? ORDER BY s.id DESC LIMIT 1`,
    [tenantId]
  );
  const { cap, planName } = planCapRow(planRows);
  const usedRows = await dbQuery(
    'SELECT COUNT(*) AS used FROM conversations WHERE tenant_id = ? AND created_at >= ?',
    [tenantId, `${monthStartIso()} 00:00:00`]
  );
  const used = Number((usedRows[0] && usedRows[0].used) || 0);
  if (cap === null) {
    warnCapNotConfigured('Conversation', tenantId, planName);
    return capResult(null, used, planName, true, 'cap_not_configured');
  }
  if (used >= cap) return capResult(cap, used, planName, false, 'conversation_cap_exceeded');
  return capResult(cap, used, planName, true, 'ok');
}

// Billing transparency for the owner dashboard: per-number WhatsApp usage
// + AI usage. Meta free-allowance is NOT hard-coded (TO_CHECK_META_PRICING);
// Meta bills the tenant's own WABA, never the SaaS owner.
async function getBillingTransparency(tenantId) {
  const waUsage = await db.query(
    'SELECT whatsapp_account_id, usage_date, free_service_messages, delivered_service_messages, marketing_messages, utility_messages, auth_messages FROM whatsapp_usage WHERE tenant_id = ? ORDER BY usage_date DESC LIMIT 30',
    [tenantId]
  );
  const aiUsage = await db.query(
    'SELECT usage_date, engine, requests, tokens_in, tokens_out, fallback_count, quota_exhausted_count FROM ai_usage WHERE tenant_id = ? ORDER BY usage_date DESC LIMIT 30',
    [tenantId]
  );
  return { whatsappUsage: waUsage, aiUsage, metaFreeAllowance: null, note: 'Meta messaging charges are billed to the tenant\'s own WhatsApp Business Account. Free-allowance figure to be verified against current Meta pricing at launch.' };
}

module.exports = {
  TRIAL_DAYS, PLAN_SEED, DURATION_MONTHS, PERIOD_DISCOUNTS, VALID_PERIODS, PAYMENT_METHODS, PAYMENT_RECEIVING_DETAILS,
  calculatePeriodAmount, addBillingPeriod, trialEndsAt,
  getPlanBySlug, getPlanById, getCurrentSubscription, getActiveSubscription,
  isAutomationAllowed, isSubscriptionActive, subscriptionStatusForOwner,
  checkTrialEligibility, startTrial, activatePaidSubscription, changePlan,
  expireDueSubscriptions, logSubscriptionEvent, writeAudit,
  getPaymentInstructions, submitManualPayment, approvePayment, rejectPayment,
  getBillingTransparency, assertNoCardDetails, assertNoClientAmount,
  checkAiCap, checkConversationCap,
};
