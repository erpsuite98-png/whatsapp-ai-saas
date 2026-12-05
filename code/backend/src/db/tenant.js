// Tenant isolation helpers — the core of the multi-tenant guarantee.
// RULE: every query on a tenant-owned table MUST include `tenant_id = ?`
// with the tenant id taken from the authenticated JWT (req.tenantId), never
// from request body / query params / URL. Rows are loaded by (id, tenant_id);
// a mismatch returns null so the route replies 404, never 403 (no existence leak).
const { query } = require('./pool');

class NotFoundError extends Error {
  constructor(message = 'Not found') {
    super(message);
    this.status = 404;
  }
}

// Load one row by id, scoped to the tenant. Returns the row or null.
async function findTenantRow(table, id, tenantId, columns = '*') {
  const rows = await query(
    `SELECT ${columns} FROM \`${table}\` WHERE id = ? AND tenant_id = ? LIMIT 1`,
    [id, tenantId]
  );
  return rows[0] || null;
}

// Same, but throws 404 when missing / belonging to another tenant.
async function requireTenantRow(table, id, tenantId, columns = '*') {
  const row = await findTenantRow(table, id, tenantId, columns);
  if (!row) throw new NotFoundError(`${table} not found`);
  return row;
}

// List helper: always appends the tenant filter. `where`/`params` are the
// caller-supplied conditions (already parameterised); tenant is added last.
async function listTenantRows(table, tenantId, { where = '', params = [], orderBy = 'id DESC', limit = 50, offset = 0, columns = '*' } = {}) {
  const sql = `SELECT ${columns} FROM \`${table}\` WHERE tenant_id = ? ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
  return query(sql, [tenantId, ...params, Number(limit), Number(offset)]);
}

async function countTenantRows(table, tenantId, { where = '', params = [] } = {}) {
  const rows = await query(
    `SELECT COUNT(*) AS total FROM \`${table}\` WHERE tenant_id = ? ${where}`,
    [tenantId, ...params]
  );
  return rows[0].total;
}

module.exports = { NotFoundError, findTenantRow, requireTenantRow, listTenantRows, countTenantRows };
