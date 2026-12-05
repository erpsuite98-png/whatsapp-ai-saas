// Generic tenant-scoped CRUD router factory.
// Every route is behind requireAuth + requireTenant; every query is scoped by
// (id, tenant_id) via db/tenant.js, so a cross-tenant id returns 404.
const express = require('express');
const { query } = require('../db/pool');
const { requireTenantRow, listTenantRows, countTenantRows } = require('../db/tenant');
const { parsePagination, pageResponse, ApiError } = require('../utils/helpers');

function tenantCrud({ table, columns, createFields, updateFields, orderBy = 'id DESC', searchColumn = null }) {
  const router = express.Router();

  router.get('/', async (req, res, next) => {
    try {
      const { limit, offset, page } = parsePagination(req);
      let where = ''; const params = [];
      if (searchColumn && req.query.q) {
        where = `AND \`${searchColumn}\` LIKE ?`;
        params.push(`%${req.query.q}%`);
      }
      const [rows, total] = await Promise.all([
        listTenantRows(table, req.tenantId, { where, params, orderBy, limit, offset, columns: columns.join(', ') }),
        countTenantRows(table, req.tenantId, { where, params }),
      ]);
      res.json(pageResponse(rows, total, { limit, page }));
    } catch (e) { next(e); }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const row = await requireTenantRow(table, req.params.id, req.tenantId, columns.join(', '));
      res.json({ data: row });
    } catch (e) { next(e); }
  });

  router.post('/', async (req, res, next) => {
    try {
      const fields = createFields.filter((f) => req.body[f] !== undefined);
      if (!fields.length) throw new ApiError(400, 'No valid fields provided');
      const placeholders = fields.map(() => '?').join(', ');
      const result = await query(
        `INSERT INTO \`${table}\` (tenant_id, ${fields.map((f) => `\`${f}\``).join(', ')}) VALUES (?, ${placeholders})`,
        [req.tenantId, ...fields.map((f) => req.body[f])]
      );
      const row = await requireTenantRow(table, result.insertId, req.tenantId, columns.join(', '));
      res.status(201).json({ data: row });
    } catch (e) { next(e); }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      await requireTenantRow(table, req.params.id, req.tenantId, 'id');
      const fields = updateFields.filter((f) => req.body[f] !== undefined);
      if (!fields.length) throw new ApiError(400, 'No valid fields provided');
      await query(
        `UPDATE \`${table}\` SET ${fields.map((f) => `\`${f}\` = ?`).join(', ')} WHERE id = ? AND tenant_id = ?`,
        [...fields.map((f) => req.body[f]), req.params.id, req.tenantId]
      );
      const row = await requireTenantRow(table, req.params.id, req.tenantId, columns.join(', '));
      res.json({ data: row });
    } catch (e) { next(e); }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      await requireTenantRow(table, req.params.id, req.tenantId, 'id');
      await query(`DELETE FROM \`${table}\` WHERE id = ? AND tenant_id = ?`, [req.params.id, req.tenantId]);
      res.status(204).send();
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { tenantCrud };
