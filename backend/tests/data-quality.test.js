const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Database = require("better-sqlite3");
const { buildDataQualityStatus, notCheckedDataQualityStatus } = require("../lib/dataQuality");

const schema = fs.readFileSync(path.join(__dirname, "..", "lib", "schema.sql"), "utf-8");
const BCRYPT_HASH = "$2b$10$abcdefghijklmnopqrstuuuuuuuuuuuuuuuuuuuuuuuuuuuuu";

function withDb(fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-data-quality-test-"));
  const db = new Database(path.join(dataDir, "workspace.db"));
  try {
    db.exec(schema);
    return fn(db, dataDir);
  } finally {
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

function seedHealthyWorkspace(db) {
  db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
    "owner-1",
    "owner",
    BCRYPT_HASH,
    "Owner",
    "owner"
  );
  db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
    "permissions",
    JSON.stringify({
      owner: [
        "analytics.view",
        "customers.view_all",
        "tasks.view_all",
        "users.manage",
        "permissions.manage",
        "ai.manage",
        "sync.manage",
        "ops.view",
        "settings.view",
      ],
      operations: ["customer_pool.manage", "tasks.execute", "settings.view"],
      therapist: ["therapy.schedule", "customer_detail.view", "tasks.execute", "settings.view"],
    })
  );
  db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
    "onboarding",
    JSON.stringify({
      permissionsReviewedAt: "2026-06-01T00:00:00.000Z",
      permissionsChangedAt: "2026-05-01T00:00:00.000Z",
      completedAt: "2026-06-01T00:00:00.000Z",
    })
  );
}

test("data quality treats not-checked login observability as a warning-level aggregate", () => {
  withDb((db, dataDir) => {
    seedHealthyWorkspace(db);
    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
      volumeThresholds: { customers: 0, tasks: 0, activities: 0, deletedRows: 0 },
    });

    const loginCheck = status.checks.find((check) => check.id === "accountLoginObservability");
    assert.equal(loginCheck.status, "not_checked");
    assert.equal(status.status, "warning");
    assert.equal(status.ok, false);
    assert.equal(status.issueCount, 0);
    assert.equal(status.severityCounts.notChecked, 1);
  });
});

test("data quality keeps account login observability id stable when login timestamps exist", () => {
  withDb((db, dataDir) => {
    db.exec("ALTER TABLE users ADD COLUMN last_login_at TEXT");
    seedHealthyWorkspace(db);
    db.prepare("INSERT INTO users (id, account, password, name, role, last_login_at) VALUES (?, ?, ?, ?, ?, ?)").run(
      "stale-user",
      "stale",
      BCRYPT_HASH,
      "Stale User",
      "operations",
      "2020-01-01T00:00:00.000Z"
    );

    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
    });
    const loginCheck = status.checks.find((check) => check.id === "accountLoginObservability");

    assert.equal(loginCheck.status, "warning");
    assert.equal(loginCheck.count, 2);
    assert.match(loginCheck.summary, /从未登录/);
    assert.match(loginCheck.summary, /90 天未登录/);
    assert.equal(JSON.stringify(loginCheck).includes("stale-user"), false);
  });
});

test("not-checked data quality summaries mask sensitive values", () => {
  const status = notCheckedDataQualityStatus(
    "检查失败：apiKey=sk-live-secret123456 token=raw-secret 13812345678 admin@example.com C:/secret/db.sqlite /opt/rehab-scrm/data/workspace.db"
  );
  const text = JSON.stringify(status);
  assert.equal(text.includes("sk-live-secret123456"), false);
  assert.equal(text.includes("raw-secret"), false);
  assert.equal(text.includes("13812345678"), false);
  assert.equal(text.includes("admin@example.com"), false);
  assert.equal(text.includes("C:/secret"), false);
  assert.equal(text.includes("/opt/rehab-scrm"), false);
  assert.match(text, /138\*\*\*\*5678/);
  assert.deepEqual(status.totals, { users: null, customers: null, tasks: null, activities: null });
});

test("data quality detects reference, JSON, permission, AI, and onboarding risks without leaking records", () => {
  withDb((db, dataDir) => {
    seedHealthyWorkspace(db);
    db.pragma("foreign_keys = OFF");
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "owner-2",
      "owner2",
      BCRYPT_HASH,
      "Owner Two",
      "owner"
    );
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "owner-3",
      "owner3",
      BCRYPT_HASH,
      "Owner Three",
      "owner"
    );
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "rogue-user",
      "rogue",
      "sk-password-secret123456",
      "Rogue User",
      "superadmin"
    );
    db.prepare(
      `
        INSERT INTO customers (
          id, name, phone, stage, status, operations_owner_id, therapist_id, tags, ai, followups
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      "customer-sensitive",
      "张三敏感客户",
      "13812345678",
      "初诊建档",
      "待跟进",
      "missing-ops",
      "rogue-user",
      "{bad tags apiKey=sk-customer-secret123456",
      "{bad ai token=raw-secret",
      "{bad followups"
    );
    db.prepare(
      `
        INSERT INTO tasks (
          id, customer_id, title, status, assigned_role, assigned_user_id
        ) VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run("task-orphan", "missing-customer", "联系张三 13812345678", "open", "therapist", "rogue-user");
    db.prepare("INSERT INTO activities (id, date, type, customer_id, actor, content) VALUES (?, ?, ?, ?, ?, ?)").run(
      "activity-orphan",
      "2026-06-06",
      "followup",
      "missing-customer",
      "Owner",
      "客户手机号 13812345678"
    );
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
      "permissions",
      JSON.stringify({
        owner: ["settings.view"],
        operations: ["settings.view", "users.manage", "unknown.permission", "sk-permission-secret123456"],
        rogue: "not-an-array",
      })
    );
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("onboarding", "{bad onboarding");
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_enabled", "1");
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_baseUrl", "");
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_model", "");
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
      "ai_apiKey",
      "sk-ai-secret123456"
    );
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_temperature", "2");

    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
      volumeThresholds: { customers: 0, tasks: 0, activities: 0, deletedRows: 0 },
    });
    const byId = Object.fromEntries(status.checks.map((check) => [check.id, check]));
    const text = JSON.stringify(status);

    assert.equal(status.status, "critical");
    assert.equal(byId.ownerAccounts.status, "warning");
    assert.equal(byId.passwordStorage.status, "critical");
    assert.equal(byId.passwordStorage.meta.nonBcrypt, 1);
    assert.equal(byId.passwordStorage.meta.missing, 0);
    assert.equal(byId.passwordStorage.meta.weakCost, 0);
    assert.equal(byId.customerOwners.count, 1);
    assert.equal(byId.therapistReferences.count, 2);
    assert.equal(byId.orphanTasks.count, 1);
    assert.equal(byId.taskAssignees.count, 1);
    assert.equal(byId.activityReferences.count, 1);
    assert.equal(byId.permissionAnomalies.meta.invalidUserRoles, 1);
    assert.equal(byId.permissionAnomalies.meta.invalidRoleKeys, 1);
    assert.equal(byId.permissionAnomalies.meta.nonArrayRoles, 1);
    assert.equal(byId.permissionAnomalies.meta.unknownPermissions, 2);
    assert.equal(byId.permissionAnomalies.meta.missingStandardRoles, 1);
    assert.equal(byId.permissionAnomalies.meta.missingOwnerRequired, 8);
    assert.equal(byId.permissionAnomalies.meta.highRiskNonOwner, 1);
    assert.equal(byId.permissionAnomalies.meta.duplicatePermissions, 0);
    assert.equal(byId.jsonFields.status, "critical");
    assert.equal(byId.jsonFields.count, 4);
    assert.equal(byId.aiConfig.count, 4);
    assert.equal(byId.aiConfig.meta.plaintextKey, true);
    assert.equal(byId.onboarding.status, "critical");
    assert.equal(byId.tableVolume.status, "warning");
    assert.equal(byId.tableVolume.count, 3);
    assert.equal(status.totals.customers, 1);
    assert.equal(status.totals.tasks, 1);
    assert.equal(status.totals.activities, 1);
    assert.equal(text.includes("张三敏感客户"), false);
    assert.equal(text.includes("联系张三"), false);
    assert.equal(text.includes("13812345678"), false);
    assert.equal(text.includes("sk-customer-secret123456"), false);
    assert.equal(text.includes("raw-secret"), false);
    assert.equal(text.includes("sk-permission-secret123456"), false);
    assert.equal(text.includes("sk-password-secret123456"), false);
    assert.equal(text.includes("sk-ai-secret123456"), false);
    assert.match(text, /AI Key/);
  });
});

test("data quality detects missing and weak password storage without exposing password values", () => {
  withDb((db, dataDir) => {
    seedHealthyWorkspace(db);
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "missing-password",
      "missing",
      "",
      "Missing Password",
      "operations"
    );
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "weak-password",
      "weak",
      "$2b$08$abcdefghijklmnopqrstuuuuuuuuuuuuuuuuuuuuuuuuuuuuu",
      "Weak Password",
      "operations"
    );

    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
    });
    const passwordStorage = status.checks.find((check) => check.id === "passwordStorage");
    const text = JSON.stringify(passwordStorage);

    assert.equal(passwordStorage.status, "critical");
    assert.equal(passwordStorage.count, 2);
    assert.equal(passwordStorage.meta.missing, 1);
    assert.equal(passwordStorage.meta.nonBcrypt, 0);
    assert.equal(passwordStorage.meta.weakCost, 1);
    assert.equal(text.includes("weak-password"), false);
    assert.equal(text.includes("$2b$08$abcdefghijkl"), false);
  });
});

test("data quality accepts encrypted AI key metadata without exposing key material", () => {
  withDb((db, dataDir) => {
    seedHealthyWorkspace(db);
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_enabled", "1");
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
      "ai_baseUrl",
      "https://api.openai.com/v1"
    );
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_model", "gpt-4.1-mini");
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
      "ai_apiKey",
      "enc:00112233445566778899aabb:00112233445566778899aabbccddeeff:001122"
    );
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run("ai_temperature", "0.4");

    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
    });
    const aiConfig = status.checks.find((check) => check.id === "aiConfig");
    const text = JSON.stringify(aiConfig);

    assert.equal(aiConfig.count, 0);
    assert.equal(aiConfig.meta.plaintextKey, false);
    assert.equal(text.includes("00112233445566778899aabb"), false);
  });
});

test("data quality reports duplicate permission entries without exposing permission payloads", () => {
  withDb((db, dataDir) => {
    seedHealthyWorkspace(db);
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value) VALUES (?, ?)").run(
      "permissions",
      JSON.stringify({
        owner: [
          "analytics.view",
          "customers.view_all",
          "tasks.view_all",
          "users.manage",
          "permissions.manage",
          "ai.manage",
          "sync.manage",
          "ops.view",
          "settings.view",
          "settings.view",
        ],
        operations: ["settings.view", "settings.view"],
        therapist: ["settings.view"],
      })
    );

    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
    });
    const permissionCheck = status.checks.find((check) => check.id === "permissionAnomalies");

    assert.equal(permissionCheck.status, "warning");
    assert.equal(permissionCheck.meta.duplicatePermissions, 2);
    assert.match(permissionCheck.summary, /2 个重复权限项/);
    assert.equal(JSON.stringify(permissionCheck).includes("settings.view,settings.view"), false);
  });
});

test("data quality scans customer JSON fields without loading every row at once", () => {
  withDb((db, dataDir) => {
    seedHealthyWorkspace(db);
    db.prepare(
      `
        INSERT INTO customers (
          id, name, stage, status, tags, ai, followups
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `
    ).run("customer-json-stream", "JSON Stream", "初诊建档", "待跟进", "[]", "{}", "[]");

    const originalPrepare = db.prepare.bind(db);
    db.prepare = function patchedPrepare(sql) {
      const statement = originalPrepare(sql);
      if (String(sql).includes("SELECT tags, ai, followups FROM customers")) {
        return new Proxy(statement, {
          get(target, prop, receiver) {
            if (prop === "all") {
              return () => {
                throw new Error("customer JSON scan must not call all()");
              };
            }
            const value = Reflect.get(target, prop, receiver);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      }
      return statement;
    };

    const status = buildDataQualityStatus(db, {
      dataDir,
      logDir: path.join(dataDir, "logs"),
      auditFile: path.join(dataDir, "audit.log"),
    });

    assert.equal(status.checks.find((check) => check.id === "jsonFields").count, 0);
  });
});
