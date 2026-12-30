const { getDb } = require("../db");

/**
 * Task Repository
 * Handles all database operations for tasks with soft delete support
 */

function create(data) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO tasks (
      id, customer_id, title, type, due_date, priority, status,
      assigned_role, assigned_user_id, note, completed_at, next_step, reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    data.id,
    data.customerId || null,
    data.title,
    data.type || "",
    data.dueDate || "",
    data.priority || "",
    data.status || "open",
    data.assignedRole || "",
    data.assignedUserId || null,
    data.note || "",
    data.completedAt || "",
    data.nextStep || "",
    data.reason || ""
  );

  return findById(data.id);
}

function findById(id, opts = {}) {
  const db = getDb();
  let sql = "SELECT * FROM tasks WHERE id = ?";
  if (!opts.includeDeleted) {
    sql += " AND deleted_at IS NULL";
  }
  const row = db.prepare(sql).get(id);
  return row ? mapRow(row) : null;
}

function pageParams(page, pageSize) {
  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(100, Math.max(1, Number(pageSize) || 20));
  return { page: p, pageSize: ps, offset: (p - 1) * ps };
}

function buildWhere(filters = {}) {
  const conditions = ["deleted_at IS NULL"];
  const params = [];

  if (filters.status) {
    conditions.push("status = ?");
    params.push(filters.status);
  }
  if (filters.customerId) {
    conditions.push("customer_id = ?");
    params.push(filters.customerId);
  }
  if (filters.type) {
    conditions.push("type = ?");
    params.push(filters.type);
  }
  if (filters.assignedRole) {
    conditions.push("assigned_role = ?");
    params.push(filters.assignedRole);
  }
  if (filters.assignedUserId) {
    conditions.push("assigned_user_id = ?");
    params.push(filters.assignedUserId);
  }
  if (filters.priority) {
    conditions.push("priority = ?");
    params.push(filters.priority);
  }
  if (filters.dueDate) {
    conditions.push("due_date = ?");
    params.push(filters.dueDate);
  }
  if (filters.dueDateFrom) {
    conditions.push("due_date >= ?");
    params.push(filters.dueDateFrom);
  }
  if (filters.dueDateTo) {
    conditions.push("due_date <= ?");
    params.push(filters.dueDateTo);
  }
  if (filters.dueBefore) {
    conditions.push("due_date < ?");
    params.push(filters.dueBefore);
  }
  if (filters.search) {
    conditions.push("(title LIKE ? OR note LIKE ? OR type LIKE ?)");
    const pattern = `%${filters.search}%`;
    params.push(pattern, pattern, pattern);
  }

  return { where: conditions.join(" AND "), params };
}

function findAll(filters = {}) {
  const db = getDb();
  const { where, params } = buildWhere(filters);
  const sql = `SELECT * FROM tasks WHERE ${where} ORDER BY due_date ASC, created_at DESC`;
  const rows = db.prepare(sql).all(...params);
  return rows.map(mapRow);
}

function findPage(filters = {}, page, pageSize, focus) {
  const db = getDb();
  let { page: p, pageSize: ps, offset } = pageParams(page, pageSize);
  const { where, params } = buildWhere(filters);
  const order = "due_date ASC, created_at DESC, id ASC";
  if (focus) {
    const target = db
      .prepare(
        `SELECT position FROM (
      SELECT id, ROW_NUMBER() OVER (ORDER BY ${order}) AS position FROM tasks WHERE ${where}
    ) WHERE id = ?`
      )
      .get(...params, focus);
    if (target) {
      p = Math.ceil(target.position / ps);
      offset = (p - 1) * ps;
    }
  }
  const total = db.prepare(`SELECT COUNT(*) AS count FROM tasks WHERE ${where}`).get(...params).count;
  const rows = db
    .prepare(`SELECT * FROM tasks WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...params, ps, offset);
  return { items: rows.map(mapRow), total, page: p, pageSize: ps };
}

function update(id, data) {
  const db = getDb();
  const fields = [];
  const params = [];

  const allowedFields = [
    "customerId",
    "title",
    "type",
    "dueDate",
    "priority",
    "status",
    "assignedRole",
    "assignedUserId",
    "note",
    "completedAt",
    "nextStep",
    "reason",
  ];

  const fieldMap = {
    customerId: "customer_id",
    dueDate: "due_date",
    assignedRole: "assigned_role",
    assignedUserId: "assigned_user_id",
    completedAt: "completed_at",
    nextStep: "next_step",
  };

  for (const key of Object.keys(data)) {
    if (!allowedFields.includes(key)) continue;
    const dbField = fieldMap[key] || key;
    fields.push(`${dbField} = ?`);
    if (["customerId", "assignedUserId"].includes(key) && !data[key]) {
      params.push(null);
    } else {
      params.push(data[key]);
    }
  }

  if (fields.length === 0) return findById(id);

  params.push(id);
  const sql = `UPDATE tasks SET ${fields.join(", ")} WHERE id = ? AND deleted_at IS NULL`;
  db.prepare(sql).run(...params);

  return findById(id);
}

function softDelete(id) {
  const db = getDb();
  db.prepare("UPDATE tasks SET deleted_at = datetime('now') WHERE id = ?").run(id);
}

function restore(id) {
  const db = getDb();
  db.prepare("UPDATE tasks SET deleted_at = NULL WHERE id = ?").run(id);
}

function hardDelete(id) {
  const db = getDb();
  db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
}

function findByCustomer(customerId) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM tasks WHERE customer_id = ? AND deleted_at IS NULL ORDER BY due_date ASC")
    .all(customerId);
  return rows.map(mapRow);
}

function findByAssignedUser(userId) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM tasks WHERE assigned_user_id = ? AND deleted_at IS NULL ORDER BY due_date ASC")
    .all(userId);
  return rows.map(mapRow);
}

function findByStatus(status) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM tasks WHERE status = ? AND deleted_at IS NULL ORDER BY due_date ASC")
    .all(status);
  return rows.map(mapRow);
}

function findOverdue() {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const rows = db
    .prepare("SELECT * FROM tasks WHERE status = 'open' AND due_date < ? AND deleted_at IS NULL ORDER BY due_date ASC")
    .all(today);
  return rows.map(mapRow);
}

function findDueToday() {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);
  const rows = db
    .prepare("SELECT * FROM tasks WHERE status = 'open' AND due_date = ? AND deleted_at IS NULL ORDER BY priority DESC")
    .all(today);
  return rows.map(mapRow);
}

// Map database row to application object (camelCase)
function mapRow(row) {
  return {
    id: row.id,
    customerId: row.customer_id || "",
    title: row.title,
    type: row.type || "",
    dueDate: row.due_date || "",
    priority: row.priority || "",
    status: row.status,
    assignedRole: row.assigned_role || "",
    assignedUserId: row.assigned_user_id || "",
    note: row.note || "",
    completedAt: row.completed_at || "",
    nextStep: row.next_step || "",
    reason: row.reason || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at || null,
  };
}

module.exports = {
  create,
  findById,
  findAll,
  findPage,
  update,
  softDelete,
  restore,
  hardDelete,
  findByCustomer,
  findByAssignedUser,
  findByStatus,
  findOverdue,
  findDueToday,
};
