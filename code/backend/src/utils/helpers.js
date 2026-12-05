// Small shared helpers: API errors, pagination, language detection.
class ApiError extends Error {
  constructor(status, message, code = null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parsePagination(req, maxLimit = 100) {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), maxLimit);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  return { limit, offset: (page - 1) * limit, page };
}

function pageResponse(rows, total, { limit, page }) {
  return { data: rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}

// Language detection for WhatsApp messages — canonical version, ported
// from src/ai/language.ts (archived). The previous regex version flagged
// ANY single marker word ("to", "mein") as Roman Urdu, even in a long
// English sentence. This version counts markers: 2+ markers, or 1 marker
// in a very short message, means Roman Urdu; otherwise English.
// Urdu script (Arabic block) -> 'ur'. Stored per message as detected_language.
const ROMAN_URDU_WORDS = new Set([
  'kya', 'hai', 'hain', 'ho', 'hoga', 'hogi', 'kaise', 'kaisa', 'kaisi',
  'kitne', 'kitna', 'kitni', 'kahan', 'kab', 'kyun', 'kyon', 'kaun',
  'nahi', 'nahin', 'nai', 'acha', 'theek', 'mujhe', 'mujhay',
  'aap', 'tum', 'mera', 'meri', 'mere', 'apka', 'apki', 'yeh', 'ye',
  'woh', 'wo', 'aur', 'bhi', 'toh', 'to', 'mein', 'main', 'mai',
  'chahiye', 'chahie', 'karo', 'karein', 'karen', 'batao', 'batain',
  'bataen', 'price', 'timing', 'kholta', 'band', 'kab', 'kahan',
  'delivery', 'milega', 'milegi', 'available', 'shukriya', 'salam',
  'assalam', 'walikum', 'bhai', 'jan', 'janab', 'dukan', 'shop', 'khula',
  'rate', 'kitab', 'cheez',
]);
function detectLanguage(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 'en';
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(trimmed)) return 'ur';
  const words = trimmed.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'en';
  const markerCount = words.filter((w) => ROMAN_URDU_WORDS.has(w)).length;
  const ratio = markerCount / words.length;
  if (markerCount >= 2 || (markerCount === 1 && words.length <= 3 && ratio >= 0.33)) return 'roman_ur';
  return 'en';
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .slice(0, 100) || `business-${Date.now()}`;
}

module.exports = { ApiError, parsePagination, pageResponse, detectLanguage, slugify };
