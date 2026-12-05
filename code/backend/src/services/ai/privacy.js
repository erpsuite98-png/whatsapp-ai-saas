// Privacy guard for Engine B (Gemini) — canonical JS port of src/ai/privacy.ts.
// RULE (locked): do NOT transmit sensitive customer data to Gemini Free Tier
// by default. Sensitive / transactional messages are answered by Engine A
// (FAQ) only, or handed over to a human. Never send such text to Gemini.
const PATTERNS = [
  { name: 'phone_number', re: /(?:\+?92|0)?3\d{2}[\s-]?\d{7}\b/ },
  { name: 'cnic', re: /\b\d{5}-\d{7}-\d\b/ },
  { name: 'card_number', re: /\b(?:\d[ -]?){13,19}\b/ },
  { name: 'iban', re: /\bPK\d{2}[A-Z0-9]{4}\d{16}\b/i },
  { name: 'email_address', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/ },
];
const SENSITIVE_KEYWORDS = [
  { name: 'payment_details', words: ['jazzcash', 'easypaisa', 'bank account', 'account number', 'iban', 'card number', 'cvv', 'otp', 'pin code', 'transaction id', 'payment proof', 'payment screenshot'] },
  { name: 'order_details', words: ['order id', 'order number', 'mera order', 'my order', 'order status', 'tracking id'] },
  { name: 'home_address', words: ['ghar ka address', 'home address', 'mera address', 'my address', 'house no', 'house number', 'street no'] },
  { name: 'identity_document', words: ['cnic', 'nic number', 'passport', 'shanakhti card'] },
];

function checkSensitive(text) {
  const reasons = [];
  const lower = String(text || '').toLowerCase();
  for (const p of PATTERNS) if (p.re.test(String(text || ''))) reasons.push(p.name);
  for (const group of SENSITIVE_KEYWORDS) {
    if (group.words.some((w) => lower.includes(w))) reasons.push(group.name);
  }
  return { sensitive: reasons.length > 0, reasons: [...new Set(reasons)] };
}

function redactSensitive(text) {
  let out = String(text || '');
  out = out.replace(/(?:\+?92|0)?3\d{2}[\s-]?\d{7}\b/g, '[PHONE]');
  out = out.replace(/\b\d{5}-\d{7}-\d\b/g, '[CNIC]');
  out = out.replace(/\bPK\d{2}[A-Z0-9]{4}\d{16}\b/gi, '[IBAN]');
  out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]');
  out = out.replace(/\b(?:\d[ -]?){13,19}\b/g, '[CARD]');
  return out;
}

function hasTransactionalIntent(text) {
  const lower = String(text || '').toLowerCase();
  const intents = [
    'order karna', 'order karna hai', 'order place', 'place an order',
    'payment karna', 'pay karna', 'pay karna hai', 'payment send',
    'paise bhejne', 'paise bhej', 'refund', 'wapas', 'complaint',
    'shikayat', 'cancel my order', 'order cancel',
  ];
  return intents.some((i) => lower.includes(i));
}

module.exports = { checkSensitive, redactSensitive, hasTransactionalIntent };
