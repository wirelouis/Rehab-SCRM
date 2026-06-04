#!/usr/bin/env node
/**
 * Import JSON data into SQLite database using repositories
 *
 * Usage:
 *   node tools/import-json.js <input-file> [options]
 *
 * Options:
 *   --dry-run          Show what would be imported without making changes
 *   --skip-existing    Skip records that already exist (default: error on duplicate)
 *   --update-existing  Update existing records instead of skipping
 *   --clear-first      Clear all tables before importing (DANGEROUS!)
 *
 * Examples:
 *   node tools/import-json.js backup.json
 *   node tools/import-json.js backup.json --dry-run
 *   node tools/import-json.js backup.json --skip-existing
 */

const fs = require("fs");
const path = require("path");
const { getDb } = require("../lib/db");
const customerRepo = require("../lib/repositories/customerRepo");
const taskRepo = require("../lib/repositories/taskRepo");
const userRepo = require("../lib/repositories/userRepo");

function importFromJson(jsonPath, options = {}) {
  const { dryRun = false, skipExisting = false, updateExisting = false, clearFirst = false } = options;

  // Read and parse JSON
  const json = fs.readFileSync(jsonPath, "utf-8");
  const workspace = JSON.parse(json);

  const stats = {
    users: { created: 0, updated: 0, skipped: 0, errors: 0 },
    customers: { created: 0, updated: 0, skipped: 0, errors: 0 },
    tasks: { created: 0, updated: 0, skipped: 0, errors: 0 },
    activities: { created: 0, updated: 0, skipped: 0, errors: 0 },
  };

  const db = getDb();

  if (dryRun) {
    console.log("DRY RUN - No changes will be made\n");
  }

  // Clear tables if requested
  if (clearFirst && !dryRun) {
    console.log("⚠️  Clearing all tables...");
    db.exec("DELETE FROM activities");
    db.exec("DELETE FROM tasks");
    db.exec("DELETE FROM customers");
    db.exec("DELETE FROM users");
    console.log("✓ Tables cleared\n");
  }

  // Import users
  console.log(`Importing ${workspace.users?.length || 0} users...`);
  for (const user of workspace.users || []) {
    try {
      const existing = userRepo.findById(user.id, { includeDeleted: true });

      if (existing && !updateExisting && !skipExisting) {
        stats.users.errors++;
        console.error(`  ✗ User ${user.id} already exists`);
        continue;
      }

      if (existing && skipExisting) {
        stats.users.skipped++;
        continue;
      }

      if (!dryRun) {
        if (existing && updateExisting) {
          userRepo.update(user.id, {
            account: user.account,
            name: user.name,
            title: user.title,
            role: user.role,
            // Don't update password on import for security
          });
          stats.users.updated++;
        } else {
          userRepo.create({
            id: user.id,
            account: user.account,
            password: user.password || "$2b$10$placeholder", // Placeholder if missing
            name: user.name,
            title: user.title || "",
            role: user.role,
          });
          stats.users.created++;
        }
      } else {
        stats.users.created++;
      }
    } catch (err) {
      stats.users.errors++;
      console.error(`  ✗ Error importing user ${user.id}:`, err.message);
    }
  }

  // Import customers
  console.log(`Importing ${workspace.customers?.length || 0} customers...`);
  for (const customer of workspace.customers || []) {
    try {
      const existing = customerRepo.findById(customer.id, { includeDeleted: true });

      if (existing && !updateExisting && !skipExisting) {
        stats.customers.errors++;
        console.error(`  ✗ Customer ${customer.id} already exists`);
        continue;
      }

      if (existing && skipExisting) {
        stats.customers.skipped++;
        continue;
      }

      if (!dryRun) {
        const customerData = {
          name: customer.name,
          gender: customer.gender || "",
          age: customer.age || null,
          phone: customer.phone || "",
          source: customer.source || "",
          stage: customer.stage || "初诊建档",
          status: customer.status || "待跟进",
          riskLevel: customer.riskLevel || null,
          issue: customer.issue || "",
          goal: customer.goal || "",
          packageValue: customer.packageValue || null,
          expectedRenewalValue: customer.expectedRenewalValue || null,
          lastVisit: customer.lastVisit || "",
          adherence: customer.adherence || "",
          intentScore: customer.intentScore || null,
          operationsOwnerId: customer.operationsOwnerId || "",
          therapistId: customer.therapistId || "",
          tags: customer.tags || [],
          summary: customer.summary || "",
          memberMessage: customer.memberMessage || "",
          teamPlan: customer.teamPlan || "",
          ai: customer.ai || null,
          followups: customer.followups || [],
        };

        if (existing && updateExisting) {
          customerRepo.update(customer.id, customerData);
          stats.customers.updated++;
        } else {
          customerRepo.create({
            id: customer.id,
            ...customerData,
          });
          stats.customers.created++;
        }
      } else {
        stats.customers.created++;
      }
    } catch (err) {
      stats.customers.errors++;
      console.error(`  ✗ Error importing customer ${customer.id}:`, err.message);
    }
  }

  // Import tasks
  console.log(`Importing ${workspace.tasks?.length || 0} tasks...`);
  for (const task of workspace.tasks || []) {
    try {
      const existing = taskRepo.findById(task.id, { includeDeleted: true });

      if (existing && !updateExisting && !skipExisting) {
        stats.tasks.errors++;
        console.error(`  ✗ Task ${task.id} already exists`);
        continue;
      }

      if (existing && skipExisting) {
        stats.tasks.skipped++;
        continue;
      }

      if (!dryRun) {
        const taskData = {
          customerId: task.customerId,
          title: task.title,
          type: task.type || "",
          note: task.description || "",
          priority: task.priority || "medium",
          status: task.status || "open",
          assignedRole: task.assignedRole || "",
          assignedUserId: task.assignedUserId || "",
          dueDate: task.dueDate || "",
          completedAt: task.completedAt || "",
          nextStep: task.nextStep || "",
          reason: task.reason || "",
          ai: task.ai || null,
        };

        if (existing && updateExisting) {
          taskRepo.update(task.id, taskData);
          stats.tasks.updated++;
        } else {
          taskRepo.create({
            id: task.id,
            ...taskData,
          });
          stats.tasks.created++;
        }
      } else {
        stats.tasks.created++;
      }
    } catch (err) {
      stats.tasks.errors++;
      console.error(`  ✗ Error importing task ${task.id}:`, err.message);
    }
  }

  // Import activities (direct SQL since we don't have activityRepo yet)
  console.log(`Importing ${workspace.activities?.length || 0} activities...`);
  if (!dryRun) {
    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO activities (id, date, type, customer_id, actor, content)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const activity of workspace.activities || []) {
      try {
        const result = insertStmt.run(
          activity.id,
          activity.timestamp || activity.date || new Date().toISOString().slice(0, 10),
          activity.type,
          activity.customerId,
          activity.userId || activity.actor || "",
          activity.content
        );
        if (result.changes > 0) {
          stats.activities.created++;
        } else {
          stats.activities.skipped++;
        }
      } catch (err) {
        stats.activities.errors++;
        console.error(`  ✗ Error importing activity ${activity.id}:`, err.message);
      }
    }
  } else {
    stats.activities.created = workspace.activities?.length || 0;
  }

  // Print summary
  console.log("\n" + "=".repeat(50));
  console.log("Import Summary:");
  console.log("=".repeat(50));

  for (const [table, counts] of Object.entries(stats)) {
    console.log(`\n${table.toUpperCase()}:`);
    console.log(`  Created: ${counts.created}`);
    if (counts.updated > 0) console.log(`  Updated: ${counts.updated}`);
    if (counts.skipped > 0) console.log(`  Skipped: ${counts.skipped}`);
    if (counts.errors > 0) console.log(`  Errors:  ${counts.errors}`);
  }

  const totalCreated = Object.values(stats).reduce((sum, s) => sum + s.created, 0);
  const totalUpdated = Object.values(stats).reduce((sum, s) => sum + s.updated, 0);
  const totalErrors = Object.values(stats).reduce((sum, s) => sum + s.errors, 0);

  console.log("\n" + "=".repeat(50));
  console.log(`Total: ${totalCreated} created, ${totalUpdated} updated, ${totalErrors} errors`);

  if (dryRun) {
    console.log("\n⚠️  DRY RUN - No changes were made");
  } else {
    console.log("\n✓ Import completed");
  }

  return stats;
}

// CLI execution
if (require.main === module) {
  const args = process.argv.slice(2);
  const inputFile = args[0];

  if (!inputFile) {
    console.error("Usage: node import-json.js <input-file> [options]");
    console.error("\nOptions:");
    console.error("  --dry-run          Show what would be imported without making changes");
    console.error("  --skip-existing    Skip records that already exist");
    console.error("  --update-existing  Update existing records");
    console.error("  --clear-first      Clear all tables before importing (DANGEROUS!)");
    process.exit(1);
  }

  if (!fs.existsSync(inputFile)) {
    console.error(`Error: File not found: ${inputFile}`);
    process.exit(1);
  }

  const options = {
    dryRun: args.includes("--dry-run"),
    skipExisting: args.includes("--skip-existing"),
    updateExisting: args.includes("--update-existing"),
    clearFirst: args.includes("--clear-first"),
  };

  try {
    importFromJson(inputFile, options);
  } catch (err) {
    console.error("\nFatal error:", err.message);
    process.exit(1);
  }
}

module.exports = { importFromJson };
