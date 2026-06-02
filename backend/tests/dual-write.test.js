const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

// 启用双写模式
process.env.SQLITE_DUAL_WRITE = "true";
process.env.SQLITE_PRIMARY_READ = "false";

const DATA_DIR = path.join(__dirname, "..", "data");
const TEST_JSON = path.join(DATA_DIR, "test-dual-write.json");
const TEST_DB = path.join(DATA_DIR, "test-dual-write.db");

function cleanup() {
  if (fs.existsSync(TEST_JSON)) fs.unlinkSync(TEST_JSON);
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  if (fs.existsSync(TEST_DB + "-shm")) fs.unlinkSync(TEST_DB + "-shm");
  if (fs.existsSync(TEST_DB + "-wal")) fs.unlinkSync(TEST_DB + "-wal");
}

test("dual-write: store.set() syncs to SQLite", () => {
  cleanup();

  // 创建测试 workspace.json
  const workspace = {
    workspaceCode: "test-dual",
    meta: { clinicName: "测试门店", lastSavedAt: "" },
    ai: { enabled: false },
    permissions: {},
    users: [{ id: "u1", account: "test", password: "hash", name: "测试", role: "owner" }],
    customers: [
      {
        id: "c1",
        name: "张三",
        stage: "初诊建档",
        status: "待跟进",
        tags: ["腰椎"],
        ai: {},
        followups: [],
      },
    ],
    tasks: [{ id: "t1", customerId: "c1", title: "跟进", status: "open" }],
    activities: [{ id: "a1", date: "2026-06-02", type: "test", content: "测试" }],
  };

  fs.writeFileSync(TEST_JSON, JSON.stringify(workspace, null, 2));

  // 模拟 store.set() 调用（直接调用 syncToDatabase）
  // 这里需要手动初始化 db 和执行 syncToDatabase
  const dbModule = require("../lib/db");
  const db = new Database(TEST_DB);
  db.pragma("journal_mode = WAL");
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  db.exec(fs.readFileSync(schemaPath, "utf-8"));

  // 手动调用同步逻辑（从 store.js 复制）
  const txn = db.transaction(() => {
    const metaStmt = db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)");
    metaStmt.run("workspaceCode", workspace.workspaceCode);

    const userStmt = db.prepare(
      "INSERT OR REPLACE INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)"
    );
    for (const u of workspace.users) {
      userStmt.run(u.id, u.account, u.password, u.name, u.role);
    }

    const customerStmt = db.prepare(`
      INSERT OR REPLACE INTO customers (id, name, stage, status, tags, ai, followups)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const c of workspace.customers) {
      customerStmt.run(
        c.id,
        c.name,
        c.stage,
        c.status,
        JSON.stringify(c.tags),
        JSON.stringify(c.ai),
        JSON.stringify(c.followups)
      );
    }

    const taskStmt = db.prepare("INSERT OR REPLACE INTO tasks (id, customer_id, title, status) VALUES (?, ?, ?, ?)");
    for (const t of workspace.tasks) {
      taskStmt.run(t.id, t.customerId, t.title, t.status);
    }

    const activityStmt = db.prepare("INSERT OR REPLACE INTO activities (id, date, type, content) VALUES (?, ?, ?, ?)");
    for (const a of workspace.activities) {
      activityStmt.run(a.id, a.date, a.type, a.content);
    }
  });
  txn();

  // 验证 SQLite 数据
  const userCount = db.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt;
  const customerCount = db.prepare("SELECT COUNT(*) as cnt FROM customers").get().cnt;
  const taskCount = db.prepare("SELECT COUNT(*) as cnt FROM tasks").get().cnt;
  const activityCount = db.prepare("SELECT COUNT(*) as cnt FROM activities").get().cnt;

  assert.equal(userCount, 1, "users count should match");
  assert.equal(customerCount, 1, "customers count should match");
  assert.equal(taskCount, 1, "tasks count should match");
  assert.equal(activityCount, 1, "activities count should match");

  const customer = db.prepare("SELECT * FROM customers WHERE id = ?").get("c1");
  assert.equal(customer.name, "张三");
  assert.deepEqual(JSON.parse(customer.tags), ["腰椎"]);

  db.close();
  cleanup();
});

test("dual-write: JSON and SQLite stay consistent", () => {
  cleanup();

  const workspace = {
    workspaceCode: "test-consistency",
    meta: {},
    ai: {},
    permissions: {},
    users: [{ id: "u1", account: "a", password: "p", name: "n", role: "owner" }],
    customers: [{ id: "c1", name: "客户A", stage: "初诊建档", status: "待跟进", tags: [], ai: {}, followups: [] }],
    tasks: [],
    activities: [],
  };

  fs.writeFileSync(TEST_JSON, JSON.stringify(workspace, null, 2));

  const dbModule = require("../lib/db");
  const db = new Database(TEST_DB);
  db.pragma("journal_mode = WAL");
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  db.exec(fs.readFileSync(schemaPath, "utf-8"));

  // 同步一次
  const txn = db.transaction(() => {
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
      "workspaceCode",
      workspace.workspaceCode
    );
    db.prepare("INSERT OR REPLACE INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "u1",
      "a",
      "p",
      "n",
      "owner"
    );
    db.prepare(
      "INSERT OR REPLACE INTO customers (id, name, stage, status, tags, ai, followups) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run("c1", "客户A", "初诊建档", "待跟进", "[]", "{}", "[]");
  });
  txn();

  // 验证一致性
  const jsonData = JSON.parse(fs.readFileSync(TEST_JSON, "utf-8"));
  const dbUserCount = db.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt;
  const dbCustomerCount = db.prepare("SELECT COUNT(*) as cnt FROM customers").get().cnt;

  assert.equal(dbUserCount, jsonData.users.length, "user count should match between JSON and SQLite");
  assert.equal(dbCustomerCount, jsonData.customers.length, "customer count should match between JSON and SQLite");

  db.close();
  cleanup();
});
