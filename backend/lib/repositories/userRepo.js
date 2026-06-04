const { getDb } = require("../db");

/**
 * User Repository
 * Handles all database operations for users with soft delete support
 */

function create(data) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO users (id, account, password, name, title, role)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  stmt.run(data.id, data.account, data.password, data.name, data.title || "", data.role);

  return findById(data.id);
}

function findById(id, opts = {}) {
  const db = getDb();
  let sql = "SELECT * FROM users WHERE id = ?";
  if (!opts.includeDeleted) {
    sql += " AND deleted_at IS NULL";
  }
  const row = db.prepare(sql).get(id);
  return row ? mapRow(row) : null;
}

function findByAccount(account, opts = {}) {
  const db = getDb();
  let sql = "SELECT * FROM users WHERE account = ?";
  if (!opts.includeDeleted) {
    sql += " AND deleted_at IS NULL";
  }
  const row = db.prepare(sql).get(account);
  return row ? mapRow(row) : null;
}

function findAll(filters = {}) {
  const db = getDb();
  const conditions = ["deleted_at IS NULL"];
  const params = [];

  if (filters.role) {
    conditions.push("role = ?");
    params.push(filters.role);
  }

  const sql = `SELECT * FROM users WHERE ${conditions.join(" AND ")} ORDER BY created_at ASC`;
  const rows = db.prepare(sql).all(...params);
  return rows.map(mapRow);
}

function update(id, data) {
  const db = getDb();
  const fields = [];
  const params = [];

  const allowedFields = ["account", "password", "name", "title", "role"];

  for (const key of Object.keys(data)) {
    if (!allowedFields.includes(key)) continue;
    fields.push(`${key} = ?`);
    params.push(data[key]);
  }

  if (fields.length === 0) return findById(id);

  params.push(id);
  const sql = `UPDATE users SET ${fields.join(", ")} WHERE id = ? AND deleted_at IS NULL`;
  db.prepare(sql).run(...params);

  return findById(id);
}

function softDelete(id) {
  const db = getDb();
  db.prepare('UPDATE users SET deleted_at = datetime("now") WHERE id = ?').run(id);
}

function restore(id) {
  const db = getDb();
  db.prepare("UPDATE users SET deleted_at = NULL WHERE id = ?").run(id);
}

function hardDelete(id) {
  const db = getDb();
  db.prepare("DELETE FROM users WHERE id = ?").run(id);
}

function findByRole(role) {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM users WHERE role = ? AND deleted_at IS NULL ORDER BY name").all(role);
  return rows.map(mapRow);
}

// Map database row to application object
function mapRow(row) {
  return {
    id: row.id,
    account: row.account,
    password: row.password,
    name: row.name,
    title: row.title || "",
    role: row.role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at || null,
  };
}

module.exports = {
  create,
  findById,
  findByAccount,
  findAll,
  update,
  softDelete,
  restore,
  hardDelete,
  findByRole,
};
