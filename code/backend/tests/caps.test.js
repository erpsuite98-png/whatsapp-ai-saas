// Cap enforcement tests — AI cap (billing.js), conversation cap, and the
// router's cap-exceeded path (step 4b).
// Run: node --test tests/   (from code/backend)
// No live MySQL, no network. Caps are the FINAL approved values
// (2026-12-06: trial 100/50, starter 500/300, growth 2000/1000,
// business 5000/3000): the fake plan rows carry explicit cap values,
// and NULL in a row only means a DB seeded before the final caps.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.GEMINI_API_KEY = 'DUMMY_KEY_FOR_TEST_ONLY';

const { checkAiCap, checkConversationCap, PLAN_SEED } = require('../src/services/billing');
const { routeMessage, FALLBACK_MESSAGES } = require('../src/services/ai/router');
const { answerFromKnowledgeBase } = require('../src/services/ai/faq');

function makeCapDb({ aiCap, convCap, aiUsed, convUsed, planName = 'Starter' }) {
  return async (sql) => {
    if (sql.includes('JOIN plans') && sql.includes('ai_messages_per_month')) {
      return aiCap === undefined ? [] : [{ cap: aiCap, plan_name: planName }];
    }
    if (sql.includes('JOIN plans') && sql.includes('conversations_per_month')) {
      return convCap === undefined ? [] : [{ cap: convCap, plan_name: planName }];
    }
    if (sql.includes('FROM ai_usage')) return [{ used: aiUsed }];
    if (sql.includes('FROM conversations')) return [{ used: convUsed }];
    throw new Error(`unexpected query: ${sql}`);
  };
}

test('cap: NULL cap means not configured — allowed, fail-open, never "unlimited"', async () => {
  const r = await checkAiCap(makeCapDb({ aiCap: null, aiUsed: 9999 }), 1);
  assert.equal(r.allowed, true);
  assert.equal(r.cap, null);
  assert.equal(r.used, 9999);
  assert.equal(r.planName, 'Starter');
  assert.equal(r.reason, 'cap_not_configured');
});

test('cap: no subscription row — allowed with cap_not_configured and null plan', async () => {
  const r = await checkAiCap(makeCapDb({ aiCap: undefined, aiUsed: 0 }), 1);
  assert.equal(r.allowed, true);
  assert.equal(r.cap, null);
  assert.equal(r.planName, null);
  assert.equal(r.reason, 'cap_not_configured');
});

test('cap: usage below the cap is allowed', async () => {
  const r = await checkAiCap(makeCapDb({ aiCap: 100, aiUsed: 42 }), 1);
  assert.equal(r.allowed, true);
  assert.equal(r.cap, 100);
  assert.equal(r.used, 42);
  assert.equal(r.reason, 'ok');
});

test('cap: usage at the cap is exceeded', async () => {
  const r = await checkAiCap(makeCapDb({ aiCap: 100, aiUsed: 100 }), 1);
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'ai_cap_exceeded');
});

test('cap: usage above the cap is exceeded', async () => {
  const r = await checkAiCap(makeCapDb({ aiCap: 100, aiUsed: 137 }), 1);
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'ai_cap_exceeded');
});

test('cap: a cap of 0 allows no AI messages', async () => {
  const r = await checkAiCap(makeCapDb({ aiCap: 0, aiUsed: 0 }), 1);
  assert.equal(r.allowed, false);
  assert.equal(r.reason, 'ai_cap_exceeded');
});

test('conversation cap: NULL cap allowed, below cap allowed, at cap exceeded', async () => {
  const notConfigured = await checkConversationCap(makeCapDb({ convCap: null, convUsed: 5 }), 1);
  assert.equal(notConfigured.allowed, true);
  assert.equal(notConfigured.reason, 'cap_not_configured');
  const ok = await checkConversationCap(makeCapDb({ convCap: 50, convUsed: 49 }), 1);
  assert.equal(ok.allowed, true);
  assert.equal(ok.reason, 'ok');
  const exceeded = await checkConversationCap(makeCapDb({ convCap: 50, convUsed: 50 }), 1);
  assert.equal(exceeded.allowed, false);
  assert.equal(exceeded.reason, 'conversation_cap_exceeded');
});

// --- Router step 4b ---------------------------------------------------------

function kbWithPhone(phone) {
  return {
    tenant: {
      id: 1, business_name: 'Test Grocery', industry: 'grocery',
      description: 'A test grocery store.', address: 'Main Bazaar, Lahore', city: 'Lahore',
      contact_phone: phone === undefined ? '03001234567' : phone,
      opening_hours_json: JSON.stringify({ mon: { open: '09:00', close: '21:00' } }),
      ai_instructions: null, default_language: 'roman_ur',
    },
    faqs: [
      { id: 1, question: 'Do you deliver?', answer: 'Yes, we deliver in Lahore.', keywords: 'delivery, deliver', category: 'delivery' },
    ],
    products: [
      { id: 10, name: 'Atta 10kg', description: 'Wheat flour', price_pkr: 1200, is_available: 1, category: 'flour' },
    ],
    policies: [{ policy_type: 'delivery', title: 'Delivery', body: 'Delivery in Lahore within 2 hours.' }],
  };
}

function mockDb() {
  const k = kbWithPhone();
  return async (sql) => {
    if (sql.includes('FROM tenants')) return [k.tenant];
    if (sql.includes('FROM faqs')) return k.faqs;
    if (sql.includes('FROM products')) return k.products;
    if (sql.includes('FROM policies')) return k.policies;
    if (sql.includes('INSERT INTO ai_usage')) return [];
    throw new Error(`unexpected query: ${sql}`);
  };
}

test('router: cap exceeded hands over to human and never calls Gemini', async () => {
  const fetchFn = async () => { throw new Error('Gemini must not be called when the cap is exceeded'); };
  const r = await routeMessage(mockDb(), {
    tenantId: 1, aiPaused: false, subscriptionActive: true,
    message: 'kya aap ke paas fresh mangoes hain?',
    capCheck: { allowed: false, cap: 100, used: 100, planName: 'Starter', reason: 'ai_cap_exceeded' },
    fetchFn,
  });
  assert.equal(r.engine, 'human');
  assert.equal(r.reason, 'ai_cap_exceeded');
  assert.equal(r.capExceeded, true);
  assert.equal(r.quotaExhausted, false);
  assert.equal(r.reply, FALLBACK_MESSAGES.roman_ur);
});

test('router: FAQ answers still work when the AI cap is exceeded (FAQ is free/local)', async () => {
  const r = await routeMessage(mockDb(), {
    tenantId: 1, aiPaused: false, subscriptionActive: true,
    message: 'Atta 10kg ki price kya hai?',
    capCheck: { allowed: false, cap: 100, used: 100, planName: 'Starter', reason: 'ai_cap_exceeded' },
  });
  assert.equal(r.engine, 'faq');
  assert.match(r.reply, /1,200/);
});

test('router: no capCheck supplied — proceeds as before (backward compatible)', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const r = await routeMessage(mockDb(), {
      tenantId: 1, aiPaused: false, subscriptionActive: true,
      message: 'kya aap ke paas fresh mangoes hain?',
    });
    assert.equal(r.engine, 'human');
    assert.equal(r.capExceeded, undefined);
    assert.match(r.reply, /human agent/);
  } finally {
    if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
  }
});

test('router: capCheck allowed — proceeds to Gemini (not blocked)', async () => {
  const fakeFetch = async () => new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: 'Yes, fresh mangoes available.' }] } }],
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  const r = await routeMessage(mockDb(), {
    tenantId: 1, aiPaused: false, subscriptionActive: true,
    message: 'kya aap ke paas fresh mangoes hain?',
    capCheck: { allowed: true, cap: 100, used: 3, planName: 'Starter', reason: 'ok' },
    fetchFn: fakeFetch,
  });
  assert.equal(r.engine, 'gemini');
  assert.match(r.reply, /mangoes/);
});

// --- Tenant contact phone (faq.js) ------------------------------------------

test('faq: contact question returns the tenant phone from the knowledge base', () => {
  const r = answerFromKnowledgeBase(kbWithPhone('03001234567'), 'aap ka number kya hai?');
  assert.equal(r.found, true);
  assert.equal(r.source, 'contact');
  assert.match(r.answer, /03001234567/);
});

test('faq: "phone number" question returns the tenant phone', () => {
  const r = answerFromKnowledgeBase(kbWithPhone('03001234567'), 'phone number kya hai?');
  assert.equal(r.found, true);
  assert.equal(r.source, 'contact');
});

test('faq: no contact phone configured — never invents a number', () => {
  const r = answerFromKnowledgeBase(kbWithPhone(null), 'aap ka number kya hai?');
  assert.equal(r.found, false);
  assert.equal(r.answer, null);
});

test('faq: a customer stating their own number is NOT answered with the business phone', () => {
  const r = answerFromKnowledgeBase(kbWithPhone('03001234567'), 'mera number 03009998888 hai');
  assert.equal(r.source !== 'contact', true);
  if (r.found) assert.doesNotMatch(r.answer || '', /03001234567/);
});

test('faq: kb.contactPhone override is used when the tenant row has none', () => {
  const k = kbWithPhone(null);
  k.contactPhone = '03111111111';
  const r = answerFromKnowledgeBase(k, 'aap ka number kya hai?');
  assert.equal(r.found, true);
  assert.match(r.answer, /03111111111/);
});

test('caps: PLAN_SEED carries the FINAL approved caps per plan', () => {
  const bySlug = Object.fromEntries(PLAN_SEED.map((pl) => [pl.slug, pl]));
  assert.deepEqual([bySlug.trial.ai_messages_per_month, bySlug.trial.conversations_per_month], [100, 50]);
  assert.deepEqual([bySlug.starter.ai_messages_per_month, bySlug.starter.conversations_per_month], [500, 300]);
  assert.deepEqual([bySlug.growth.ai_messages_per_month, bySlug.growth.conversations_per_month], [2000, 1000]);
  assert.deepEqual([bySlug.business.ai_messages_per_month, bySlug.business.conversations_per_month], [5000, 3000]);
});
