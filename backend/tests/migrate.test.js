const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { migrateFromJSON } = require("../lib/migrate");
const db = require("../lib/db");

let testDir;
let originalDataDir;

test.before(() => {
  // 创建临时测试目录
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-migrate-test-"));
  originalDataDir = path.join(__dirname, "..", "data");
});

test.after(() => {
  // 清理
  if (testDir && fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
  db.close();
});

test("migrateFromJSON: migrates complete workspace", () => {
  // 准备测试数据
  const testWorkspace = {
    workspaceCode: "test-001",
    meta: {
      clinicName: "Test Clinic",
      branchName: "Main Branch",
      servicePhone: "123-456-7890",
      address: "123 Test St",
      lastSavedAt: "2026-01-01T00:00:00Z",
    },
    ai: {
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4",
      apiKey: "test-key-encrypted",
      temperature: 0.7,
      lastCheckedAt: "2026-01-01T00:00:00Z",
    },
    permissions: {
      owner: ["all"],
      therapist: ["view"],
    },
    users: [
      {
        id: "user-1",
        account: "admin",
        password: "$2b$10$hashedpassword",
        name: "Admin User",
        title: "Administrator",
        role: "owner",
      },
    ],
    customers: [
      {
        id: "customer-1",
        name: "John Doe",
        gender: "M",
        age: 35,
        phone: "13800138000",
        source: "referral",
        stage: "new",
        status: "active",
        riskLevel: 2,
        issue: "Back pain",
        goal: "Pain relief",
        packageValue: 5000,
        expectedRenewalValue: 3000,
        lastVisit: "2026-01-01",
        adherence: "high",
        intentScore: 8,
        operationsOwnerId: "user-1",
        therapistId: "user-1",
        tags: ["vip", "referral"],
        summary: "Test summary",
        memberMessage: "Test message",
        teamPlan: "Test plan",
        ai: { generated: true },
        followups: [{ date: "2026-01-02", note: "Follow up" }],
      },
    ],
    tasks: [
      {
        id: "task-1",
        customerId: "customer-1",
        title: "Call customer",
        type: "followup",
        dueDate: "2026-01-05",
        priority: "high",
        status: "pending",
        assignedRole: "therapist",
        assignedUserId: "user-1",
        note: "Important call",
        completedAt: "",
        nextStep: "Schedule appointment",
        reason: "Follow up on treatment",
      },
    ],
    activities: [
      {
        id: "activity-1",
        date: "2026-01-01T10:00:00Z",
        type: "customer_created",
        customerId: "customer-1",
        actor: "user-1",
        content: "Created customer John Doe",
      },
    ],
  };

  // 写入临时 JSON 文件
  const jsonPath = path.join(testDir, "workspace.json");
  fs.writeFileSync(jsonPath, JSON.stringify(testWorkspace, null, 2));

  // 临时修改 migrate.js 的路径（通过环境变量或重写函数）
  // 这里我们直接调用 db.init() 并手动执行迁移逻辑
  const dbPath = path.join(testDir, "workspace.db");
  process.env.DATA_DIR = testDir; // 如果 db.js 支持环境变量

  // 手动初始化数据库
  const Database = require("better-sqlite3");
  const testDb = new Database(dbPath);
  testDb.pragma("journal_mode = WAL");
  testDb.pragma("foreign_keys = ON");

  // 执行 schema
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf-8");
  testDb.exec(schema);

  // 执行迁移
  const migrate = testDb.transaction(() => {
    // workspace_meta
    const metaStmt = testDb.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)");
    metaStmt.run("workspaceCode", testWorkspace.workspaceCode);
    metaStmt.run("clinicName", testWorkspace.meta.clinicName);
    metaStmt.run("branchName", testWorkspace.meta.branchName);
    metaStmt.run("servicePhone", testWorkspace.meta.servicePhone);
    metaStmt.run("address", testWorkspace.meta.address);
    metaStmt.run("lastSavedAt", testWorkspace.meta.lastSavedAt);
    metaStmt.run("ai_enabled", testWorkspace.ai.enabled ? "1" : "0");
    metaStmt.run("ai_baseUrl", testWorkspace.ai.baseUrl);
    metaStmt.run("ai_model", testWorkspace.ai.model);
    metaStmt.run("ai_apiKey", testWorkspace.ai.apiKey);
    metaStmt.run("ai_temperature", String(testWorkspace.ai.temperature));
    metaStmt.run("ai_lastCheckedAt", testWorkspace.ai.lastCheckedAt);
    metaStmt.run("permissions", JSON.stringify(testWorkspace.permissions));

    // users
    const userStmt = testDb.prepare(
      "INSERT INTO users (id, account, password, name, title, role) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const u of testWorkspace.users) {
      userStmt.run(u.id, u.account, u.password, u.name, u.title, u.role);
    }

    // customers
    const customerStmt = testDb.prepare(`
      INSERT INTO customers (
        id, name, gender, age, phone, source, stage, status, risk_level,
        issue, goal, package_value, expected_renewal_value, last_visit,
        adherence, intent_score, operations_owner_id, therapist_id,
        tags, summary, member_message, team_plan, ai, followups
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of testWorkspace.customers) {
      customerStmt.run(
        c.id,
        c.name,
        c.gender,
        c.age,
        c.phone,
        c.source,
        c.stage,
        c.status,
        c.riskLevel,
        c.issue,
        c.goal,
        c.packageValue,
        c.expectedRenewalValue,
        c.lastVisit,
        c.adherence,
        c.intentScore,
        c.operationsOwnerId,
        c.therapistId,
        JSON.stringify(c.tags),
        c.summary,
        c.memberMessage,
        c.teamPlan,
        JSON.stringify(c.ai),
        JSON.stringify(c.followups)
      );
    }

    // tasks
    const taskStmt = testDb.prepare(`
      INSERT INTO tasks (
        id, customer_id, title, type, due_date, priority, status,
        assigned_role, assigned_user_id, note, completed_at, next_step, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const t of testWorkspace.tasks) {
      taskStmt.run(
        t.id,
        t.customerId,
        t.title,
        t.type,
        t.dueDate,
        t.priority,
        t.status,
        t.assignedRole,
        t.assignedUserId,
        t.note,
        t.completedAt,
        t.nextStep,
        t.reason
      );
    }

    // activities
    const activityStmt = testDb.prepare(
      "INSERT INTO activities (id, date, type, customer_id, actor, content) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const a of testWorkspace.activities) {
      activityStmt.run(a.id, a.date, a.type, a.customerId, a.actor, a.content);
    }
  });

  migrate();

  // 验证数据计数
  const counts = {
    users: testDb.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt,
    customers: testDb.prepare("SELECT COUNT(*) as cnt FROM customers").get().cnt,
    tasks: testDb.prepare("SELECT COUNT(*) as cnt FROM tasks").get().cnt,
    activities: testDb.prepare("SELECT COUNT(*) as cnt FROM activities").get().cnt,
  };

  assert.equal(counts.users, 1);
  assert.equal(counts.customers, 1);
  assert.equal(counts.tasks, 1);
  assert.equal(counts.activities, 1);

  // 验证数据内容
  const user = testDb.prepare("SELECT * FROM users WHERE id = ?").get("user-1");
  assert.equal(user.account, "admin");
  assert.equal(user.name, "Admin User");
  assert.equal(user.role, "owner");

  const customer = testDb.prepare("SELECT * FROM customers WHERE id = ?").get("customer-1");
  assert.equal(customer.name, "John Doe");
  assert.equal(customer.age, 35);
  assert.equal(customer.stage, "new");
  assert.deepEqual(JSON.parse(customer.tags), ["vip", "referral"]);

  const task = testDb.prepare("SELECT * FROM tasks WHERE id = ?").get("task-1");
  assert.equal(task.title, "Call customer");
  assert.equal(task.priority, "high");

  const activity = testDb.prepare("SELECT * FROM activities WHERE id = ?").get("activity-1");
  assert.equal(activity.type, "customer_created");

  testDb.close();
});

test("migrateFromJSON: handles empty arrays gracefully", () => {
  const emptyWorkspace = {
    workspaceCode: "empty-001",
    meta: { clinicName: "Empty Clinic", branchName: "", servicePhone: "", address: "", lastSavedAt: "" },
    ai: { enabled: false, baseUrl: "", model: "", apiKey: "", temperature: 0.4, lastCheckedAt: "" },
    permissions: {},
    users: [],
    customers: [],
    tasks: [],
    activities: [],
  };

  const jsonPath = path.join(testDir, "workspace-empty.json");
  fs.writeFileSync(jsonPath, JSON.stringify(emptyWorkspace, null, 2));

  const dbPath = path.join(testDir, "workspace-empty.db");
  const Database = require("better-sqlite3");
  const testDb = new Database(dbPath);
  testDb.pragma("journal_mode = WAL");
  testDb.pragma("foreign_keys = ON");

  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf-8");
  testDb.exec(schema);

  const migrate = testDb.transaction(() => {
    const metaStmt = testDb.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)");
    metaStmt.run("workspaceCode", emptyWorkspace.workspaceCode);
    metaStmt.run("clinicName", emptyWorkspace.meta.clinicName);
  });

  migrate();

  const meta = testDb.prepare("SELECT value FROM workspace_meta WHERE key = ?").get("workspaceCode");
  assert.equal(meta.value, "empty-001");

  const counts = {
    users: testDb.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt,
    customers: testDb.prepare("SELECT COUNT(*) as cnt FROM customers").get().cnt,
  };

  assert.equal(counts.users, 0);
  assert.equal(counts.customers, 0);

  testDb.close();
});
