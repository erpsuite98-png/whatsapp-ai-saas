// WhatsApp tests — JS port of archived src/whatsapp/__tests__/whatsapp.test.js
// (8 tests), adapted to the CANONICAL crypto format.
// The archived tokenCrypto used format `ENC:v1:<base64>`; the canonical
// utils/crypto.js uses `base64(iv):base64(tag):base64(ciphertext)`.
// Only ONE format exists now — this test pins the canonical one.
// Run: node --test tests/   (from code/backend)
// No network, no DB, no Meta, no real credentials.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
process.env.JWT_SECRET = 'test-jwt-secret-that-is-at-least-32-chars!!';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-that-is-at-least-32-chars!!';

const { encryptToken, decryptToken, isEncrypted, verifyMetaSignature } = require('../src/utils/crypto');
const { parseWebhookPayload } = require('../src/utils/whatsappParser');
const { backoffMinutesForAttempt } = require('../src/services/whatsappClient');
const { expiryState } = require('../src/services/tokenMonitor');
const { EMBEDDED_SIGNUP_STATUS } = require('../src/services/embeddedSignup');

test('tokenCrypto (canonical format): encrypt -> decrypt round-trips, rejects plain text', () => {
  const enc = encryptToken('EAATestToken123');
  assert.ok(isEncrypted(enc));
  assert.equal(enc.split(':').length, 3);
  assert.equal(decryptToken(enc), 'EAATestToken123');
  assert.equal(isEncrypted('EAATestToken123'), false);
  assert.throws(() => decryptToken('EAATestToken123'), /Malformed encrypted token/);
  const tampered = enc.slice(0, -4) + 'AAAA';
  assert.throws(() => decryptToken(tampered));
});

test('signature: valid HMAC passes, wrong secret / body fails', () => {
  const raw = Buffer.from('{"object":"whatsapp_business_account"}', 'utf8');
  const sig = `sha256=${crypto.createHmac('sha256', 'test-app-secret').update(raw).digest('hex')}`;
  assert.equal(verifyMetaSignature('test-app-secret', raw, sig), true);
  assert.equal(verifyMetaSignature('wrong-secret', raw, sig), false);
  assert.equal(verifyMetaSignature('test-app-secret', Buffer.from('{}'), sig), false);
  assert.equal(verifyMetaSignature('test-app-secret', raw, 'sha256=deadbeef'), false);
  assert.equal(verifyMetaSignature('test-app-secret', raw, ''), false);
  assert.equal(verifyMetaSignature('test-app-secret', raw, null), false);
});

test('parser: text message + status callback, unknown type preserved as other', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'WABA-1',
      changes: [{
        field: 'messages',
        value: {
          messaging_product: 'whatsapp',
          metadata: { display_phone_number: '923001234567', phone_number_id: 'PN-1' },
          contacts: [{ profile: { name: 'Ahmed' }, wa_id: '923001234567' }],
          messages: [
            { id: 'wamid.1', from: '923001234567', timestamp: '1700000000', type: 'text', text: { body: 'Price kya hai?' } },
            { id: 'wamid.2', from: '923001234567', timestamp: '1700000001', type: 'image', image: { id: 'media-1', mime_type: 'image/jpeg', caption: 'yeh dekhein' } },
            { id: 'wamid.3', from: '923001234567', timestamp: '1700000002', type: 'sticker', sticker: { id: 'media-2', mime_type: 'image/webp' } },
          ],
          statuses: [
            { id: 'wamid.out1', status: 'delivered', timestamp: '1700000003', recipient_id: '923001234567', pricing: { billable: true, pricing_model: 'CBP', category: 'service' } },
          ],
        },
      }],
    }],
  };
  const { events, errors } = parseWebhookPayload(payload);
  assert.deepEqual(errors, []);
  assert.equal(events.length, 4);
  const [text, image, sticker, status] = events;
  assert.equal(text.kind, 'message');
  assert.equal(text.data.bodyText, 'Price kya hai?');
  assert.equal(text.data.dbType, 'text');
  assert.equal(text.contactName, 'Ahmed');
  assert.equal(text.phoneNumberId, 'PN-1');
  assert.equal(image.data.dbType, 'image');
  assert.equal(image.data.media.mediaId, 'media-1');
  assert.equal(image.data.bodyText, 'yeh dekhein');
  assert.equal(sticker.data.dbType, 'other');
  assert.equal(status.kind, 'status');
  assert.equal(status.data.status, 'delivered');
  assert.equal(status.data.pricing.category, 'service');
});

test('parser: invalid JSON and unknown phone metadata do not crash', () => {
  assert.deepEqual(parseWebhookPayload('not json').errors, ['invalid_json']);
  assert.deepEqual(parseWebhookPayload({}).events, []);
  const { events } = parseWebhookPayload({ object: 'whatsapp_business_account', entry: [{ id: 'W', changes: [{ field: 'messages', value: { metadata: {}, messages: [] } }] }] });
  assert.deepEqual(events, []);
});

test('backoff: 1, 5, 15, 60, 240 minutes, capped at last value', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 99].map(backoffMinutesForAttempt), [1, 5, 15, 60, 240, 240, 240]);
});

test('tokenMonitor: expiry states at 30/7/1 day boundaries', () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  assert.equal(expiryState(new Date(now + 40 * day)).state, 'ok');
  assert.equal(expiryState(new Date(now + 20 * day)).state, 'expires_in_30_days');
  assert.equal(expiryState(new Date(now + 5 * day)).state, 'expires_in_7_days');
  assert.equal(expiryState(new Date(now + 0.5 * day)).state, 'expires_in_1_day');
  assert.equal(expiryState(new Date(now - 1 * day)).state, 'expired');
  assert.equal(expiryState(null).state, 'unknown');
});

test('embeddedSignup: NOT implemented, test number claimed, App ID is the verified test App', () => {
  assert.equal(EMBEDDED_SIGNUP_STATUS.implemented, false);
  assert.equal(EMBEDDED_SIGNUP_STATUS.appId, '1419527270258251');
  assert.equal(EMBEDDED_SIGNUP_STATUS.wabaId, '1125014660368469');
  assert.equal(EMBEDDED_SIGNUP_STATUS.phoneNumberId, '1530930656766890');
  assert.equal(EMBEDDED_SIGNUP_STATUS.testPhoneNumber, '+1 (555) 194-5793');
  assert.equal(EMBEDDED_SIGNUP_STATUS.testNumberClaimed, true);
  assert.equal(EMBEDDED_SIGNUP_STATUS.businessEmailConfirmationPending, true);
  assert.ok(EMBEDDED_SIGNUP_STATUS.blockedOn.length >= 4);
  assert.ok(EMBEDDED_SIGNUP_STATUS.blockedOn.includes('Business Verification'));
});

test('webhook route is the ONLY webhook route: archived router is not mounted', () => {
  // app.js must mount exactly one whatsapp router, and it must be
  // src/routes/whatsapp.js (canonical). The archived module must not be
  // required anywhere in src/.
  const fs = require('node:fs');
  const appSrc = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.equal((appSrc.match(/routes\/whatsapp/g) || []).length, 1);
  assert.ok(!appSrc.includes('whatsapp/webhook'));
  const allSrc = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = require('node:path').join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== '_archived-duplicates') walk(p); }
      else if (p.endsWith('.js')) allSrc.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(require('node:path').join(__dirname, '..', 'src'));
  const joined = allSrc.join('\n');
  // No live require() of the archived modules (comments mentioning them
  // are fine — they document what was archived). The canonical route
  // require('../routes/whatsapp') is allowed.
  const badRequires = [
    "require('./whatsapp')", "require('../whatsapp')",
    "require('../services/subscriptionService')",
    "require('../services/faqEngine')",
    "require('../services/geminiEngine')",
    "require('../security/", "require('../billing/", "require('../ai/",
    "require('../whatsapp/",
  ];
  const found = badRequires.filter((s) => joined.includes(s));
  assert.deepEqual(found, [], `archived modules must not be required: ${found.join(', ')}`);
});
