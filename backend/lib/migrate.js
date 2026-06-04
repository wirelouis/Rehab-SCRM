#!/usr/bin/env node
// 从 workspace.json 一次性迁移到 SQLite

const fs = require("fs");
const path = require("path");
const db = require("./db");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const JSON_FILE = path.join(DATA_DIR, "workspace.json");

function migrateFromJSON() {
  console.log("=== Rehab-SCRM JSON → SQLite 迁移工具 ===\n");

  // 1. 检查 JSON 文件
  if (!fs.existsSync(JSON_FILE)) {
    console.error(`❌ 未找到 ${JSON_FILE}`);
    process.exit(1);
  }

  // 2. 读取 JSON
  console.log(`📖 读取 ${JSON_FILE}...`);
  const workspace = JSON.parse(fs.readFileSync(JSON_FILE, "utf-8"));
  console.log(`   - workspaceCode: ${workspace.workspaceCode}`);
  console.log(`   - users: ${(workspace.users || []).length}`);
  console.log(`   - customers: ${(workspace.customers || []).length}`);
  console.log(`   - tasks: ${(workspace.tasks || []).length}`);
  console.log(`   - activities: ${(workspace.activities || []).length}\n`);

  // 3. 初始化数据库
  console.log("🔧 初始化 SQLite...");
  const database = db.init();

  // 4. 执行迁移
  console.log("📦 开始迁移...\n");
  const migrate = database.transaction(() => {
    // 4.1 迁移 workspace_meta
    console.log("  • workspace_meta...");
    const metaStmt = database.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)");
    metaStmt.run("workspaceCode", workspace.workspaceCode);
    metaStmt.run("clinicName", workspace.meta?.clinicName || "");
    metaStmt.run("branchName", workspace.meta?.branchName || "");
    metaStmt.run("servicePhone", workspace.meta?.servicePhone || "");
    metaStmt.run("address", workspace.meta?.address || "");
    metaStmt.run("lastSavedAt", workspace.meta?.lastSavedAt || "");
    metaStmt.run("ai_enabled", workspace.ai?.enabled ? "1" : "0");
    metaStmt.run("ai_baseUrl", workspace.ai?.baseUrl || "");
    metaStmt.run("ai_model", workspace.ai?.model || "");
    metaStmt.run("ai_apiKey", workspace.ai?.apiKey || "");
    metaStmt.run("ai_temperature", String(workspace.ai?.temperature || 0.4));
    metaStmt.run("ai_lastCheckedAt", workspace.ai?.lastCheckedAt || "");
    metaStmt.run("permissions", JSON.stringify(workspace.permissions || {}));

    // 4.2 迁移 users
    console.log("  • users...");
    const userStmt = database.prepare(`
      INSERT OR REPLACE INTO users (id, account, password, name, title, role)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const user of workspace.users || []) {
      userStmt.run(user.id, user.account, user.password, user.name, user.title || "", user.role);
    }

    // 4.3 迁移 customers
    console.log("  • customers...");
    const customerStmt = database.prepare(`
      INSERT OR REPLACE INTO customers (
        id, name, gender, age, phone, source, stage, status, risk_level,
        issue, goal, package_value, expected_renewal_value, last_visit,
        adherence, intent_score, operations_owner_id, therapist_id,
        tags, summary, member_message, team_plan, ai, followups
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of workspace.customers || []) {
      customerStmt.run(
        c.id,
        c.name,
        c.gender || "",
        c.age || null,
        c.phone || "",
        c.source || "",
        c.stage,
        c.status,
        c.riskLevel || null,
        c.issue || "",
        c.goal || "",
        c.packageValue || null,
        c.expectedRenewalValue || null,
        c.lastVisit || "",
        c.adherence || "",
        c.intentScore || null,
        c.operationsOwnerId || "",
        c.therapistId || "",
        JSON.stringify(c.tags || []),
        c.summary || "",
        c.memberMessage || "",
        c.teamPlan || "",
        JSON.stringify(c.ai || {}),
        JSON.stringify(c.followups || [])
      );
    }

    // 4.4 迁移 tasks
    console.log("  • tasks...");
    const taskStmt = database.prepare(`
      INSERT OR REPLACE INTO tasks (
        id, customer_id, title, type, due_date, priority, status,
        assigned_role, assigned_user_id, note, completed_at, next_step, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const t of workspace.tasks || []) {
      taskStmt.run(
        t.id,
        t.customerId || "",
        t.title,
        t.type || "",
        t.dueDate || "",
        t.priority || "",
        t.status,
        t.assignedRole || "",
        t.assignedUserId || "",
        t.note || "",
        t.completedAt || "",
        t.nextStep || "",
        t.reason || ""
      );
    }

    // 4.5 迁移 activities
    console.log("  • activities...");
    const activityStmt = database.prepare(`
      INSERT OR REPLACE INTO activities (id, date, type, customer_id, actor, content)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const a of workspace.activities || []) {
      activityStmt.run(a.id, a.date, a.type, a.customerId || "", a.actor || "", a.content || "");
    }
  });

  migrate();

  // 5. 校验
  console.log("\n✅ 迁移完成，校验数据...");
  const counts = {
    users: database.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt,
    customers: database.prepare("SELECT COUNT(*) as cnt FROM customers").get().cnt,
    tasks: database.prepare("SELECT COUNT(*) as cnt FROM tasks").get().cnt,
    activities: database.prepare("SELECT COUNT(*) as cnt FROM activities").get().cnt,
  };

  console.log(`   - users: ${counts.users} (JSON: ${(workspace.users || []).length})`);
  console.log(`   - customers: ${counts.customers} (JSON: ${(workspace.customers || []).length})`);
  console.log(`   - tasks: ${counts.tasks} (JSON: ${(workspace.tasks || []).length})`);
  console.log(`   - activities: ${counts.activities} (JSON: ${(workspace.activities || []).length})`);

  const errors = [];
  if (counts.users !== (workspace.users || []).length) errors.push("users");
  if (counts.customers !== (workspace.customers || []).length) errors.push("customers");
  if (counts.tasks !== (workspace.tasks || []).length) errors.push("tasks");
  if (counts.activities !== (workspace.activities || []).length) errors.push("activities");

  if (errors.length > 0) {
    console.error(`\n❌ 数据不一致：${errors.join(", ")}`);
    process.exit(1);
  }

  console.log("\n🎉 迁移成功！所有数据已导入 SQLite。");
  db.close();
}

// CLI 执行
if (require.main === module) {
  try {
    migrateFromJSON();
  } catch (err) {
    console.error(`\n❌ 迁移失败：${err.message}`);
    console.error(err.stack);
    process.exit(1);
  }
}

module.exports = { migrateFromJSON };
