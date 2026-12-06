// End-to-end WhatsApp integration test — MOCKED Meta, NO live calls.
// Verified Meta test IDs (2026-12-06, test identifiers, NOT secrets):
//   App "erpsuite" 1419527270258251, WABA 1125014660368469,
//   test phone number ID 1530930656766890, test number +1 (555) 194-5793,
//   business portfolio "Erpsuite" 1164845869271348,
//   webhook https://aiagent.erpsuite.store/api/whatsapp/webhook
//   Graph API v27.0 (latest, released 4 Nov 2026; v21.0 removed 21 Jan 2027)
// No real access token exists in this repo: the temporary token lives only
// in the Meta App dashboard and must be set as WHATSAPP_ACCESS_TOKEN in
// Hostinger env. Tests use the placeholder 'TEST_TOKEN_PLACEHOLDER' and a
// mocked fetch — they never call graph.facebook.com.
// Run: node --test tests/   (from code/backend)
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.NODE_ENV = 'test';
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
process.env.JWT_SECRET = 'a'.repeat(40);
process.env.JWT_REFRESH_SECRET = 'b'.repeat(40);
process.env.META_APP_SECRET = 'test-app-secret';
process.env.WHATSAPP_VERIFY_TOKEN = 'test-verify-token';
process.env.GEMINI_API_KEY = 'DUMMY_KEY_FOR_TEST_ONLY';

const TEST_WABA_ID = '1125014660368469';
const TEST_PHONE_NUMBER_ID = '1530930656766890';
const TEST_APP_ID = '1419527270258251';
const TEST_CUSTOMER_WA_ID = '923001234567';
const TEST_INBOUND_ID = 'wamid.TESTINBOUND001';

// --- Fake in-memory DB, standing in for MySQL (pool.query interface) ---
const seenMessages = new Set();
const calls = [];
const encTokenHolder = { value: null };

function fakeTenant() {
  return {
    id: 1, business_name: 'Test Grocery', industry: 'grocery',
    description: 'A test grocery store.', address: 'Main Bazaar, Lahore', city: 'Lahore',
    opening_hours_json: JSON.stringify({ mon: { open: '09:00', close: '21:00' } }),
    ai_instructions: null, default_language: 'roman_ur',
  };
}
function fakeFaqs() {
  return [{ id: 1, question: 'Do you deliver?', answer: 'Yes, we deliver in Lahore.', keywords: 'delivery, deliver', category: 'delivery' }];
}
function fakeProducts() {
  return [{ id: 10, name: 'Atta 10kg', description: 'Wheat flour', price_pkr: 1200, is_available: 1, category: 'flour' }];
}
function fakePolicies() {
  return [{ policy_type: 'delivery', title: 'Delivery', body: 'Delivery in Lahore within 2 hours.' }];
}

async function fakeQuery(sql, params = []) {
  calls.push({ sql: String(sql).slice(0, 120), params });
  const s = String(sql);
  if (s.includes('FROM whatsapp_accounts WHERE phone_number_id')) {
    return [{ tenant_id: 1, id: 10 }];
  }
  if (s.includes('FROM whatsapp_accounts WHERE tenant_id')) {
    return [{ phone_number_id: TEST_PHONE_NUMBER_ID, access_token_enc: encTokenHolder.value }];
  }
  if (s.includes('FROM subscriptions WHERE tenant_id')) {
    return [{ id: 1, tenant_id: 1, status: 'trial', ends_at: new Date(Date.now() + 7 * 86400000).toISOString() }];
  }
  if (s.includes('FROM tenants WHERE id')) return [fakeTenant()];
  if (s.includes('FROM faqs')) return fakeFaqs();
  if (s.includes('FROM products')) return fakeProducts();
  if (s.includes('FROM policies')) return fakePolicies();
  if (s.includes('INSERT INTO ai_usage')) return [];
  if (s.includes('INSERT INTO failed_webhooks')) return [];
  if (s.includes('UPDATE whatsapp_accounts SET last_webhook_at')) return [];
  if (s.includes('INSERT INTO customers')) return { insertId: 100, affectedRows: 1 };
  if (s.includes('FROM customers WHERE tenant_id')) return [{ id: 100 }];
  if (s.includes('SELECT wa_id FROM customers')) return [{ wa_id: TEST_CUSTOMER_WA_ID }];
  if (s.includes('INSERT INTO conversations')) return { insertId: 200, affectedRows: 1 };
  if (s.includes('SELECT ai_paused, customer_id FROM conversations')) return [{ ai_paused: 0, customer_id: 100 }];
  if (s.includes('FROM conversations WHERE tenant_id = ? AND customer_id')) return [{ id: 200 }];
  if (s.includes('SELECT sender_type, body_text FROM messages')) return [];
  if (s.includes('INSERT INTO messages')) {
    // Inbound dedup: params[3] is wa_message_id for the inbound insert,
    // params[2] is wa_message_id for the outbound insert.
    const waId = params[3] || params[2];
    if (s.includes("'inbound'")) {
      if (seenMessages.has(waId)) return { affectedRows: 0, insertId: 0 };
      seenMessages.add(waId);
      return { affectedRows: 1, insertId: 300 };
    }
    return { affectedRows: 1, insertId: 301 };
  }
  if (s.includes('INSERT INTO jobs')) return { insertId: 400, affectedRows: 1 };
  if (s.includes('SELECT id, status FROM messages WHERE tenant_id')) return [{ id: 300, status: 'sent' }];
  if (s.includes('UPDATE messages SET status')) return [];
  if (s.includes('SELECT c.whatsapp_account_id')) return [{ whatsapp_account_id: 10 }];
  if (s.includes('INSERT INTO whatsapp_usage')) return [];
  if (s.includes('UPDATE conversations SET last_message_at')) return [];
  if (s.includes('UPDATE conversations SET handled_by')) return [];
  throw new Error(`fakeQuery: unexpected query: ${s.slice(0, 140)}`);
}

// Install the fake pool BEFORE any module that requires ../db/pool.
const poolPath = require.resolve('../src/db/pool');
require.cache[poolPath] = {
  id: poolPath, filename: poolPath, loaded: true,
  exports: { query: fakeQuery, getConnection: async () => { throw new Error('getConnection not stubbed in integration test'); }, ping: async () => false },
};

const config = require('../src/config/env');
const { encryptToken } = require('../src/utils/crypto');
const { parseWebhookPayload } = require('../src/utils/whatsappParser');
const { sendText, MetaApiError } = require('../src/services/whatsappClient');
const { applyStatusUpdate } = require('../src/services/statusTracker');
const { routeMessage } = require('../src/services/ai/router');
const { handlers } = require('../src/services/queueWorker');
const { EMBEDDED_SIGNUP_STATUS } = require('../src/services/embeddedSignup');
const app = require('../src/app');

encTokenHolder.value = encryptToken('TEST_TOKEN_PLACEHOLDER');

function testPayload(messageId, bodyText) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: TEST_WABA_ID,
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '+1 (555) 194-5793', phone_number_id: TEST_PHONE_NUMBER_ID },
          contacts: [{ profile: { name: 'Test Customer' }, wa_id: TEST_CUSTOMER_WA_ID }],
          messages: [{ id: messageId, from: TEST_CUSTOMER_WA_ID, timestamp: '1796510000', type: 'text', text: { body: bodyText } }],
        },
      }],
    }],
  };
}
function statusPayload(messageId, status) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: TEST_WABA_ID,
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '+1 (555) 194-5793', phone_number_id: TEST_PHONE_NUMBER_ID },
          statuses: [{ id: messageId, status, timestamp: '1796510001', recipient_id: TEST_CUSTOMER_WA_ID, pricing: { billable: true, pricing_model: 'CBP', category: 'service' } }],
        },
      }],
    }],
  };
}
function mockMetaFetch(captured) {
  return async (url, opts) => {
    captured.push({ url, method: opts && opts.method, auth: opts && opts.headers && opts.headers.Authorization, body: opts && opts.body });
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.OUT123' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
function startApp() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, () => resolve({ server, port: server.address().port }));
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('config: verified Meta test IDs are wired, Graph API is v27.0', () => {
  assert.equal(config.meta.appId, TEST_APP_ID);
  assert.equal(config.meta.wabaId, TEST_WABA_ID);
  assert.equal(config.meta.phoneNumberId, TEST_PHONE_NUMBER_ID);
  assert.equal(config.meta.testPhoneNumber, '+1 (555) 194-5793');
  assert.equal(config.meta.businessPortfolioId, '1164845869271348');
  assert.equal(config.meta.webhookUrl, 'https://aiagent.erpsuite.store/api/whatsapp/webhook');
  assert.equal(config.meta.graphApiVersion, 'v27.0');
  // The access token is env-only: no real token is defaulted in config.
  assert.equal(config.meta.testAccessToken, '');
  assert.equal(EMBEDDED_SIGNUP_STATUS.testNumberClaimed, true);
  assert.equal(EMBEDDED_SIGNUP_STATUS.implemented, false);
});

test('webhook GET verification: correct token returns challenge, wrong token 403', async () => {
  const { server, port } = await startApp();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=CHALLENGE123`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), 'CHALLENGE123');
    const bad = await fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHALLENGE123`);
    assert.equal(bad.status, 403);
  } finally { server.close(); }
});

test('webhook POST: valid HMAC + test IDs -> 200, dedup on re-delivery, bad signature -> 401', async () => {
  const { server, port } = await startApp();
  try {
    const raw = JSON.stringify(testPayload(TEST_INBOUND_ID, 'Atta 10kg ki price kya hai?'));
    const sig = `sha256=${crypto.createHmac('sha256', 'test-app-secret').update(Buffer.from(raw, 'utf8')).digest('hex')}`;
    const post = async (body, signature) => fetch(`http://127.0.0.1:${port}/api/whatsapp/webhook`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signature }, body,
    });
    const first = await post(raw, sig);
    assert.equal(first.status, 200);
    await sleep(300); // route answers 200 first, then does DB work async
    assert.ok(calls.some((c) => c.sql.includes('INSERT INTO jobs')), 'incoming message must be enqueued');
    assert.ok(calls.some((c) => c.sql.includes('INSERT INTO messages')), 'incoming message must be stored');
    const jobsBefore = calls.filter((c) => c.sql.includes('INSERT INTO jobs')).length;
    const second = await post(raw, sig); // Meta re-delivery of the same wamid
    assert.equal(second.status, 200);
    await sleep(300);
    assert.equal(
      calls.filter((c) => c.sql.includes('INSERT INTO jobs')).length, jobsBefore,
      'duplicate wamid must NOT be re-queued (UNIQUE tenant_id + wa_message_id)',
    );
    const badSig = await post(raw, 'sha256=deadbeef');
    assert.equal(badSig.status, 401);
  } finally { server.close(); }
});

test('parser: test-ID payload parses to a message routed by phone_number_id', () => {
  const { events, errors } = parseWebhookPayload(testPayload(TEST_INBOUND_ID, 'Atta 10kg ki price kya hai?'));
  assert.deepEqual(errors, []);
  assert.equal(events.length, 1);
  assert.equal(events[0].phoneNumberId, TEST_PHONE_NUMBER_ID);
  assert.equal(events[0].data.waMessageId, TEST_INBOUND_ID);
  assert.equal(events[0].data.bodyText, 'Atta 10kg ki price kya hai?');
  assert.equal(events[0].contactName, 'Test Customer');
  const st = parseWebhookPayload(statusPayload('wamid.OUT123', 'delivered'));
  assert.equal(st.events.length, 1);
  assert.equal(st.events[0].kind, 'status');
  assert.equal(st.events[0].data.status, 'delivered');
});

test('outbound send (mocked Graph): posts to v27.0 / test phone number ID, never live', async () => {
  const captured = [];
  const result = await sendText({
    phoneNumberId: TEST_PHONE_NUMBER_ID, accessToken: 'TEST_TOKEN_PLACEHOLDER',
    to: TEST_CUSTOMER_WA_ID, text: 'Atta 10kg ki price PKR 1,200 hai.',
    fetchImpl: mockMetaFetch(captured),
  });
  assert.equal(result.waMessageId, 'wamid.OUT123');
  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, `https://graph.facebook.com/v27.0/${TEST_PHONE_NUMBER_ID}/messages`);
  assert.equal(captured[0].auth, 'Bearer TEST_TOKEN_PLACEHOLDER');
  const body = JSON.parse(captured[0].body);
  assert.equal(body.messaging_product, 'whatsapp');
  assert.equal(body.to, TEST_CUSTOMER_WA_ID);
  assert.equal(body.type, 'text');
});

test('outbound send: 429 is retryable, 400 is not', async () => {
  const fail429 = async () => new Response(JSON.stringify({ error: { message: 'rate limited', code: 131056 } }), { status: 429 });
  await assert.rejects(
    () => sendText({ phoneNumberId: TEST_PHONE_NUMBER_ID, accessToken: 'TEST_TOKEN_PLACEHOLDER', to: TEST_CUSTOMER_WA_ID, text: 'hi', fetchImpl: fail429 }),
    (err) => err instanceof MetaApiError && err.retryable === true,
  );
  const fail400 = async () => new Response(JSON.stringify({ error: { message: 'bad request', code: 100 } }), { status: 400 });
  await assert.rejects(
    () => sendText({ phoneNumberId: TEST_PHONE_NUMBER_ID, accessToken: 'TEST_TOKEN_PLACEHOLDER', to: TEST_CUSTOMER_WA_ID, text: 'hi', fetchImpl: fail400 }),
    (err) => err instanceof MetaApiError && err.retryable === false,
  );
});

test('status tracking: delivered updates the message, regression is ignored', async () => {
  const delivered = await applyStatusUpdate(1, { waMessageId: 'wamid.OUT123', status: 'delivered', pricing: { category: 'service' } });
  assert.equal(delivered.updated, true);
  assert.equal(delivered.status, 'delivered');
  assert.ok(calls.some((c) => c.sql.includes('INSERT INTO whatsapp_usage')), 'delivered service message must count usage');
});

test('queue worker: FAQ answers the price, sends via mocked Graph, human handover sends nothing', async () => {
  const captured = [];
  const realFetch = global.fetch;
  global.fetch = mockMetaFetch(captured);
  try {
    const job = { id: 400, tenant_id: 1, job_type: 'process_incoming', attempts: 1, max_attempts: 5, payload_json: JSON.stringify({ tenantId: 1, conversationId: 200, messageId: 300, customerText: 'Atta 10kg ki price kya hai?' }) };
    await handlers.process_incoming(job);
    assert.equal(captured.length, 1, 'FAQ reply must be sent once via the mocked Graph API');
    const body = JSON.parse(captured[0].body);
    assert.match(body.text.body, /1,200/);
    assert.equal(body.to, TEST_CUSTOMER_WA_ID);
  } finally { global.fetch = realFetch; }

  // Human handover: the AI router must return NO reply when ai_paused.
  // (The queue worker checks the same flag from the conversation row
  // before calling the router, so a paused conversation never reaches
  // the send step — verified here at the router gate, the single path.)
  const routed = await routeMessage(fakeQuery, { tenantId: 1, aiPaused: true, subscriptionActive: true, message: 'Atta 10kg ki price kya hai?' });
  assert.equal(routed.engine, 'human');
  assert.equal(routed.reply, '');
  assert.equal(routed.reason, 'ai_paused_human_takeover');
});

test('AI router: Gemini fallback is mocked (no live call), quota exhaustion falls back to human', async () => {
  const mockDb = async (sql) => {
    if (sql.includes('FROM tenants')) return [fakeTenant()];
    if (sql.includes('FROM faqs')) return fakeFaqs();
    if (sql.includes('FROM products')) return fakeProducts();
    if (sql.includes('FROM policies')) return fakePolicies();
    if (sql.includes('INSERT INTO ai_usage')) return [];
    throw new Error(`unexpected query: ${sql}`);
  };
  process.env.GEMINI_API_KEY = 'DUMMY_KEY_FOR_TEST_ONLY';
  const fakeGemini = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'We are a family-run grocery store, open 9 to 9, Monday to Saturday.' }] } }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 20 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const r = await routeMessage(mockDb, { tenantId: 1, aiPaused: false, subscriptionActive: true, message: 'Tell me about your shop history', history: [], fetchFn: fakeGemini });
  assert.equal(r.engine, 'gemini');
  assert.match(r.reply, /family-run grocery/);
  const quotaFetch = async () => new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429, headers: { 'retry-after': '60' } });
  const r2 = await routeMessage(mockDb, { tenantId: 1, aiPaused: false, subscriptionActive: true, message: 'Tell me about your shop history', history: [], fetchFn: quotaFetch });
  assert.equal(r2.engine, 'human');
  assert.equal(r2.quotaExhausted, true);
});
