#!/usr/bin/env node
/**
 * Export SQLite database to JSON format
 *
 * Usage:
 *   node tools/export-json.js [output-file]
 *
 * If no output file specified, prints to stdout
 */

const fs = require("fs");
const path = require("path");
const { getDb } = require("../lib/db");

function exportToJson(options = {}) {
  const { includeDeleted = false, pretty = true } = options;

  const db = getDb();

  // Build WHERE clause for soft delete filtering
  const whereClause = includeDeleted ? "" : "WHERE deleted_at IS NULL";

  // Export users (exclude passwords for security)
  const users = db
    .prepare(
      `
    SELECT id, account, name, title, role, created_at, updated_at, deleted_at
    FROM users ${whereClause}
  `
    )
    .all();

  // Export customers with JSON field parsing
  const customersRaw = db
    .prepare(
      `
    SELECT * FROM customers ${whereClause}
  `
    )
    .all();

  const customers = customersRaw.map((row) => ({
    id: row.id,
    name: row.name,
    gender: row.gender,
    age: row.age,
    phone: row.phone,
    source: row.source,
    stage: row.stage,
    status: row.status,
    riskLevel: row.risk_level,
    issue: row.issue,
    goal: row.goal,
    packageValue: row.package_value,
    expectedRenewalValue: row.expected_renewal_value,
    lastVisit: row.last_visit,
    adherence: row.adherence,
    intentScore: row.intent_score,
    operationsOwnerId: row.operations_owner_id,
    therapistId: row.therapist_id,
    tags: row.tags ? JSON.parse(row.tags) : [],
    summary: row.summary,
    memberMessage: row.member_message,
    teamPlan: row.team_plan,
    ai: row.ai ? JSON.parse(row.ai) : null,
    followups: row.followups ? JSON.parse(row.followups) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  }));

  // Export tasks with JSON field parsing
  const tasksRaw = db
    .prepare(
      `
    SELECT * FROM tasks ${whereClause}
  `
    )
    .all();

  const tasks = tasksRaw.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    title: row.title,
    type: row.type,
    description: row.note,
    priority: row.priority,
    status: row.status,
    assignedRole: row.assigned_role,
    assignedUserId: row.assigned_user_id,
    dueDate: row.due_date,
    completedAt: row.completed_at,
    nextStep: row.next_step,
    reason: row.reason,
    ai: row.ai ? JSON.parse(row.ai) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  }));

  // Export activities
  const activitiesRaw = db
    .prepare(
      `
    SELECT * FROM activities ${includeDeleted ? "" : "WHERE deleted_at IS NULL"}
  `
    )
    .all();

  const activities = activitiesRaw.map((row) => ({
    id: row.id,
    customerId: row.customer_id,
    userId: row.actor, // Map actor to userId for compatibility
    type: row.type,
    content: row.content,
    timestamp: row.date,
    deletedAt: row.deleted_at,
  }));

  // Build workspace object
  const workspace = {
    workspaceCode: "rehab-scrm",
    meta: {
      lastSavedAt: new Date().toISOString(),
      exportedAt: new Date().toISOString(),
      includeDeleted,
    },
    users,
    customers,
    tasks,
    activities,
  };

  return pretty ? JSON.stringify(workspace, null, 2) : JSON.stringify(workspace);
}

// CLI execution
if (require.main === module) {
  const args = process.argv.slice(2);
  const outputFile = args[0];
  const includeDeleted = args.includes("--include-deleted");
  const pretty = !args.includes("--compact");

  try {
    const json = exportToJson({ includeDeleted, pretty });

    if (outputFile) {
      fs.writeFileSync(outputFile, json, "utf-8");
      console.log(`✓ Exported to ${outputFile}`);
      console.log(`  Users: ${JSON.parse(json).users.length}`);
      console.log(`  Customers: ${JSON.parse(json).customers.length}`);
      console.log(`  Tasks: ${JSON.parse(json).tasks.length}`);
      console.log(`  Activities: ${JSON.parse(json).activities.length}`);
    } else {
      console.log(json);
    }
  } catch (err) {
    console.error("Error exporting:", err.message);
    process.exit(1);
  }
}

module.exports = { exportToJson };
