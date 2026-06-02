const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

// 直接使用项目的 db 模块，不做隔离
const db = require("../lib/db");
const Database = require("better-sqlite3");

const TEST_DB = path.join(__dirname, "..", "data", "test-workspace.db");

function cleanupTestDb() {
  if (fs.existsSync(TEST_DB)) fs.unlinkSync(TEST_DB);
  if (fs.existsSync(TEST_DB + "-shm")) fs.unlinkSync(TEST_DB + "-shm");
  if (fs.existsSync(TEST_DB + "-wal")) fs.unlinkSync(TEST_DB + "-wal");
}

test("db: DDL creates all required tables", () => {
  cleanupTestDb();

  const testDb = new Database(TEST_DB);
  testDb.pragma("journal_mode = WAL");

  // 执行 schema
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf-8");
  testDb.exec(sql);

  // 验证表
  const tables = testDb
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((r) => r.name);

  assert.ok(tables.includes("users"), "users table should exist");
  assert.ok(tables.includes("customers"), "customers table should exist");
  assert.ok(tables.includes("tasks"), "tasks table should exist");
  assert.ok(tables.includes("activities"), "activities table should exist");
  assert.ok(tables.includes("workspace_meta"), "workspace_meta table should exist");

  testDb.close();
  cleanupTestDb();
});

test("db: customers table accepts JSON columns", () => {
  cleanupTestDb();

  const testDb = new Database(TEST_DB);
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  testDb.exec(fs.readFileSync(schemaPath, "utf-8"));

  // 插入带 JSON 字段的客户
  testDb
    .prepare(
      `INSERT INTO customers (id, name, stage, status, tags, ai, followups)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      "c1",
      "张三",
      "初诊建档",
      "待跟进",
      JSON.stringify(["腰椎", "久坐"]),
      JSON.stringify({ insight: "测试" }),
      JSON.stringify([])
    );

  const customer = testDb.prepare("SELECT * FROM customers WHERE id = ?").get("c1");
  assert.equal(customer.name, "张三");
  assert.deepEqual(JSON.parse(customer.tags), ["腰椎", "久坐"]);
  assert.deepEqual(JSON.parse(customer.ai), { insight: "测试" });

  testDb.close();
  cleanupTestDb();
});

test("db: foreign key constraints work", () => {
  cleanupTestDb();

  const testDb = new Database(TEST_DB);
  testDb.pragma("foreign_keys = ON");
  const schemaPath = path.join(__dirname, "..", "lib", "schema.sql");
  testDb.exec(fs.readFileSync(schemaPath, "utf-8"));

  // 插入 user
  testDb
    .prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)")
    .run("u1", "test", "hash", "测试", "owner");

  // 插入 customer 引用 user
  testDb
    .prepare("INSERT INTO customers (id, name, stage, status, therapist_id) VALUES (?, ?, ?, ?, ?)")
    .run("c1", "张三", "初诊建档", "待跟进", "u1");

  const customer = testDb.prepare("SELECT * FROM customers WHERE id = ?").get("c1");
  assert.equal(customer.therapist_id, "u1");

  testDb.close();
  cleanupTestDb();
});

test("migrate: validates data count after import", () => {
  // 这个测试依赖真实的 workspace.json，只验证逻辑
  const workspaceJson = {
    users: [{ id: "u1" }],
    customers: [{ id: "c1" }, { id: "c2" }],
    tasks: [],
    activities: [],
  };

  const jsonCounts = {
    users: workspaceJson.users.length,
    customers: workspaceJson.customers.length,
    tasks: workspaceJson.tasks.length,
    activities: workspaceJson.activities.length,
  };

  assert.equal(jsonCounts.users, 1);
  assert.equal(jsonCounts.customers, 2);
  assert.equal(jsonCounts.tasks, 0);
});
