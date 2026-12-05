// Canonical AI module surface — single entry point for the queue worker.
// Replaces services/faqEngine.js + services/geminiEngine.js (archived)
// and the TypeScript src/ai/*.ts (archived). One router, one FAQ engine,
// one Gemini client.
const { detectLanguage, languageName, languageInstruction } = require('./language');
const { checkSensitive, redactSensitive, hasTransactionalIntent } = require('./privacy');
const { loadKnowledgeBase, answerFromKnowledgeBase, answerFaq, FAQ_MIN_CONFIDENCE } = require('./faq');
const { askGemini, getGeminiModel, hasGeminiKey, estimateTokens, buildGeminiPrompt } = require('./gemini');
const { routeMessage, recordAiUsage } = require('./router');

module.exports = {
  detectLanguage, languageName, languageInstruction,
  checkSensitive, redactSensitive, hasTransactionalIntent,
  loadKnowledgeBase, answerFromKnowledgeBase, answerFaq, FAQ_MIN_CONFIDENCE,
  askGemini, getGeminiModel, hasGeminiKey, estimateTokens, buildGeminiPrompt,
  routeMessage, recordAiUsage,
};
