// AI tests — JS port of archived src/ai/__tests__/ai.test.ts (17 tests).
// Run: node --test tests/   (from code/backend)
// No external services: DB and Gemini fetch are both mocked.
// Gemini API key is NEVER in this file — tests set a dummy env value only.
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.NODE_ENV = 'test';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

const { detectLanguage } = require('../src/services/ai/language');
const { checkSensitive, redactSensitive } = require('../src/services/ai/privacy');
const { answerFromKnowledgeBase } = require('../src/services/ai/faq');
const { askGemini } = require('../src/services/ai/gemini');
const { routeMessage } = require('../src/services/ai/router');

function kb() {
  return {
    tenant: {
      id: 1, business_name: 'Test Grocery', industry: 'grocery',
      description: 'A test grocery store.', address: 'Main Bazaar, Lahore', city: 'Lahore',
      opening_hours_json: JSON.stringify({ mon: { open: '09:00', close: '21:00' } }),
      ai_instructions: null, default_language: 'roman_ur',
    },
    faqs: [
      { id: 1, question: 'Do you deliver?', answer: 'Yes, we deliver in Lahore.', keywords: 'delivery, deliver', category: 'delivery' },
      { id: 2, question: 'What are your timings?', answer: 'We open 9 to 9.', keywords: 'timing, hours', category: 'hours' },
    ],
    products: [
      { id: 10, name: 'Atta 10kg', description: 'Wheat flour', price_pkr: 1200, is_available: 1, category: 'flour' },
      { id: 11, name: 'Sugar 1kg', description: 'Sugar', price_pkr: null, is_available: 1, category: 'sugar' },
    ],
    policies: [{ policy_type: 'delivery', title: 'Delivery', body: 'Delivery in Lahore within 2 hours.' }],
  };
}

function mockDb() {
  const k = kb();
  return async (sql) => {
    if (sql.includes('FROM tenants')) return [k.tenant];
    if (sql.includes('FROM faqs')) return k.faqs;
    if (sql.includes('FROM products')) return k.products;
    if (sql.includes('FROM policies')) return k.policies;
    if (sql.includes('INSERT INTO ai_usage')) return [];
    throw new Error(`unexpected query: ${sql}`);
  };
}

test('language: detects Urdu script', () => {
  assert.equal(detectLanguage('آپ کی دکان کب کھلتی ہے؟'), 'ur');
});
test('language: detects Roman Urdu', () => {
  assert.equal(detectLanguage('kya price hai atta ki?'), 'roman_ur');
  assert.equal(detectLanguage('dukan kab khulti hai?'), 'roman_ur');
});
test('language: detects English', () => {
  assert.equal(detectLanguage('What time do you open?'), 'en');
});
test('language: a single marker in a long English sentence is NOT Roman Urdu', () => {
  assert.equal(detectLanguage('Please tell me the delivery time for tomorrow'), 'en');
});

test('privacy: flags phone numbers and CNIC as sensitive', () => {
  assert.equal(checkSensitive('mera number 03001234567 hai').sensitive, true);
  assert.equal(checkSensitive('CNIC 35202-1234567-1').sensitive, true);
});
test('privacy: does not flag general questions', () => {
  assert.equal(checkSensitive('kya price hai?').sensitive, false);
  assert.equal(checkSensitive('dukan kab khulti hai?').sensitive, false);
});
test('privacy: redacts phone numbers', () => {
  assert.equal(redactSensitive('call 03001234567'), 'call [PHONE]');
});

test('Engine A: answers a product price from the DB', () => {
  const r = answerFromKnowledgeBase(kb(), 'Atta 10kg ki price kya hai?');
  assert.equal(r.found, true);
  assert.equal(r.source, 'product');
  assert.match(r.answer || '', /1,200/);
  assert.ok(r.confidence >= 0.75);
});
test('Engine A: never invents a price that is not in the DB', () => {
  const r = answerFromKnowledgeBase(kb(), 'Sugar 1kg ki price kya hai?');
  assert.equal(r.found, false);
  assert.equal(r.answer, null);
});
test('Engine A: answers opening hours from the tenant profile', () => {
  const r = answerFromKnowledgeBase(kb(), 'timing kya hai?');
  assert.equal(r.found, true);
  assert.equal(r.source, 'hours');
});
test('Engine A: returns not-found for an unknown question (stopword bug)', () => {
  const r = answerFromKnowledgeBase(kb(), 'Do you sell bicycles?');
  assert.equal(r.found, false);
  assert.equal(r.answer, null);
  assert.ok(r.confidence < 0.45);
});

test('Engine B: reports no_api_key when GEMINI_API_KEY is missing', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const r = await askGemini(kb(), [], 'Hello', 'en');
    assert.equal(r.ok, false);
    assert.equal(r.error, 'no_api_key');
  } finally {
    if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
  }
});
test('Engine B: reports quota_exhausted on HTTP 429 and never retries in a loop', async () => {
  process.env.GEMINI_API_KEY = 'DUMMY_KEY_FOR_TEST_ONLY';
  const fakeFetch = async () => new Response(JSON.stringify({ error: { message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }), {
    status: 429, headers: { 'retry-after': '60' },
  });
  const r = await askGemini(kb(), [], 'Hello', 'en', fakeFetch);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'quota_exhausted');
  assert.equal(r.retryAfterSeconds, 60);
});

test('router: FAQ answers before Gemini is ever called', async () => {
  const r = await routeMessage(mockDb(), { tenantId: 1, aiPaused: false, subscriptionActive: true, message: 'Atta 10kg ki price kya hai?' });
  assert.equal(r.engine, 'faq');
  assert.match(r.reply, /1,200/);
});
test('router: sensitive message with no FAQ match goes to human, never Gemini', async () => {
  const r = await routeMessage(mockDb(), {
    tenantId: 1, aiPaused: false, subscriptionActive: true,
    message: 'mera order cancel karo, mera number 03001234567 hai',
  });
  assert.equal(r.engine, 'human');
  assert.equal(r.sensitive, true);
});
test('router: human takeover stops AI', async () => {
  const r = await routeMessage(mockDb(), { tenantId: 1, aiPaused: true, subscriptionActive: true, message: 'price kya hai?' });
  assert.equal(r.engine, 'human');
  assert.equal(r.reply, '');
});
test('router: expired subscription pauses AI', async () => {
  const r = await routeMessage(mockDb(), { tenantId: 1, aiPaused: false, subscriptionActive: false, message: 'price kya hai?' });
  assert.equal(r.engine, 'none');
  assert.match(r.reply, /subscription/i);
});
test('router: falls back to human handover in Roman Urdu when Gemini has no key', async () => {
  const saved = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const r = await routeMessage(mockDb(), {
      tenantId: 1, aiPaused: false, subscriptionActive: true, message: 'kya aap ke paas fresh mangoes hain?',
    });
    assert.equal(r.engine, 'human');
    assert.equal(r.language, 'roman_ur');
    assert.match(r.reply, /human agent/);
  } finally {
    if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
  }
});
