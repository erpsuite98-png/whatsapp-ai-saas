// Language detection — canonical JS port of src/ai/language.ts.
// Urdu script -> 'ur'; Latin script with Roman Urdu markers -> 'roman_ur';
// otherwise 'en'. The reply language must match the CUSTOMER's language.
const URDU_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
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
  if (URDU_SCRIPT.test(trimmed)) return 'ur';
  const words = trimmed.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'en';
  const markerCount = words.filter((w) => ROMAN_URDU_WORDS.has(w)).length;
  const ratio = markerCount / words.length;
  // Short messages ("kya price hai?") are Roman Urdu with 2+ markers;
  // a single marker in a long English sentence is not enough.
  if (markerCount >= 2 || (markerCount === 1 && words.length <= 3 && ratio >= 0.33)) {
    return 'roman_ur';
  }
  return 'en';
}

function languageName(lang) {
  return lang === 'ur' ? 'Urdu' : lang === 'roman_ur' ? 'Roman Urdu' : 'English';
}

function languageInstruction(lang) {
  switch (lang) {
    case 'ur': return 'Reply in Urdu (Urdu script).';
    case 'roman_ur': return 'Reply in Roman Urdu (Urdu written in Latin script, as the customer writes). Do not switch to Urdu script or formal English.';
    default: return 'Reply in English.';
  }
}

module.exports = { detectLanguage, languageName, languageInstruction };
