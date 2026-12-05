// DB transaction helper — canonical transaction path for the backend.
// Usage: await withTransaction(async (tx) => { await tx.query(...); ... })
// The tx object exposes query(sql, params) bound to the transaction
// connection. On error the transaction rolls back; on success it commits.
const { getConnection } = require('./pool');

async function withTransaction(fn) {
  const conn = await getConnection();
  try {
    await conn.beginTransaction();
    const tx = {
      query: async (sql, params = []) => {
        const [rows] = await conn.execute(sql, params);
        return rows;
      },
    };
    const result = await fn(tx);
    await conn.commit();
    return result;
  } catch (e) {
    try { await conn.rollback(); } catch { /* already rolled back */ }
    throw e;
  } finally {
    conn.release();
  }
}

// Adapter so billing/AI modules (which take a { query, transaction } db)
// can run against the real MySQL pool without any other code change.
const { query } = require('./pool');
const billingDb = {
  query: (sql, params = []) => query(sql, params),
  transaction: (fn) => withTransaction(fn),
};

module.exports = { withTransaction, billingDb };
