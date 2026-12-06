// ENGINE A — Smart FAQ (MySQL-backed, no external AI calls).
// Canonical JS port of src/ai/faqEngine.ts. The old thin JS version
// (services/faqEngine.js, archived) scored on every word including
// stopwords, so "Do you sell bicycles?" could match "Do you deliver?".
// This version loads the tenant's knowledge base once, scores only on
// content words, and never invents a price / availability / policy:
// if the DB has no value, it returns found=false.
// All queries are scoped WHERE tenant_id = ? — never another tenant's data.
const FAQ_MIN_CONFIDENCE = 0.45;

async function loadKnowledgeBase(dbQuery, tenantId) {
  const [tenants, faqs, products, policies] = await Promise.all([
    dbQuery('SELECT id, business_name, industry, description, address, city, contact_phone, opening_hours_json, ai_instructions, default_language FROM tenants WHERE id = ? LIMIT 1', [tenantId]),
    dbQuery('SELECT id, question, answer, keywords, category FROM faqs WHERE tenant_id = ? AND is_active = 1 ORDER BY id ASC LIMIT 200', [tenantId]),
    dbQuery('SELECT id, name, description, price_pkr, is_available, category FROM products WHERE tenant_id = ? ORDER BY name ASC LIMIT 200', [tenantId]),
    dbQuery('SELECT policy_type, title, body FROM policies WHERE tenant_id = ? AND is_active = 1', [tenantId]),
  ]);
  const tenant = tenants[0];
  if (!tenant) throw new Error(`FAQ engine: tenant ${tenantId} not found`);
  return { tenant, faqs, products, policies };
}

function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[۔؟!?,.;:'"()\[\]{}]/g, ' ')
    .replace(/[يى]/g, 'ی')
    .replace(/ک/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(text) {
  return normalize(text).split(' ').filter((t) => t.length > 1);
}

function overlapScore(messageTokens, candidate) {
  const cand = new Set(tokens(candidate));
  if (cand.size === 0 || messageTokens.length === 0) return 0;
  const hits = messageTokens.filter((t) => cand.has(t)).length;
  return (2 * hits) / (messageTokens.length + cand.size);
}

function keywordScore(messageNorm, keywords) {
  if (!keywords) return 0;
  const list = keywords.split(',').map((k) => normalize(k)).filter(Boolean);
  if (list.length === 0) return 0;
  const hits = list.filter((k) => messageNorm.includes(k)).length;
  return hits / list.length;
}

const PRICE_WORDS = ['price', 'rate', 'cost', 'kitne', 'kitna', 'kitni', 'price hai', 'paisa', 'pkr', 'rupee', 'rupees', 'قیمت'];
const HOURS_WORDS = ['timing', 'time', 'open', 'close', 'khula', 'kholta', 'band', 'hours', 'kab khulta', 'kab band', 'اوقات', 'ٹائمنگ'];
const ADDRESS_WORDS = ['address', 'location', 'kahan', 'kahan hai', 'kahan par', 'address kya', 'location kya', 'پتہ', 'ایڈریس'];
const DELIVERY_WORDS = ['delivery', 'deliver', 'home delivery', 'bhejte', 'pohnchate', 'ڈیلیوری'];
const RETURN_WORDS = ['return', 'exchange', 'wapas', 'refund', 'badal', 'واپسی'];
const CONTACT_WORDS = ['contact', 'number', 'phone', 'call', 'whatsapp number', 'rabta', 'رابطہ'];
// Phrases that ask for the BUSINESS's own number (not the customer's).
// Deliberately stricter than CONTACT_WORDS: "mera number 0300... hai"
// (a customer stating their own number) must never be answered with the
// business phone, and "order number kya hai" is about an order, not the
// business — see isContactQuestion().
const CONTACT_QUESTION_WORDS = ['phone number', 'contact number', 'aap ka number', 'apka number', 'aapka number', 'number kya hai', 'number dein', 'number do', 'number batao', 'number bata', 'rabta', 'رابطہ', 'whatsapp number', 'call karein', 'call karen', 'contact', 'phone no', 'mobile number', 'number share'];

function isContactQuestion(norm) {
  if (norm.includes('order')) return false;
  return containsAny(norm, CONTACT_QUESTION_WORDS);
}

function containsAny(norm, words) {
  return words.some((w) => norm.includes(w));
}

function formatOpeningHours(tenant) {
  if (!tenant.opening_hours_json) return null;
  try {
    const hours = JSON.parse(tenant.opening_hours_json);
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const labels = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
    const lines = days.filter((d) => hours[d]).map((d) => `${labels[d]}: ${hours[d].open} – ${hours[d].close}`);
    return lines.length ? lines.join('\n') : null;
  } catch { return null; }
}

function findProduct(messageNorm, products) {
  const scored = products
    .map((p) => ({ p, score: overlapScore(tokens(messageNorm), `${p.name} ${p.description || ''} ${p.category || ''}`) }))
    .filter((s) => s.score > 0.2)
    .sort((a, b) => b.score - a.score);
  return scored[0] ? scored[0].p : null;
}

const STOPWORDS = new Set([
  'do', 'does', 'did', 'you', 'your', 'what', 'are', 'is', 'the', 'a', 'an',
  'i', 'me', 'my', 'we', 'can', 'could', 'would', 'should', 'tell', 'please',
  'kya', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'se', 'mein', 'main',
  'aap', 'tum', 'ye', 'yeh', 'woh', 'wo', 'aur', 'bhi', 'to', 'toh',
  'batao', 'batain', 'bataen',
]);

function bestFaqMatch(norm, msgTokens, faqs) {
  const contentTokens = msgTokens.filter((t) => !STOPWORDS.has(t));
  const notFound = { found: false, confidence: 0, answer: null, source: 'none', matchedId: null, matchedQuestion: null };
  if (contentTokens.length === 0) return notFound;
  let best = null;
  for (const faq of faqs) {
    const qScore = overlapScore(contentTokens, faq.question);
    const kScore = keywordScore(norm, faq.keywords);
    const aScore = overlapScore(contentTokens, faq.answer) * 0.5;
    const phraseBonus = normalize(faq.question) && norm.includes(normalize(faq.question)) ? 0.4 : 0;
    const score = Math.min(1, Math.max(qScore, kScore * 0.9, aScore) + phraseBonus);
    if (!best || score > best.score) best = { faq, score };
  }
  if (!best || best.score < FAQ_MIN_CONFIDENCE) {
    return { found: false, confidence: best ? best.score : 0, answer: null, source: 'none', matchedId: null, matchedQuestion: null };
  }
  return { found: true, confidence: Number(best.score.toFixed(2)), answer: best.faq.answer, source: 'faq', matchedId: best.faq.id, matchedQuestion: best.faq.question };
}

function answerFromKnowledgeBase(kb, rawMessage) {
  const norm = normalize(rawMessage);
  const msgTokens = tokens(rawMessage);
  const { tenant, faqs, products, policies } = kb;
  const notFound = { found: false, confidence: 0, answer: null, source: 'none', matchedId: null, matchedQuestion: null };

  if (containsAny(norm, PRICE_WORDS)) {
    const product = findProduct(norm, products);
    if (product) {
      if (product.price_pkr === null || product.price_pkr === undefined) {
        return { found: false, confidence: 0.3, answer: null, source: 'none', matchedId: product.id, matchedQuestion: product.name };
      }
      const avail = product.is_available ? 'Available hai.' : 'Abhi available nahi hai.';
      return { found: true, confidence: 0.9, answer: `${product.name} ki price PKR ${Number(product.price_pkr).toLocaleString('en-PK')} hai. ${avail}`, source: 'product', matchedId: product.id, matchedQuestion: product.name };
    }
    return notFound;
  }
  if (containsAny(norm, HOURS_WORDS)) {
    const hours = formatOpeningHours(tenant);
    if (hours) return { found: true, confidence: 0.9, answer: `${tenant.business_name} ke timings:\n${hours}`, source: 'hours', matchedId: tenant.id, matchedQuestion: null };
    return notFound;
  }
  if (containsAny(norm, ADDRESS_WORDS)) {
    if (tenant.address) {
      const city = tenant.city ? `, ${tenant.city}` : '';
      return { found: true, confidence: 0.9, answer: `${tenant.business_name} ka address: ${tenant.address}${city}`, source: 'address', matchedId: tenant.id, matchedQuestion: null };
    }
    return notFound;
  }
  const policyType = containsAny(norm, DELIVERY_WORDS) ? 'delivery' : containsAny(norm, RETURN_WORDS) ? 'return' : null;
  if (policyType) {
    const policy = policies.find((p) => p.policy_type === policyType);
    if (policy) return { found: true, confidence: 0.9, answer: policy.body, source: 'policy', matchedId: null, matchedQuestion: policy.title };
    return notFound;
  }
  if (containsAny(norm, CONTACT_WORDS)) {
    // Business contact number — from the knowledge base only, never
    // invented. kb.contactPhone (explicit override) wins over the tenant
    // row's contact_phone; if neither is set, fall through to FAQ matching.
    const phone = kb.contactPhone || (tenant && tenant.contact_phone) || null;
    if (phone && isContactQuestion(norm)) {
      return { found: true, confidence: 0.9, answer: `${tenant.business_name} ka contact number: ${phone}`, source: 'contact', matchedId: tenant.id, matchedQuestion: null };
    }
    const faqHit = bestFaqMatch(norm, msgTokens, faqs);
    if (faqHit.found) return faqHit;
    return notFound;
  }
  return bestFaqMatch(norm, msgTokens, faqs);
}

async function answerFaq(dbQuery, tenantId, message) {
  const kb = await loadKnowledgeBase(dbQuery, tenantId);
  return answerFromKnowledgeBase(kb, message);
}

module.exports = { FAQ_MIN_CONFIDENCE, loadKnowledgeBase, normalize, formatOpeningHours, answerFromKnowledgeBase, answerFaq };
