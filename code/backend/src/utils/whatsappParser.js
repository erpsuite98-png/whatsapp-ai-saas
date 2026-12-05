// WhatsApp webhook payload parser — canonical JS port of
// src/whatsapp/parser.js (archived). The old thin route (routes/whatsapp.js)
// only read msg.text / caption; this handles text, image, video, audio,
// document, sticker, location, contacts, reaction, button, interactive.
// Unknown types are preserved as 'other', never dropped silently.
// Routing key is ALWAYS metadata.phone_number_id.
const SUPPORTED_TYPES = new Set([
  'text', 'image', 'video', 'audio', 'document', 'sticker',
  'location', 'contacts', 'reaction', 'button', 'interactive',
]);
const STATUS_VALUES = new Set(['sent', 'delivered', 'read', 'failed', 'deleted']);

function safeJsonParse(raw) {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
}
function extractMedia(msg) {
  const m = msg[msg.type] || {};
  return { mediaId: m.id || null, mimeType: m.mime_type || null, filename: m.filename || null, caption: m.caption || null };
}
function normalizeMessage(msg, meta) {
  const type = SUPPORTED_TYPES.has(msg.type) ? msg.type : 'other';
  const base = {
    waMessageId: msg.id, fromWaId: msg.from,
    timestamp: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date(),
    type, phoneNumberId: meta.phoneNumberId, wabaId: meta.wabaId,
    dbType: type === 'video' || type === 'sticker' || type === 'contacts' ||
      type === 'reaction' || type === 'button' || type === 'interactive' ? 'other' : type,
    bodyText: null, media: null, raw: msg,
  };
  if (type === 'text') base.bodyText = msg.text && msg.text.body ? msg.text.body : '';
  else if (type === 'location' && msg.location) {
    base.bodyText = `Location: ${msg.location.latitude},${msg.location.longitude}` + (msg.location.name ? ` (${msg.location.name})` : '');
    base.media = { latitude: msg.location.latitude, longitude: msg.location.longitude };
  } else if (type === 'button' && msg.button) {
    base.bodyText = msg.button.text || msg.button.payload || '';
  } else if (type === 'interactive' && msg.interactive) {
    const r = msg.interactive.button_reply || msg.interactive.list_reply || {};
    base.bodyText = r.title || r.id || '';
  } else if (type === 'reaction' && msg.reaction) {
    base.bodyText = msg.reaction.emoji || '';
  } else if (msg[msg.type]) {
    base.media = extractMedia(msg);
    base.bodyText = base.media.caption || '';
  }
  return base;
}
function normalizeStatus(st) {
  if (!STATUS_VALUES.has(st.status)) return null;
  return {
    waMessageId: st.id, status: st.status,
    timestamp: st.timestamp ? new Date(Number(st.timestamp) * 1000) : new Date(),
    recipientWaId: st.recipient_id || null,
    conversationId: st.conversation ? st.conversation.id : null,
    pricing: st.pricing || null, errors: st.errors || null, raw: st,
  };
}
function parseWebhookPayload(body) {
  const payload = safeJsonParse(body);
  const events = [];
  const errors = [];
  if (!payload || typeof payload !== 'object') return { events, errors: ['invalid_json'] };
  if (payload.object && payload.object !== 'whatsapp_business_account') errors.push(`unexpected_object:${payload.object}`);
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    const wabaId = entry.id || null;
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      if (change.field !== 'messages') continue;
      const value = change.value || {};
      const meta = { wabaId, phoneNumberId: value.metadata ? value.metadata.phone_number_id : null, displayPhone: value.metadata ? value.metadata.display_phone_number : null };
      const contacts = {};
      for (const c of value.contacts || []) contacts[c.wa_id] = c.profile ? c.profile.name : null;
      for (const msg of value.messages || []) {
        if (!msg.id || !msg.from) { errors.push('message_missing_id_or_from'); continue; }
        events.push({ kind: 'message', ...meta, contactName: contacts[msg.from] || null, data: normalizeMessage(msg, meta) });
      }
      for (const st of value.statuses || []) {
        const norm = normalizeStatus(st);
        if (!norm) { errors.push('status_unknown_value'); continue; }
        events.push({ kind: 'status', ...meta, data: norm });
      }
    }
  }
  return { events, errors };
}
module.exports = { parseWebhookPayload, normalizeMessage, normalizeStatus, SUPPORTED_TYPES, STATUS_VALUES };
