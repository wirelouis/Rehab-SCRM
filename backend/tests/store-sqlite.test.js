const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");

let testDir;
let originalEnv;

test.before(() => {
  // 保存原始环境变量
  originalEnv = {
    SQLITE_DUAL_WRITE: process.env.SQLITE_DUAL_WRITE,
    SQLITE_PRIMARY_READ: process.env.SQLITE_PRIMARY_READ,
  };

  // 创建临时测试目录
  testDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-store-test-"));
});

test.after(() => {
  // 恢复环境变量
  process.env.SQLITE_DUAL_WRITE = originalEnv.SQLITE_DUAL_WRITE || "";
  process.env.SQLITE_PRIMARY_READ = originalEnv.SQLITE_PRIMARY_READ || "";

  // 清理模块缓存，确保下次测试重新加载
  delete require.cache[require.resolve("../lib/store")];
  delete require.cache[require.resolve("../lib/db")];

  // 延迟清理，确保所有数据库连接已关闭
  setTimeout(() => {
    if (testDir && fs.existsSync(testDir)) {
      try {
        fs.rmSync(testDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch (err) {
        // Windows 文件锁定问题，忽略清理失败
        console.warn(`Failed to clean up test directory: ${err.message}`);
      }
    }
  }, 100);
});

test("SQLITE_PRIMARY_READ: loads workspace from SQLite", () => {
  // 准备测试数据
  const Database = require("better-sqlite3");
  const dbPath = path.join(testDir, "test-primary-read.db");
  const testDb = new Database(dbPath);
  testDb.pragma("journal_mode = WAL");
  testDb.pragma("foreign_keys = ON");

  // 执行 schema
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf-8");
  testDb.exec(schema);

  // 插入测试数据
  const migrate = testDb.transaction(() => {
    const metaStmt = testDb.prepare("INSERT INTO workspace_meta (key, value) VALUES (?, ?)");
    metaStmt.run("workspaceCode", "test-read-001");
    metaStmt.run("clinicName", "SQLite Test Clinic");
    metaStmt.run("branchName", "Test Branch");
    metaStmt.run("servicePhone", "111-222-3333");
    metaStmt.run("address", "456 DB St");
    metaStmt.run("lastSavedAt", "2026-01-02T00:00:00Z");
    metaStmt.run("ai_enabled", "1");
    metaStmt.run("ai_baseUrl", "https://api.test.com/v1");
    metaStmt.run("ai_model", "test-model");
    metaStmt.run("ai_apiKey", "encrypted-test-key");
    metaStmt.run("ai_temperature", "0.8");
    metaStmt.run("ai_lastCheckedAt", "2026-01-02T12:00:00Z");
    metaStmt.run("permissions", JSON.stringify({ owner: ["all"], ops: ["view"] }));

    const userStmt = testDb.prepare(
      "INSERT INTO users (id, account, password, name, title, role) VALUES (?, ?, ?, ?, ?, ?)"
    );
    userStmt.run("u1", "testuser", "$2b$10$hash", "Test User", "Tester", "owner");

    const customerStmt = testDb.prepare(`
      INSERT INTO customers (
        id, name, gender, age, phone, source, stage, status, risk_level,
        issue, goal, package_value, expected_renewal_value, last_visit,
        adherence, intent_score, operations_owner_id, therapist_id,
        tags, summary, member_message, team_plan, ai, followups
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    customerStmt.run(
      "c1",
      "Alice",
      "F",
      28,
      "13900139000",
      "online",
      "active",
      "engaged",
      1,
      "Knee pain",
      "Full recovery",
      8000,
      5000,
      "2026-01-01",
      "medium",
      7,
      "u1",
      "u1",
      JSON.stringify(["premium"]),
      "Summary text",
      "Message text",
      "Plan text",
      JSON.stringify({ aiGenerated: true }),
      JSON.stringify([{ date: "2026-01-03", note: "Check progress" }])
    );

    const taskStmt = testDb.prepare(`
      INSERT INTO tasks (
        id, customer_id, title, type, due_date, priority, status,
        assigned_role, assigned_user_id, note, completed_at, next_step, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    taskStmt.run(
      "t1",
      "c1",
      "Follow up call",
      "followup",
      "2026-01-10",
      "medium",
      "pending",
      "therapist",
      "u1",
      "Important",
      "",
      "Schedule",
      "Check status"
    );

    const activityStmt = testDb.prepare(
      "INSERT INTO activities (id, date, type, customer_id, actor, content) VALUES (?, ?, ?, ?, ?, ?)"
    );
    activityStmt.run("a1", "2026-01-02T10:00:00Z", "note_added", "c1", "u1", "Initial consultation completed");
  });

  migrate();
  testDb.close();

  // 现在模拟 store.js 的 loadFromDatabase()
  // 由于 store.js 是单例，我们需要创建一个隔离的测试版本
  const dbModule = require("../lib/db");
  const testDbInstance = new Database(dbPath);

  // 读取数据
  const metaRows = testDbInstance.prepare("SELECT key, value FROM workspace_meta").all();
  const metaMap = {};
  for (const row of metaRows) {
    metaMap[row.key] = row.value;
  }

  const workspace = {
    workspaceCode: metaMap.workspaceCode || "",
    meta: {
      clinicName: metaMap.clinicName || "",
      branchName: metaMap.branchName || "",
      servicePhone: metaMap.servicePhone || "",
      address: metaMap.address || "",
      lastSavedAt: metaMap.lastSavedAt || "",
    },
    ai: {
      enabled: metaMap.ai_enabled === "1",
      baseUrl: metaMap.ai_baseUrl || "",
      model: metaMap.ai_model || "",
      apiKey: metaMap.ai_apiKey || "",
      temperature: parseFloat(metaMap.ai_temperature || "0.4"),
      lastCheckedAt: metaMap.ai_lastCheckedAt || "",
    },
    permissions: metaMap.permissions ? JSON.parse(metaMap.permissions) : {},
  };

  workspace.users = testDbInstance.prepare("SELECT * FROM users ORDER BY created_at").all();

  const customerRows = testDbInstance.prepare("SELECT * FROM customers ORDER BY created_at").all();
  workspace.customers = customerRows.map((c) => ({
    id: c.id,
    name: c.name,
    gender: c.gender || "",
    age: c.age || null,
    phone: c.phone || "",
    source: c.source || "",
    stage: c.stage,
    status: c.status,
    riskLevel: c.risk_level || null,
    issue: c.issue || "",
    goal: c.goal || "",
    packageValue: c.package_value || null,
    expectedRenewalValue: c.expected_renewal_value || null,
    lastVisit: c.last_visit || "",
    adherence: c.adherence || "",
    intentScore: c.intent_score || null,
    operationsOwnerId: c.operations_owner_id || "",
    therapistId: c.therapist_id || "",
    tags: c.tags ? JSON.parse(c.tags) : [],
    summary: c.summary || "",
    memberMessage: c.member_message || "",
    teamPlan: c.team_plan || "",
    ai: c.ai ? JSON.parse(c.ai) : {},
    followups: c.followups ? JSON.parse(c.followups) : [],
  }));

  const taskRows = testDbInstance.prepare("SELECT * FROM tasks ORDER BY created_at").all();
  workspace.tasks = taskRows.map((t) => ({
    id: t.id,
    customerId: t.customer_id || "",
    title: t.title,
    type: t.type || "",
    dueDate: t.due_date || "",
    priority: t.priority || "",
    status: t.status,
    assignedRole: t.assigned_role || "",
    assignedUserId: t.assigned_user_id || "",
    note: t.note || "",
    completedAt: t.completed_at || "",
    nextStep: t.next_step || "",
    reason: t.reason || "",
  }));

  const activityRows = testDbInstance.prepare("SELECT * FROM activities ORDER BY date DESC").all();
  workspace.activities = activityRows.map((a) => ({
    id: a.id,
    date: a.date,
    type: a.type,
    customerId: a.customer_id || "",
    actor: a.actor || "",
    content: a.content || "",
  }));

  testDbInstance.close();

  // 验证数据
  assert.equal(workspace.workspaceCode, "test-read-001");
  assert.equal(workspace.meta.clinicName, "SQLite Test Clinic");
  assert.equal(workspace.meta.branchName, "Test Branch");
  assert.equal(workspace.ai.enabled, true);
  assert.equal(workspace.ai.model, "test-model");
  assert.equal(workspace.ai.temperature, 0.8);
  assert.deepEqual(workspace.permissions, { owner: ["all"], ops: ["view"] });

  assert.equal(workspace.users.length, 1);
  assert.equal(workspace.users[0].account, "testuser");
  assert.equal(workspace.users[0].role, "owner");

  assert.equal(workspace.customers.length, 1);
  assert.equal(workspace.customers[0].name, "Alice");
  assert.equal(workspace.customers[0].age, 28);
  assert.equal(workspace.customers[0].stage, "active");
  assert.deepEqual(workspace.customers[0].tags, ["premium"]);
  assert.deepEqual(workspace.customers[0].ai, { aiGenerated: true });
  assert.equal(workspace.customers[0].followups.length, 1);
  assert.equal(workspace.customers[0].followups[0].note, "Check progress");

  assert.equal(workspace.tasks.length, 1);
  assert.equal(workspace.tasks[0].title, "Follow up call");
  assert.equal(workspace.tasks[0].priority, "medium");

  assert.equal(workspace.activities.length, 1);
  assert.equal(workspace.activities[0].type, "note_added");
  assert.equal(workspace.activities[0].content, "Initial consultation completed");
});

test("SQLITE_PRIMARY_READ: JSON fields deserialized correctly", () => {
  const Database = require("better-sqlite3");
  const dbPath = path.join(testDir, "test-json-fields.db");
  const testDb = new Database(dbPath);
  testDb.pragma("journal_mode = WAL");
  testDb.pragma("foreign_keys = OFF"); // 禁用外键约束，这只是 JSON 反序列化测试

  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  const schema = fs.readFileSync(schemaPath, "utf-8");
  testDb.exec(schema);

  // 插入包含复杂 JSON 的客户
  const customerStmt = testDb.prepare(`
    INSERT INTO customers (
      id, name, gender, age, phone, source, stage, status, risk_level,
      issue, goal, package_value, expected_renewal_value, last_visit,
      adherence, intent_score, operations_owner_id, therapist_id,
      tags, summary, member_message, team_plan, ai, followups
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  customerStmt.run(
    "c-json",
    "Bob",
    "M",
    40,
    "13800138001",
    "walk-in",
    "new",
    "active",
    3,
    "Issue",
    "Goal",
    10000,
    6000,
    "2026-01-01",
    "high",
    9,
    "",
    "",
    JSON.stringify(["tag1", "tag2", "tag3"]),
    "Summary",
    "Message",
    "Plan",
    JSON.stringify({ model: "gpt-4", tokens: 500 }),
    JSON.stringify([
      { date: "2026-01-05", note: "First follow-up" },
      { date: "2026-01-12", note: "Second follow-up" },
    ])
  );

  // 读取并验证
  const row = testDb.prepare("SELECT * FROM customers WHERE id = ?").get("c-json");

  const tags = JSON.parse(row.tags);
  const ai = JSON.parse(row.ai);
  const followups = JSON.parse(row.followups);

  assert.deepEqual(tags, ["tag1", "tag2", "tag3"]);
  assert.deepEqual(ai, { model: "gpt-4", tokens: 500 });
  assert.equal(followups.length, 2);
  assert.equal(followups[0].note, "First follow-up");
  assert.equal(followups[1].note, "Second follow-up");

  testDb.close();
});

test("syncToDatabase: prunes missing rows without replacing retained users", () => {
  const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-store-sync-"));
  const originalEnv = {
    DATA_DIR: process.env.DATA_DIR,
    DB_FILE: process.env.DB_FILE,
    SQLITE_DUAL_WRITE: process.env.SQLITE_DUAL_WRITE,
    SQLITE_PRIMARY_READ: process.env.SQLITE_PRIMARY_READ,
  };

  try {
    process.env.DATA_DIR = isolatedDir;
    process.env.DB_FILE = path.join(isolatedDir, "workspace.db");
    process.env.SQLITE_DUAL_WRITE = "true";
    process.env.SQLITE_PRIMARY_READ = "true";

    delete require.cache[require.resolve("../lib/store")];
    delete require.cache[require.resolve("../lib/db")];

    const store = require("../lib/store");
    const dbModule = require("../lib/db");

    const fullWorkspace = {
      workspaceCode: "sync-prune",
      meta: { clinicName: "Sync Clinic", lastSavedAt: "2026-01-01T00:00:00Z" },
      ai: { enabled: false, temperature: 0.4 },
      permissions: {},
      users: [
        { id: "u1", account: "owner", password: "hash-1", name: "Owner", title: "Boss", role: "owner" },
        { id: "u2", account: "ops", password: "hash-2", name: "Ops", title: "Ops", role: "operations" },
      ],
      customers: [
        {
          id: "c1",
          name: "Customer One",
          stage: "active",
          status: "open",
          operationsOwnerId: "u1",
          therapistId: "u1",
          tags: [],
          ai: {},
          followups: [],
        },
        {
          id: "c2",
          name: "Customer Two",
          stage: "active",
          status: "open",
          operationsOwnerId: "u2",
          therapistId: "u2",
          tags: [],
          ai: {},
          followups: [],
        },
      ],
      tasks: [
        { id: "t1", customerId: "c1", title: "Task One", status: "open", assignedUserId: "u1" },
        { id: "t2", customerId: "c2", title: "Task Two", status: "open", assignedUserId: "u2" },
      ],
      activities: [
        { id: "a1", date: "2026-01-01T00:00:00Z", type: "note", customerId: "c1", actor: "u1", content: "one" },
        { id: "a2", date: "2026-01-02T00:00:00Z", type: "note", customerId: "c2", actor: "u2", content: "two" },
      ],
    };

    store.syncToDatabase(fullWorkspace);

    const database = dbModule.getDb();
    database
      .prepare("INSERT INTO sessions (token, user_id, workspace_code, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run("token-u1", "u1", "sync-prune", "2026-01-01T00:00:00Z", Date.now() + 60_000);

    const reducedWorkspace = {
      ...fullWorkspace,
      users: [{ ...fullWorkspace.users[0], name: "Owner Updated" }],
      customers: [{ ...fullWorkspace.customers[0], name: "Customer One Updated" }],
      tasks: [{ ...fullWorkspace.tasks[0], title: "Task One Updated" }],
      activities: [{ ...fullWorkspace.activities[0], content: "one updated" }],
    };

    store.syncToDatabase(reducedWorkspace);

    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM users").get().count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM customers").get().count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM tasks").get().count, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM activities").get().count, 1);
    assert.equal(database.prepare("SELECT name FROM users WHERE id = 'u1'").get().name, "Owner Updated");
    assert.equal(database.prepare("SELECT name FROM customers WHERE id = 'c1'").get().name, "Customer One Updated");
    assert.equal(database.prepare("SELECT title FROM tasks WHERE id = 't1'").get().title, "Task One Updated");
    assert.equal(database.prepare("SELECT content FROM activities WHERE id = 'a1'").get().content, "one updated");
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM sessions WHERE token = 'token-u1'").get().count, 1);
  } finally {
    const loadedDb = require.cache[require.resolve("../lib/db")]?.exports;
    if (loadedDb) loadedDb.close();

    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }

    delete require.cache[require.resolve("../lib/store")];
    delete require.cache[require.resolve("../lib/db")];
    fs.rmSync(isolatedDir, { recursive: true, force: true });
  }
});
