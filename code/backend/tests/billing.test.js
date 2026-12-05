// Billing tests — JS port of archived src/billing/__tests__/billing.test.ts
// (10 tests) PLUS the dedup security tests: client-supplied amounts are
// rejected and the amount is always computed server-side.
// Run: node --test tests/   (from code/backend)
// No live MySQL, no network, no real credentials. The fake pool below
// replaces pool.query; billing.js calls db.query() on the pool object,
// so overriding it here works.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
const pool = require('../src/db/pool');
const {
  addBillingPeriod, calculatePeriodAmount, trialEndsAt, isAutomationAllowed,
  checkTrialEligibility, submitManualPayment,
} = require('../src/services/billing');

const PLANS = [
  { id: 1, slug: 'trial', name: 'Free Trial', price_pkr_monthly: 0, trial_days: 7, max_businesses: 1, max_whatsapp_accounts: 1, max_ai_agents: 1, ai_messages_per_month: null, conversations_per_month: null, features_json: null, is_active: true },
  { id: 2, slug: 'starter', name: 'Starter', price_pkr_monthly: 999, trial_days: 0, max_businesses: 1, max_whatsapp_accounts: 1, max_ai_agents: 1, ai_messages_per_month: null, conversations_per_month: null, features_json: null, is_active: true },
  { id: 3, slug: 'growth', name: 'Growth', price_pkr_monthly: 1999, trial_days: 0, max_businesses: 1, max_whatsapp_accounts: 1, max_ai_agents: 1, ai_messages_per_month: null, conversations_per_month: null, features_json: null, is_active: true },
  { id: 4, slug: 'business', name: 'Business', price_pkr_monthly: 3999, trial_days: 0, max_businesses: 1, max_whatsapp_accounts: 1, max_ai_agents: 1, ai_messages_per_month: null, conversations_per_month: null, features_json: null, is_active: true },
];

// Fake pool.query — only the queries the tested functions issue.
function makeFakePool() {
  const state = {
    trialUsedByTenant: new Map(), trialEmailTenants: new Map(),
    trialPhoneTenants: new Map(), trialBusinessTenants: new Map(),
    subscriptions: [], payments: [], nextId: 1,
  };
  async function fakeQuery(sql, params = []) {
    if (sql.includes('SELECT trial_used FROM subscriptions')) {
      const t = state.trialUsedByTenant.get(params[0]);
      return t === undefined ? [] : [{ trial_used: t }];
    }
    if (sql.includes('FROM subscriptions s') && sql.includes('u.email')) {
      const ids = state.trialEmailTenants.get(params[0]) || [];
      return ids.filter((id) => id !== params[1]).map((id) => ({ tenant_id: id }));
    }
    if (sql.includes('FROM whatsapp_accounts w')) {
      const ids = state.trialPhoneTenants.get(params[0]) || [];
      return ids.filter((id) => id !== params[1]).map((id) => ({ tenant_id: id }));
    }
    if (sql.includes('FROM tenants t')) {
      const ids = state.trialBusinessTenants.get(params[0]) || [];
      return ids.filter((id) => id !== params[1]).map((id) => ({ tenant_id: id }));
    }
    if (sql.includes('FROM plans WHERE slug')) return PLANS.filter((p) => p.slug === params[0]);
    if (sql.includes('FROM subscriptions WHERE tenant_id')) return state.subscriptions.filter((s) => s.tenant_id === params[0]);
    if (sql.startsWith('INSERT INTO payments')) {
      const row = { id: state.nextId++, tenant_id: params[0], subscription_id: params[1], plan_id: params[2], billing_period: params[3], amount_pkr: params[4], method: params[5], transaction_ref: params[6], sender_name: params[7], proof_url: params[8], status: 'pending' };
      state.payments.push(row);
      return { insertId: row.id };
    }
    if (sql.includes('FROM payments WHERE tenant_id')) return [...state.payments].reverse();
    if (sql.includes('FROM payments WHERE id = ?')) return state.payments.filter((p) => p.id === params[0]);
    if (sql.startsWith('INSERT INTO audit_logs')) return [];
    throw new Error(`FakePool: unhandled SQL: ${sql.slice(0, 80)}`);
  }
  return { state, fakeQuery };
}

const baseSub = (over = {}) => ({
  id: 1, tenant_id: 1, plan_id: 2, billing_period: 'monthly', status: 'trial',
  starts_at: '2026-12-01T00:00:00.000Z', ends_at: '2026-12-08T00:00:00.000Z',
  trial_used: 1, auto_renew: 0, ...over,
});

test('plans: starter monthly 999, quarterly 2997, annual 11988; business monthly 3999', () => {
  assert.equal(calculatePeriodAmount(PLANS[1], 'monthly'), 999);
  assert.equal(calculatePeriodAmount(PLANS[1], 'quarterly'), 2997);
  assert.equal(calculatePeriodAmount(PLANS[1], 'half_yearly'), 5994);
  assert.equal(calculatePeriodAmount(PLANS[1], 'annual'), 11988);
  assert.equal(calculatePeriodAmount(PLANS[3], 'monthly'), 3999);
  assert.equal(calculatePeriodAmount(PLANS[0], 'monthly'), 0);
});

test('plans: month-end clamps: 31 Jan + 1 month = 28 Feb 2026', () => {
  const end = addBillingPeriod(new Date(Date.UTC(2026, 0, 31)), 'monthly');
  assert.equal(end.toISOString().slice(0, 10), '2026-02-28');
});

test('plans: trial is exactly 7 days', () => {
  const start = new Date(Date.UTC(2026, 11, 6));
  assert.equal(trialEndsAt(start).toISOString().slice(0, 10), '2026-12-13');
});

test('automation gate: allows trial/active before ends_at, blocks expired/cancelled', () => {
  const now = new Date('2026-12-06T00:00:00.000Z');
  assert.equal(isAutomationAllowed(baseSub(), now), true);
  assert.equal(isAutomationAllowed(baseSub({ status: 'expired' }), now), false);
  assert.equal(isAutomationAllowed(baseSub({ status: 'cancelled' }), now), false);
  assert.equal(isAutomationAllowed(baseSub({ ends_at: '2026-12-05T00:00:00.000Z' }), now), false);
  assert.equal(isAutomationAllowed(null, now), false);
});

test('trial: clean tenant can start a trial', async () => {
  const { fakeQuery } = makeFakePool();
  const r = await checkTrialEligibility(fakeQuery, 1, { ownerEmail: 'a@example.com', displayPhone: null, businessName: null, city: null });
  assert.equal(r.allowed, true);
});

test('trial: tenant that already used a trial is hard-blocked', async () => {
  const { state, fakeQuery } = makeFakePool();
  state.trialUsedByTenant.set(1, 1);
  const r = await checkTrialEligibility(fakeQuery, 1, { ownerEmail: 'a@example.com', displayPhone: null, businessName: null, city: null });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'trial_already_used');
});

test('trial: owner email that used a trial elsewhere is hard-blocked', async () => {
  const { state, fakeQuery } = makeFakePool();
  state.trialEmailTenants.set('a@example.com', [7]);
  const r = await checkTrialEligibility(fakeQuery, 1, { ownerEmail: 'a@example.com', displayPhone: null, businessName: null, city: null });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'email_trial_used');
});

test('trial: same WhatsApp phone elsewhere only flags admin review, not a hard block', async () => {
  const { state, fakeQuery } = makeFakePool();
  state.trialPhoneTenants.set('+923001234567', [7]);
  const r = await checkTrialEligibility(fakeQuery, 1, { ownerEmail: 'b@example.com', displayPhone: '+923001234567', businessName: null, city: null });
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'needs_admin_review');
  assert.equal(r.requiresAdminReview, true);
});

test('payments: rejects any request containing card fields and stores nothing', async () => {
  const { state, fakeQuery } = makeFakePool();
  const orig = pool.query;
  pool.query = fakeQuery;
  try {
    await assert.rejects(
      submitManualPayment({
        tenantId: 1, planSlug: 'starter', billingPeriod: 'monthly', method: 'jazzcash',
        transactionRef: 'TX1', senderName: 'Test', rawBody: { card_number: '4111111111111111', cvv: '123' },
      }),
      /CARD_DETAILS_REJECTED/
    );
    assert.equal(state.payments.length, 0);
  } finally { pool.query = orig; }
});

test('payments: accepts a clean manual payment: starter monthly = PKR 999, status pending', async () => {
  const { fakeQuery } = makeFakePool();
  const orig = pool.query;
  pool.query = fakeQuery;
  try {
    const p = await submitManualPayment({
      tenantId: 1, planSlug: 'starter', billingPeriod: 'monthly', method: 'easypaisa',
      transactionRef: 'TX-123', senderName: 'Test Owner', rawBody: { transaction_ref: 'TX-123' },
    });
    assert.equal(p.amount_pkr, 999);
    assert.equal(p.status, 'pending');
    assert.equal(p.method, 'easypaisa');
  } finally { pool.query = orig; }
});

// DEDUP SECURITY FIX — the bug that started this task.
test('payments SECURITY: a client-supplied amount is rejected, even if it matches the real price', async () => {
  const { state, fakeQuery } = makeFakePool();
  const orig = pool.query;
  pool.query = fakeQuery;
  try {
    await assert.rejects(
      submitManualPayment({
        tenantId: 1, planSlug: 'starter', billingPeriod: 'monthly', method: 'jazzcash',
        transactionRef: 'TX-1', senderName: 'Test', rawBody: { amountPkr: 999 },
      }),
      /CLIENT_AMOUNT_REJECTED/
    );
    assert.equal(state.payments.length, 0);
  } finally { pool.query = orig; }
});

test('payments SECURITY: a client-supplied amount of 1 PKR is rejected, never stored', async () => {
  const { state, fakeQuery } = makeFakePool();
  const orig = pool.query;
  pool.query = fakeQuery;
  try {
    await assert.rejects(
      submitManualPayment({
        tenantId: 1, planSlug: 'business', billingPeriod: 'monthly', method: 'bank_transfer',
        transactionRef: 'TX-2', senderName: 'Test', rawBody: { amountPkr: 1 },
      }),
      /CLIENT_AMOUNT_REJECTED/
    );
    assert.equal(state.payments.length, 0);
  } finally { pool.query = orig; }
});

test('payments: quarterly amount is computed server-side (starter quarterly = 2997)', async () => {
  const { fakeQuery } = makeFakePool();
  const orig = pool.query;
  pool.query = fakeQuery;
  try {
    const p = await submitManualPayment({
      tenantId: 1, planSlug: 'starter', billingPeriod: 'quarterly', method: 'jazzcash',
      transactionRef: 'TX-3', senderName: 'Test', rawBody: {},
    });
    assert.equal(p.amount_pkr, 2997);
  } finally { pool.query = orig; }
});
