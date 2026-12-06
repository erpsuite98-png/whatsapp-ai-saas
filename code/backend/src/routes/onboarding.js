// Onboarding wizard (14 steps) — canonical route.
// The frontend POSTs /api/onboarding { step, data }; the old backend had
// NO such route, so onboarding saves failed (contract bug, found during
// dedup). Steps map onto the tenant profile and the tenant's own
// products / FAQs / policies tables — all tenant-scoped, never another
// tenant's data. Steps 12–14 (Connect WhatsApp, Test AI, Activate AI
// Agent) do not store data here: step 12 is Embedded Signup (not
// implemented yet — see services/embeddedSignup.js), step 13/14 are
// handled by the WhatsApp connect + subscription flows.
const express = require('express');
const { query } = require('../db/pool');
const { ApiError } = require('../utils/helpers');
const { auditLog } = require('../middleware/errorHandler');

const router = express.Router();

const PROFILE_FIELDS = ['business_name', 'industry', 'description', 'address', 'city', 'contact_phone', 'owner_cnic', 'business_registration', 'location_lat', 'location_lng', 'opening_hours_json', 'ai_instructions', 'default_language'];
const STEP_FIELDS = {
  2: ['business_name', 'owner_cnic', 'business_registration'],
  3: ['industry'],
  4: ['description'],
  5: ['address', 'city', 'contact_phone', 'location_lat', 'location_lng'],
  6: ['opening_hours_json'],
  11: ['ai_instructions'],
};
const STEP_NAMES = {
  1: 'account', 2: 'business_name', 3: 'industry', 4: 'description',
  5: 'address_location', 6: 'opening_hours', 7: 'products_services',
  8: 'price_list', 9: 'faqs', 10: 'delivery_return_policies',
  11: 'ai_instructions', 12: 'connect_whatsapp', 13: 'test_ai', 14: 'activate_ai_agent',
};

router.post('/', async (req, res, next) => {
  try {
    const step = Number(req.body.step);
    const data = req.body.data || {};
    // Accept the camelCase alias the frontend sends for the contact phone.
    if (data.contactPhone !== undefined && data.contact_phone === undefined) data.contact_phone = data.contactPhone;
    if (data.ownerCnic !== undefined && data.owner_cnic === undefined) data.owner_cnic = data.ownerCnic;
    if (data.businessRegistration !== undefined && data.business_registration === undefined) data.business_registration = data.businessRegistration;
    if (!step || step < 1 || step > 14) throw new ApiError(400, 'step must be 1–14');
    if (step === 12 || step === 13 || step === 14) {
      // No data stored here — see the header comment.
      return res.json({ data: { step, stepName: STEP_NAMES[step], saved: false, note: 'Handled by the WhatsApp connect / subscription flow, not by this route.' } });
    }
    if (step === 1) {
      return res.json({ data: { step, stepName: STEP_NAMES[step], saved: false, note: 'Account is created via POST /api/auth/register.' } });
    }
    if (step === 7 || step === 8) {
      // Products / price list: array of { name, price_pkr, ... } — upsert by name.
      const products = Array.isArray(data.products) ? data.products : (data.name ? [data] : []);
      for (const p of products) {
        if (!p.name) continue;
        await query(
          `INSERT INTO products (tenant_id, name, sku, description, price_pkr, is_available, category)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE description = VALUES(description), price_pkr = VALUES(price_pkr), is_available = VALUES(is_available), category = VALUES(category)`,
          [req.tenantId, p.name, p.sku || null, p.description || null,
           p.price_pkr !== undefined && p.price_pkr !== null ? Number(p.price_pkr) : null,
           p.is_available === undefined ? 1 : (p.is_available ? 1 : 0), p.category || null]
        );
      }
      return res.json({ data: { step, stepName: STEP_NAMES[step], saved: true, count: products.length } });
    }
    if (step === 9) {
      const faqs = Array.isArray(data.faqs) ? data.faqs : (data.question ? [data] : []);
      for (const f of faqs) {
        if (!f.question || !f.answer) continue;
        await query(
          'INSERT INTO faqs (tenant_id, question, answer, keywords, category, is_active) VALUES (?, ?, ?, ?, ?, 1)',
          [req.tenantId, f.question, f.answer, f.keywords || null, f.category || null]
        );
      }
      return res.json({ data: { step, stepName: STEP_NAMES[step], saved: true, count: faqs.length } });
    }
    if (step === 10) {
      const policies = Array.isArray(data.policies) ? data.policies : (data.policy_type ? [data] : []);
      for (const p of policies) {
        if (!p.policy_type || !p.body) continue;
        await query(
          `INSERT INTO policies (tenant_id, policy_type, title, body, is_active) VALUES (?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE title = VALUES(title), body = VALUES(body)`,
          [req.tenantId, p.policy_type, p.title || null, p.body]
        );
      }
      return res.json({ data: { step, stepName: STEP_NAMES[step], saved: true, count: policies.length } });
    }
    const fields = (STEP_FIELDS[step] || []).filter((f) => data[f] !== undefined);
    if (!fields.length) throw new ApiError(400, `No recognised fields for step ${step}`);
    const values = fields.map((f) => (f === 'opening_hours_json' && typeof data[f] !== 'string' ? JSON.stringify(data[f]) : data[f]));
    await query(
      `UPDATE tenants SET ${fields.map((f) => `\`${f}\` = ?`).join(', ')} WHERE id = ?`,
      [...values, req.tenantId]
    );
    await auditLog({ tenantId: req.tenantId, userId: req.user.id, action: 'onboarding_step', entityType: 'tenant', entityId: req.tenantId, details: { step, stepName: STEP_NAMES[step] } });
    res.json({ data: { step, stepName: STEP_NAMES[step], saved: true } });
  } catch (e) { next(e); }
});

module.exports = router;
