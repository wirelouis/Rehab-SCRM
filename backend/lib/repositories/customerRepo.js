const { getDb } = require("../db");

/**
 * Customer Repository
 * Handles all database operations for customers with soft delete support
 */

function create(data) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO customers (
      id, name, gender, age, phone, source, stage, status, risk_level,
      issue, assessment, goal, contraindications, next_followup_date, next_treatment_date,
      package_value, expected_renewal_value, renewal_intent, risk_reason, last_visit,
      adherence, intent_score, operations_owner_id, therapist_id,
      tags, summary, member_message, team_plan, ai, followups
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    data.id,
    data.name,
    data.gender || "",
    data.age || null,
    data.phone || "",
    data.source || "",
    data.stage,
    data.status,
    data.riskLevel || null,
    data.issue || "",
    data.assessment || "",
    data.goal || "",
    data.contraindications || "",
    data.nextFollowupDate || "",
    data.nextTreatmentDate || "",
    data.packageValue || null,
    data.expectedRenewalValue || null,
    data.renewalIntent || "",
    data.riskReason || "",
    data.lastVisit || "",
    data.adherence || "",
    data.intentScore || null,
    data.operationsOwnerId || null,
    data.therapistId || null,
    JSON.stringify(data.tags || []),
    data.summary || "",
    data.memberMessage || "",
    data.teamPlan || "",
    JSON.stringify(data.ai || {}),
    JSON.stringify(data.followups || [])
  );

  return findById(data.id);
}

function findById(id, opts = {}) {
  const db = getDb();
  let sql = "SELECT * FROM customers WHERE id = ?";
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

  if (filters.stage) {
    conditions.push("stage = ?");
    params.push(filters.stage);
  }
  if (filters.status) {
    conditions.push("status = ?");
    params.push(filters.status);
  }
  if (filters.therapistId) {
    conditions.push("therapist_id = ?");
    params.push(filters.therapistId);
  }
  if (filters.operationsOwnerId) {
    conditions.push("operations_owner_id = ?");
    params.push(filters.operationsOwnerId);
  }
  if (filters.renewalIntent) {
    conditions.push("renewal_intent = ?");
    params.push(filters.renewalIntent);
  }
  if (Array.isArray(filters.renewalIntents) && filters.renewalIntents.length > 0) {
    conditions.push(`renewal_intent IN (${filters.renewalIntents.map(() => "?").join(", ")})`);
    params.push(...filters.renewalIntents);
  }
  if (filters.statusOrRenewalIntents) {
    const renewalIntents = filters.statusOrRenewalIntents.renewalIntents || [];
    const clauses = [];
    if (filters.statusOrRenewalIntents.status) {
      clauses.push("status = ?");
      params.push(filters.statusOrRenewalIntents.status);
    }
    if (renewalIntents.length > 0) {
      clauses.push(`renewal_intent IN (${renewalIntents.map(() => "?").join(", ")})`);
      params.push(...renewalIntents);
    }
    if (clauses.length > 0) conditions.push(`(${clauses.join(" OR ")})`);
  }
  if (filters.riskLevel) {
    conditions.push("risk_level >= ?");
    params.push(filters.riskLevel);
  }
  if (filters.nextFollowupOnOrBefore) {
    conditions.push("next_followup_date IS NOT NULL AND next_followup_date != '' AND next_followup_date <= ?");
    params.push(filters.nextFollowupOnOrBefore);
  }
  if (filters.nextTreatmentOnOrBefore) {
    conditions.push("next_treatment_date IS NOT NULL AND next_treatment_date != '' AND next_treatment_date <= ?");
    params.push(filters.nextTreatmentOnOrBefore);
  }
  if (filters.nextTreatmentOnOrAfter) {
    conditions.push("next_treatment_date IS NOT NULL AND next_treatment_date != '' AND next_treatment_date >= ?");
    params.push(filters.nextTreatmentOnOrAfter);
  }
  if (filters.lastVisitOnOrBefore) {
    conditions.push("last_visit IS NOT NULL AND last_visit != '' AND last_visit <= ?");
    params.push(filters.lastVisitOnOrBefore);
  }
  if (filters.search) {
    conditions.push("(name LIKE ? OR phone LIKE ? OR issue LIKE ? OR goal LIKE ? OR assessment LIKE ? OR tags LIKE ?)");
    const searchPattern = `%${filters.search}%`;
    params.push(searchPattern, searchPattern, searchPattern, searchPattern, searchPattern, searchPattern);
  }

  return { where: conditions.join(" AND "), params };
}

function findAll(filters = {}) {
  const db = getDb();
  const { where, params } = buildWhere(filters);
  const sql = `SELECT * FROM customers WHERE ${where} ORDER BY created_at DESC`;
  const rows = db.prepare(sql).all(...params);
  return rows.map(mapRow);
}

function findPage(filters = {}, page, pageSize) {
  const db = getDb();
  const { page: p, pageSize: ps, offset } = pageParams(page, pageSize);
  const { where, params } = buildWhere(filters);
  const total = db.prepare(`SELECT COUNT(*) AS count FROM customers WHERE ${where}`).get(...params).count;
  const rows = db
    .prepare(`SELECT * FROM customers WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, ps, offset);
  return { items: rows.map(mapRow), total, page: p, pageSize: ps };
}

function update(id, data) {
  const db = getDb();
  const fields = [];
  const params = [];

  const allowedFields = [
    "name",
    "gender",
    "age",
    "phone",
    "source",
    "stage",
    "status",
    "riskLevel",
    "issue",
    "assessment",
    "goal",
    "contraindications",
    "nextFollowupDate",
    "nextTreatmentDate",
    "packageValue",
    "expectedRenewalValue",
    "renewalIntent",
    "riskReason",
    "lastVisit",
    "adherence",
    "intentScore",
    "operationsOwnerId",
    "therapistId",
    "tags",
    "summary",
    "memberMessage",
    "teamPlan",
    "ai",
    "followups",
  ];

  const fieldMap = {
    riskLevel: "risk_level",
    nextFollowupDate: "next_followup_date",
    nextTreatmentDate: "next_treatment_date",
    packageValue: "package_value",
    expectedRenewalValue: "expected_renewal_value",
    renewalIntent: "renewal_intent",
    riskReason: "risk_reason",
    lastVisit: "last_visit",
    intentScore: "intent_score",
    operationsOwnerId: "operations_owner_id",
    therapistId: "therapist_id",
    memberMessage: "member_message",
    teamPlan: "team_plan",
  };

  for (const key of Object.keys(data)) {
    if (!allowedFields.includes(key)) continue;
    const dbField = fieldMap[key] || key;
    fields.push(`${dbField} = ?`);

    // Handle JSON fields
    if (["tags", "ai", "followups"].includes(key)) {
      params.push(JSON.stringify(data[key]));
    } else if (["operationsOwnerId", "therapistId"].includes(key) && !data[key]) {
      params.push(null);
    } else {
      params.push(data[key]);
    }
  }

  if (fields.length === 0) return findById(id);

  params.push(id);
  const sql = `UPDATE customers SET ${fields.join(", ")} WHERE id = ? AND deleted_at IS NULL`;
  db.prepare(sql).run(...params);

  return findById(id);
}

function softDelete(id) {
  const db = getDb();
  db.prepare("UPDATE customers SET deleted_at = datetime('now') WHERE id = ?").run(id);
}

function restore(id) {
  const db = getDb();
  db.prepare("UPDATE customers SET deleted_at = NULL WHERE id = ?").run(id);
}

function hardDelete(id) {
  const db = getDb();
  db.prepare("DELETE FROM customers WHERE id = ?").run(id);
}

function findByTherapist(therapistId) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM customers WHERE therapist_id = ? AND deleted_at IS NULL ORDER BY created_at DESC")
    .all(therapistId);
  return rows.map(mapRow);
}

function findByStage(stage) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM customers WHERE stage = ? AND deleted_at IS NULL ORDER BY created_at DESC")
    .all(stage);
  return rows.map(mapRow);
}

function findByStatus(status) {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM customers WHERE status = ? AND deleted_at IS NULL ORDER BY created_at DESC")
    .all(status);
  return rows.map(mapRow);
}

function search(query) {
  const db = getDb();
  const pattern = `%${query}%`;
  const rows = db
    .prepare("SELECT * FROM customers WHERE (name LIKE ? OR phone LIKE ?) AND deleted_at IS NULL ORDER BY name")
    .all(pattern, pattern);
  return rows.map(mapRow);
}

// Map database row to application object (camelCase + JSON parsing)
function mapRow(row) {
  return {
    id: row.id,
    name: row.name,
    gender: row.gender || "",
    age: row.age || null,
    phone: row.phone || "",
    source: row.source || "",
    stage: row.stage,
    status: row.status,
    riskLevel: row.risk_level || null,
    issue: row.issue || "",
    assessment: row.assessment || "",
    goal: row.goal || "",
    contraindications: row.contraindications || "",
    nextFollowupDate: row.next_followup_date || "",
    nextTreatmentDate: row.next_treatment_date || "",
    packageValue: row.package_value || null,
    expectedRenewalValue: row.expected_renewal_value || null,
    renewalIntent: row.renewal_intent || "",
    riskReason: row.risk_reason || "",
    lastVisit: row.last_visit || "",
    adherence: row.adherence || "",
    intentScore: row.intent_score || null,
    operationsOwnerId: row.operations_owner_id || "",
    therapistId: row.therapist_id || "",
    tags: row.tags ? JSON.parse(row.tags) : [],
    summary: row.summary || "",
    memberMessage: row.member_message || "",
    teamPlan: row.team_plan || "",
    ai: row.ai ? JSON.parse(row.ai) : {},
    followups: row.followups ? JSON.parse(row.followups) : [],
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
  findByTherapist,
  findByStage,
  findByStatus,
  search,
};
