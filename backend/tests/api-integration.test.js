const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn } = require("node:child_process");
const Database = require("better-sqlite3");
const { TEST_ACCOUNTS, writeTestWorkspace } = require("./helpers/testWorkspace");

let appServer;
let aiServer;
let port;
let aiPort;
let dataDir;
let lastAiRequest;
let appServerOutput = { stdout: "", stderr: "" };

function request(method, urlPath, { cookie, body, rawBody, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method,
        headers: {
          "Content-Type": "application/json",
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => (raw += chunk));
        res.on("end", () => {
          const responseCookie = res.headers["set-cookie"]?.[0];
          try {
            resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null, cookie: responseCookie });
          } catch {
            resolve({ status: res.statusCode, body: raw, cookie: responseCookie });
          }
        });
      }
    );
    req.on("error", reject);
    if (rawBody !== undefined) req.write(rawBody);
    else if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function login(account = TEST_ACCOUNTS.owner.account, password = TEST_ACCOUNTS.owner.password) {
  const res = await request("POST", "/auth/login", { body: { account, password } });
  assert.equal(res.status, 200, `login failed: ${JSON.stringify(res.body)}`);
  assert.equal(res.body.token, undefined);
  assert.equal(res.body.workspace, undefined);
  assert.ok(res.cookie);
  assert.match(res.cookie, /Max-Age=7200/);
  return res.cookie;
}

function cookieMaxAge(cookie) {
  const match = String(cookie || "").match(/Max-Age=(\d+)/);
  return match ? Number(match[1]) : null;
}

function latestSessionForUser(userId) {
  const db = new Database(path.join(dataDir, "workspace.db"), { readonly: true });
  try {
    return db.prepare("SELECT * FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1").get(userId);
  } finally {
    db.close();
  }
}

async function waitForReady() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const res = await request("GET", "/ready");
      if (res.status === 200) return;
    } catch {
      /* still booting */
    }
    if (appServer && (appServer.exitCode !== null || appServer.signalCode !== null)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`backend never became ready\n${formatProcessOutput(appServer, appServerOutput)}`);
}

function captureProcessOutput(proc, output) {
  proc.stdout?.on("data", (chunk) => {
    output.stdout = `${output.stdout}${chunk}`.slice(-4000);
  });
  proc.stderr?.on("data", (chunk) => {
    output.stderr = `${output.stderr}${chunk}`.slice(-4000);
  });
}

function formatProcessOutput(proc, output) {
  const state = proc ? `exitCode=${proc.exitCode ?? "running"} signal=${proc.signalCode ?? "none"}` : "not started";
  return [
    `server state: ${state}`,
    output.stdout ? `stdout:\n${output.stdout.trimEnd()}` : "",
    output.stderr ? `stderr:\n${output.stderr.trimEnd()}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function addDays(dateString, amount) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function localToday() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function writeOpsArtifacts() {
  const now = new Date().toISOString();
  fs.mkdirSync(path.join(dataDir, "backups"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "releases"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "logs"), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, "backups", ".backup-status.json"),
    JSON.stringify(
      {
        lastAttemptAt: now,
        lastSuccessAt: now,
        lastFailureAt: "",
        archive: "C:/secret/backups/rehab-scrm-test.tar.gz",
        error: "",
        includes: ["workspace"],
        sqliteBackupUsed: true,
      },
      null,
      2
    )
  );
  fs.writeFileSync(
    path.join(dataDir, "releases", "current.json"),
    JSON.stringify({ version: "test-version", deployedAt: now, commit: "abcdef1234567890" }, null, 2)
  );
  fs.writeFileSync(
    path.join(dataDir, "logs", `server-${localToday()}.log`),
    `[${localToday()} 10:00:00] ERROR Failed to notify 13812345678\n`
  );
}

function appendAuditEntries(entries) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.appendFileSync(path.join(dataDir, "audit.log"), entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
}

function withDb(fn) {
  const db = new Database(path.join(dataDir, "workspace.db"));
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function stopProcess(proc) {
  return new Promise((resolve) => {
    if (!proc || proc.killed) return resolve();
    proc.once("exit", resolve);
    proc.kill("SIGTERM");
    setTimeout(resolve, 1000);
  });
}

test.before(async () => {
  aiServer = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      lastAiRequest = {
        path: req.url,
        authorization: req.headers.authorization,
        body: raw ? JSON.parse(raw) : null,
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content: "AI OK" } }] }));
    });
  });
  await new Promise((resolve) => aiServer.listen(0, "127.0.0.1", resolve));
  aiPort = aiServer.address().port;

  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-api-test-"));
  writeTestWorkspace(dataDir);
  port = 15000 + Math.floor(Math.random() * 1000);
  appServerOutput = { stdout: "", stderr: "" };
  appServer = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      LOG_TO_FILE: "0",
      SESSION_TTL_HOURS: "2",
      REMEMBER_SESSION_TTL_DAYS: "30",
      DATA_DIR: dataDir,
      DB_FILE: path.join(dataDir, "workspace.db"),
      SQLITE_DUAL_WRITE: "true",
      SQLITE_PRIMARY_READ: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  captureProcessOutput(appServer, appServerOutput);
  await waitForReady();
});

test.after(async () => {
  await stopProcess(appServer);
  if (aiServer) await new Promise((resolve) => aiServer.close(resolve));
  if (dataDir) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* ignore locked temp files on Windows */
    }
  }
});

test("health endpoints separate liveness, readiness, and legacy health payload", async () => {
  const live = await request("GET", "/live");
  assert.equal(live.status, 200);
  assert.equal(live.body.ok, true);
  assert.equal(live.body.service, "rehab-scrm-backend");

  const ready = await request("GET", "/ready");
  assert.equal(ready.status, 200);
  assert.equal(ready.body.ok, true);
  assert.deepEqual(ready.body.checks, {
    database: true,
    initialized: true,
    encryptionKey: true,
  });

  const health = await request("GET", "/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.equal(Object.hasOwn(health.body, "workspaceCode"), false);
  assert.equal(Object.hasOwn(health.body, "summary"), false);
  assert.equal(Object.hasOwn(health.body, "checks"), false);
});

test("ops status handles missing optional production artifacts and records audit", async () => {
  const cookie = await login();
  const status = await request("GET", "/ops/status", { cookie });
  assert.equal(status.status, 200);
  assert.equal(status.body.readiness.checks.database, true);
  assert.equal(status.body.database.quickCheck, true);
  assert.equal(status.body.backup.status, "missing");
  assert.equal(status.body.release.present, false);
  assert.equal(Array.isArray(status.body.dataQuality.checks), true);
  assert.equal(status.body.audit.hidden, undefined);
  assert.ok(status.body.dataQuality.checks.some((check) => check.id === "accountLoginObservability"));
  assert.ok(status.body.dataQuality.checks.some((check) => check.id === "onboarding"));
  assert.equal(typeof status.body.dataQuality.severityCounts.warning, "number");
  assert.equal(Array.isArray(status.body.recommendations), true);
  assert.equal(status.body.audit.total > 0, true);
  assert.equal(JSON.stringify(status.body).includes("ENCRYPTION_KEY"), false);

  const auditLog = await request("GET", "/audit?page=1&pageSize=20", { cookie });
  assert.equal(auditLog.status, 200);
  assert.ok(auditLog.body.items.some((item) => item.action === "ops.status.read"));
});

test("ops status summarizes artifacts without leaking full paths or raw PII", async () => {
  writeOpsArtifacts();
  appendAuditEntries([
    {
      timestamp: new Date().toISOString(),
      userId: "audit-user-13812345678",
      action: "audit.secret.sk-live-secret123456.13812345678",
      target: "customer-13812345678",
      ip: "203.0.113.88",
      userAgent: "test",
      result: "fail",
      detail: "token=raw-secret",
    },
  ]);
  const cookie = await login();
  const status = await request("GET", "/ops/status", { cookie });
  assert.equal(status.status, 200);
  assert.equal(status.body.ok, false);
  assert.equal(status.body.backup.status, "healthy");
  assert.equal(status.body.backup.archiveFile, "rehab-scrm-test.tar.gz");
  assert.equal(status.body.release.commit, "abcdef123456");
  assert.equal(status.body.logs.errorCount, 1);
  assert.match(status.body.logs.recentErrors[0].summary, /138\*\*\*\*5678/);
  assert.equal(status.body.audit.total > 0, true);
  assert.equal(JSON.stringify(status.body).includes("13812345678"), false);
  assert.equal(JSON.stringify(status.body).includes("sk-live-secret123456"), false);
  assert.equal(JSON.stringify(status.body).includes("raw-secret"), false);
  assert.equal(JSON.stringify(status.body).includes("203.0.113.88"), false);
  assert.equal(JSON.stringify(status.body).includes("C:/secret"), false);
  assert.equal(JSON.stringify(status.body).includes(TEST_ACCOUNTS.owner.account), false);
});

test("ops status data quality detects bad references and damaged JSON without leaking customer PII", async () => {
  let previousPermissions = null;
  withDb((db) => {
    db.pragma("foreign_keys = OFF");
    previousPermissions = db.prepare("SELECT value FROM workspace_meta WHERE key = 'permissions'").get()?.value || null;
    db.prepare(
      `
        INSERT INTO customers (
          id, name, phone, stage, status, operations_owner_id, therapist_id, tags, ai, followups
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
    ).run(
      "dq-customer-bad",
      "Sensitive Customer",
      "13812345678",
      "初诊建档",
      "待跟进",
      null,
      "missing-therapist",
      "not-json",
      "{}",
      "[]"
    );
    db.prepare(
      `
        INSERT INTO tasks (id, customer_id, title, status, assigned_role, assigned_user_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `
    ).run("dq-orphan-task", "missing-customer", "Data quality orphan task", "open", "therapist", "missing-therapist");
    db.prepare("INSERT INTO activities (id, date, type, customer_id, actor, content) VALUES (?, ?, ?, ?, ?, ?)").run(
      "dq-orphan-activity",
      "2026-06-06",
      "测试活动",
      "missing-customer",
      "系统",
      "orphan activity"
    );
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "dq-extra-owner-1",
      "dq-extra-owner-1",
      "hashed",
      "Extra Owner 1",
      "owner"
    );
    db.prepare("INSERT INTO users (id, account, password, name, role) VALUES (?, ?, ?, ?, ?)").run(
      "dq-extra-owner-2",
      "dq-extra-owner-2",
      "hashed",
      "Extra Owner 2",
      "owner"
    );
    db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))").run(
      "permissions",
      JSON.stringify({
        owner: ["ops.view", "settings.view", "unknown.permission"],
        rogue: ["ops.view"],
        operations: "bad",
      })
    );
  });

  try {
    const cookie = await login();
    const status = await request("GET", "/ops/status", { cookie });
    assert.equal(status.status, 200);
    assert.equal(status.body.dataQuality.status, "critical");
    assert.ok(status.body.dataQuality.issueCount >= 5);
    assert.ok(status.body.dataQuality.severityCounts.critical >= 1);
    assert.ok(status.body.dataQuality.severityCounts.warning >= 1);
    const checks = Object.fromEntries(status.body.dataQuality.checks.map((check) => [check.id, check]));
    assert.ok(checks.ownerAccounts.count >= 1);
    assert.ok(checks.orphanTasks.count >= 1);
    assert.ok(checks.taskAssignees.count >= 1);
    assert.ok(checks.customerOwners.count >= 1);
    assert.ok(checks.therapistReferences.count >= 2);
    assert.ok(checks.activityReferences.count >= 1);
    assert.ok(checks.permissionAnomalies.count >= 1);
    assert.ok(checks.jsonFields.count >= 1);
    assert.equal(JSON.stringify(status.body).includes("Sensitive Customer"), false);
    assert.equal(JSON.stringify(status.body).includes("13812345678"), false);
  } finally {
    withDb((db) => {
      db.prepare("DELETE FROM tasks WHERE id = ?").run("dq-orphan-task");
      db.prepare("DELETE FROM activities WHERE id = ?").run("dq-orphan-activity");
      db.prepare("DELETE FROM customers WHERE id = ?").run("dq-customer-bad");
      db.prepare("DELETE FROM users WHERE id IN (?, ?)").run("dq-extra-owner-1", "dq-extra-owner-2");
      if (previousPermissions === null) {
        db.prepare("DELETE FROM workspace_meta WHERE key = 'permissions'").run();
      } else {
        db.prepare("INSERT OR REPLACE INTO workspace_meta (key, value, updated_at) VALUES (?, ?, datetime('now'))").run(
          "permissions",
          previousPermissions
        );
      }
    });
  }
});

test("audit supports filters, pagination, and rejects invalid date filters", async () => {
  const cookie = await login();
  const now = Date.now();
  const matchTimestamp = new Date(now - 60_000).toISOString();
  const otherTimestamp = new Date(now - 3_600_000).toISOString();
  appendAuditEntries([
    {
      timestamp: matchTimestamp,
      userId: TEST_ACCOUNTS.owner.id,
      action: "audit.filter.match",
      target: "customer-13812345678",
      ip: "203.0.113.88",
      userAgent: "test",
      result: "fail",
      detail: "apiKey=sk-audit-secret123456",
    },
    {
      timestamp: otherTimestamp,
      userId: TEST_ACCOUNTS.operations.id,
      action: "audit.filter.other",
      target: null,
      ip: "127.0.0.1",
      userAgent: "test",
      result: "success",
      detail: null,
    },
  ]);

  const from = encodeURIComponent(new Date(now - 120_000).toISOString());
  const to = encodeURIComponent(new Date(now).toISOString());
  const filtered = await request(
    "GET",
    `/audit?action=audit.filter.match&userId=${TEST_ACCOUNTS.owner.id}&result=fail&from=${from}&to=${to}&page=1&pageSize=1`,
    { cookie }
  );
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.total, 1);
  assert.equal(filtered.body.page, 1);
  assert.equal(filtered.body.pageSize, 1);
  assert.equal(filtered.body.items[0].action, "audit.filter.match");
  assert.equal(Object.hasOwn(filtered.body.items[0], "target"), false);
  assert.equal(Object.hasOwn(filtered.body.items[0], "ip"), false);
  assert.equal(Object.hasOwn(filtered.body.items[0], "userAgent"), false);
  assert.equal(Object.hasOwn(filtered.body.items[0], "detail"), false);
  assert.equal(JSON.stringify(filtered.body).includes("203.0.113.88"), false);
  assert.equal(JSON.stringify(filtered.body).includes("13812345678"), false);
  assert.equal(JSON.stringify(filtered.body).includes("sk-audit-secret123456"), false);

  const invalid = await request("GET", "/audit?from=not-a-date", { cookie });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, "bad_request");
});

test("failed login attempts are audited without exposing attempted account", async () => {
  const cookie = await login();
  const failed = await request("POST", "/auth/login", {
    body: { account: "attacker-13812345678@example.com", password: "wrong-password" },
  });
  assert.equal(failed.status, 401);

  const auditLog = await request("GET", "/audit?action=login.fail&result=fail&page=1&pageSize=10", { cookie });
  const text = JSON.stringify(auditLog.body);
  assert.equal(auditLog.status, 200);
  assert.ok(auditLog.body.total >= 1);
  assert.ok(auditLog.body.items.some((item) => item.action === "login.fail" && item.result === "fail"));
  assert.equal(text.includes("attacker-13812345678@example.com"), false);
  assert.equal(text.includes("wrong-password"), false);
});

test("remember device login uses long HttpOnly session without returning tokens", async () => {
  const before = Date.now();
  const res = await request("POST", "/auth/login", {
    body: {
      account: TEST_ACCOUNTS.owner.account,
      password: TEST_ACCOUNTS.owner.password,
      rememberDevice: true,
    },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.token, undefined);
  assert.equal(res.body.workspace, undefined);
  assert.ok(res.cookie);
  assert.equal(cookieMaxAge(res.cookie), 30 * 24 * 60 * 60);
  assert.match(res.cookie, /HttpOnly/);
  assert.match(res.cookie, /SameSite=Strict/);

  const session = latestSessionForUser(TEST_ACCOUNTS.owner.id);
  const expiresInMs = session.expires_at - before;
  assert.ok(expiresInMs > 29 * 24 * 60 * 60 * 1000, `expiresInMs=${expiresInMs}`);
  assert.ok(expiresInMs <= 31 * 24 * 60 * 60 * 1000, `expiresInMs=${expiresInMs}`);
});

test("logout clears remembered device session", async () => {
  const loginRes = await request("POST", "/auth/login", {
    body: {
      account: TEST_ACCOUNTS.owner.account,
      password: TEST_ACCOUNTS.owner.password,
      rememberDevice: true,
    },
  });
  assert.equal(loginRes.status, 200, JSON.stringify(loginRes.body));
  assert.equal(cookieMaxAge(loginRes.cookie), 30 * 24 * 60 * 60);

  const logout = await request("POST", "/auth/logout", { cookie: loginRes.cookie });
  assert.equal(logout.status, 200);
  assert.equal(cookieMaxAge(logout.cookie), 0);

  const session = await request("GET", "/auth/session", { cookie: loginRes.cookie });
  assert.equal(session.status, 401);
});

test("password change revokes remembered device sessions", async () => {
  const ownerCookie = await login();
  const account = `remembered-user-${Date.now()}`;
  const create = await request("POST", "/users", {
    cookie: ownerCookie,
    body: {
      account,
      password: "remember-pass-123",
      name: "Remembered User",
      title: "Ops",
      role: "operations",
    },
  });
  assert.equal(create.status, 201, JSON.stringify(create.body));

  const rememberedLogin = await request("POST", "/auth/login", {
    body: {
      account,
      password: "remember-pass-123",
      rememberDevice: true,
    },
  });
  assert.equal(rememberedLogin.status, 200, JSON.stringify(rememberedLogin.body));
  assert.equal(cookieMaxAge(rememberedLogin.cookie), 30 * 24 * 60 * 60);

  const change = await request("POST", `/users/${create.body.user.id}/change-password`, {
    cookie: ownerCookie,
    body: { newPassword: "remember-pass-456" },
  });
  assert.equal(change.status, 200, JSON.stringify(change.body));
  assert.ok(change.body.revokedSessions >= 1);

  const oldSession = await request("GET", "/auth/session", { cookie: rememberedLogin.cookie });
  assert.equal(oldSession.status, 401);

  const newLogin = await request("POST", "/auth/login", {
    body: { account, password: "remember-pass-456" },
  });
  assert.equal(newLogin.status, 200, JSON.stringify(newLogin.body));
});

test("invalid remember device value is rejected", async () => {
  const res = await request("POST", "/auth/login", {
    body: {
      account: TEST_ACCOUNTS.owner.account,
      password: TEST_ACCOUNTS.owner.password,
      rememberDevice: "true",
    },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /记住此设备/);
});

test("cookie session refreshes via GET /auth/session", async () => {
  const cookie = await login();
  const session = await request("GET", "/auth/session", { cookie });
  assert.equal(session.status, 200);
  assert.equal(session.body.user.account, TEST_ACCOUNTS.owner.account);
});

test("auth cookie Secure flag follows x-forwarded-proto only", async () => {
  const httpIp = await request("POST", "/auth/login", {
    headers: { Host: "203.0.113.10:18080" },
    body: { account: TEST_ACCOUNTS.owner.account, password: TEST_ACCOUNTS.owner.password },
  });
  assert.equal(httpIp.status, 200);
  assert.ok(httpIp.cookie);
  assert.doesNotMatch(httpIp.cookie, /;\s*Secure/i);

  const httpsForwarded = await request("POST", "/auth/login", {
    headers: {
      Host: "scrm.example.com",
      "X-Forwarded-Proto": "https",
    },
    body: { account: TEST_ACCOUNTS.owner.account, password: TEST_ACCOUNTS.owner.password },
  });
  assert.equal(httpsForwarded.status, 200);
  assert.ok(httpsForwarded.cookie);
  assert.match(httpsForwarded.cookie, /;\s*Secure/i);
});

test("created user is visible from GET /users", async () => {
  const cookie = await login();
  const create = await request("POST", "/users", {
    cookie,
    body: {
      account: "apiuser",
      password: "password123",
      name: "API User",
      title: "Tester",
      role: "operations",
    },
  });
  assert.equal(create.status, 201);

  const list = await request("GET", "/users?search=apiuser&page=1&pageSize=20", { cookie });
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.items[0].account, "apiuser");
  assert.equal(list.body.items[0].password, undefined);
});

test("customer creation accepts empty assignment and rejects stale user refs", async () => {
  const cookie = await login();

  const blank = await request("POST", "/customers", {
    cookie,
    body: {
      name: "Unassigned Customer",
      stage: "初诊建档",
      status: "待跟进",
      riskLevel: 2,
      operationsOwnerId: "",
      therapistId: "",
    },
  });
  assert.equal(blank.status, 201, `customer create failed: ${JSON.stringify(blank.body)}`);
  assert.equal(blank.body.customer.operationsOwnerId, "");
  assert.equal(blank.body.customer.therapistId, "");

  const stale = await request("POST", "/customers", {
    cookie,
    body: {
      name: "Stale Ref Customer",
      stage: "初诊建档",
      status: "待跟进",
      operationsOwnerId: "missing-user-id",
    },
  });
  assert.equal(stale.status, 400);
  assert.match(stale.body.message, /负责运营不存在/);
});

test("created customer and task are visible from paginated lists", async () => {
  const cookie = await login();

  const user = await request("POST", "/users", {
    cookie,
    body: {
      account: "flowtherapist",
      password: "password123",
      name: "Flow Therapist",
      title: "Therapist",
      role: "therapist",
    },
  });
  assert.equal(user.status, 201);

  const customer = await request("POST", "/customers", {
    cookie,
    body: {
      name: "Flow Customer",
      gender: "女",
      age: 32,
      phone: "",
      source: "integration",
      stage: "初诊建档",
      status: "治疗中",
      riskLevel: 2,
      issue: "shoulder",
      assessment: "range limited",
      goal: "mobility",
      contraindications: "avoid heavy load",
      nextFollowupDate: "2026-06-06",
      nextTreatmentDate: "2026-06-07",
      tags: ["integration"],
      operationsOwnerId: TEST_ACCOUNTS.owner.id,
      therapistId: user.body.user.id,
      packageValue: 0,
      expectedRenewalValue: 0,
      renewalIntent: "未评估",
      riskReason: "",
      lastVisit: "2026-06-04",
      adherence: "中",
      intentScore: 80,
      summary: "integration customer",
      memberMessage: "",
      teamPlan: "",
    },
  });
  assert.equal(customer.status, 201, `customer create failed: ${JSON.stringify(customer.body)}`);

  const task = await request("POST", "/tasks", {
    cookie,
    body: {
      customerId: customer.body.customer.id,
      title: "Flow Task",
      type: "复诊提醒",
      dueDate: "2026-06-05",
      priority: "medium",
      status: "open",
      assignedRole: "therapist",
      assignedUserId: user.body.user.id,
      note: "integration task",
    },
  });
  assert.equal(task.status, 201, `task create failed: ${JSON.stringify(task.body)}`);

  const customers = await request("GET", "/customers?search=Flow&page=1&pageSize=20", { cookie });
  assert.equal(customers.status, 200);
  assert.equal(customers.body.total, 1);
  assert.equal(customers.body.items[0].id, customer.body.customer.id);
  assert.equal(customers.body.items[0].assessment, "range limited");
  assert.equal(customers.body.items[0].nextFollowupDate, "2026-06-06");

  const patchCustomer = await request("PATCH", `/customers/${customer.body.customer.id}`, {
    cookie,
    body: {
      nextFollowupDate: "2026-06-08",
      nextTreatmentDate: "2026-06-09",
      renewalIntent: "有意向",
      riskReason: "连续两次未按计划到店",
    },
  });
  assert.equal(patchCustomer.status, 200);
  assert.equal(patchCustomer.body.customer.nextFollowupDate, "2026-06-08");
  assert.equal(patchCustomer.body.customer.renewalIntent, "有意向");

  const followup = await request("POST", `/customers/${customer.body.customer.id}/followups`, {
    cookie,
    body: {
      date: "2026-06-08",
      type: "回访",
      summary: "客户反馈训练后疼痛下降",
      progress: "可完成基础动作",
      attention: "避免过度负重",
      feeling: "信心提升",
      plan: "三天后确认复诊时间",
    },
  });
  assert.equal(followup.status, 201);
  assert.equal(followup.body.followup.summary, "客户反馈训练后疼痛下降");
  assert.equal(followup.body.customer.lastVisit, "2026-06-08");

  const tasks = await request("GET", "/tasks?search=Flow&page=1&pageSize=20", { cookie });
  assert.equal(tasks.status, 200);
  assert.equal(tasks.body.total, 1);
  assert.equal(tasks.body.items[0].id, task.body.task.id);

  const filteredTasks = await request(
    "GET",
    `/tasks?customerId=${customer.body.customer.id}&type=${encodeURIComponent("复诊提醒")}&assignedUserId=${
      user.body.user.id
    }&status=open&page=1&pageSize=20`,
    { cookie }
  );
  assert.equal(filteredTasks.status, 200);
  assert.equal(filteredTasks.body.total, 1);
  assert.equal(filteredTasks.body.items[0].id, task.body.task.id);

  const patchTask = await request("PATCH", `/tasks/${task.body.task.id}`, {
    cookie,
    body: { dueDate: "2026-06-06" },
  });
  assert.equal(patchTask.status, 200);
  assert.equal(patchTask.body.task.dueDate, "2026-06-06");

  const completeTask = await request("POST", `/tasks/${task.body.task.id}/complete`, { cookie, body: {} });
  assert.equal(completeTask.status, 200);
  assert.equal(completeTask.body.task.status, "done");

  const activities = await request("GET", "/activities?page=1&pageSize=20", { cookie });
  assert.equal(activities.status, 200);
  assert.ok(
    activities.body.items.some((item) => item.type === "新建客户" && item.customerId === customer.body.customer.id)
  );
  assert.ok(
    activities.body.items.some((item) => item.type === "新建任务" && item.customerId === customer.body.customer.id)
  );
  assert.ok(
    activities.body.items.some((item) => item.type === "任务完成" && item.customerId === customer.body.customer.id)
  );
});

test("granular workspace config endpoints are readable without full workspace export", async () => {
  const cookie = await login();

  const meta = await request("GET", "/workspace/meta", { cookie });
  assert.equal(meta.status, 200);
  assert.equal(meta.body.workspaceCode, "rehab-test-workspace");
  assert.equal(meta.body.meta.clinicName, "Rehab SCRM Test");

  const permissions = await request("GET", "/workspace/permissions", { cookie });
  assert.equal(permissions.status, 200);
  assert.ok(Array.isArray(permissions.body.permissions.owner));

  const ai = await request("GET", "/workspace/ai", { cookie });
  assert.equal(ai.status, 200);
  assert.equal(ai.body.ai.apiKey, "");

  const onboarding = await request("GET", "/workspace/onboarding", { cookie });
  assert.equal(onboarding.status, 200);
  assert.equal(onboarding.body.onboarding.permissionsReviewedAt, "");
});

test("onboarding permission review can be confirmed and is invalidated after permission changes", async () => {
  const cookie = await login();

  const confirmedAt = "2026-06-05T08:00:00.000Z";
  const confirm = await request("PATCH", "/workspace/onboarding", {
    cookie,
    body: { permissionsReviewedAt: confirmedAt },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body.onboarding.permissionsReviewedAt, confirmedAt);

  const permissions = await request("PATCH", "/workspace/permissions", {
    cookie,
    body: {
      permissions: {
        owner: ["users.manage", "permissions.manage"],
        operations: ["tasks.execute"],
        therapist: ["customer_detail.view"],
      },
    },
  });
  assert.equal(permissions.status, 200);
  assert.equal(permissions.body.onboarding.permissionsReviewedAt, "");
  assert.ok(permissions.body.onboarding.permissionsChangedAt);

  const onboarding = await request("GET", "/workspace/onboarding", { cookie });
  assert.equal(onboarding.status, 200);
  assert.equal(onboarding.body.onboarding.permissionsReviewedAt, "");
});

test("invalid JSON and oversized payload return client error status codes", async () => {
  const invalid = await request("POST", "/auth/login", { rawBody: '{"account":' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, "bad_json");

  const oversized = await request("POST", "/auth/login", {
    rawBody: JSON.stringify({
      account: "too-large",
      password: "too-large",
      padding: "x".repeat(6 * 1024 * 1024),
    }),
  });
  assert.equal(oversized.status, 413);
  assert.equal(oversized.body.error, "payload_too_large");
});

test("deleted records disappear from granular lists, legacy workspace, and workspace mirror", async () => {
  const cookie = await login();
  const suffix = Date.now().toString(36);

  const user = await request("POST", "/users", {
    cookie,
    body: {
      account: `delete-user-${suffix}`,
      password: "password123",
      name: `Delete User ${suffix}`,
      title: "Delete Target",
      role: "operations",
    },
  });
  assert.equal(user.status, 201);

  const customer = await request("POST", "/customers", {
    cookie,
    body: {
      name: `Delete Customer ${suffix}`,
      stage: "初诊建档",
      status: "待跟进",
      riskLevel: 2,
      operationsOwnerId: TEST_ACCOUNTS.owner.id,
      therapistId: "",
    },
  });
  assert.equal(customer.status, 201);

  const task = await request("POST", "/tasks", {
    cookie,
    body: {
      customerId: customer.body.customer.id,
      title: `Delete Task ${suffix}`,
      type: "客户跟进",
      dueDate: localToday(),
      priority: "medium",
      status: "open",
      assignedRole: "operations",
      assignedUserId: TEST_ACCOUNTS.owner.id,
      note: "",
    },
  });
  assert.equal(task.status, 201);

  assert.equal((await request("DELETE", `/users/${user.body.user.id}`, { cookie })).status, 200);
  assert.equal((await request("DELETE", `/tasks/${task.body.task.id}`, { cookie })).status, 200);
  assert.equal((await request("DELETE", `/customers/${customer.body.customer.id}`, { cookie })).status, 200);

  const users = await request("GET", `/users?search=${encodeURIComponent(`delete-user-${suffix}`)}`, { cookie });
  assert.equal(users.status, 200);
  assert.equal(users.body.total, 0);

  const customers = await request("GET", `/customers?search=${encodeURIComponent(`Delete Customer ${suffix}`)}`, {
    cookie,
  });
  assert.equal(customers.status, 200);
  assert.equal(customers.body.total, 0);

  const tasks = await request("GET", `/tasks?search=${encodeURIComponent(`Delete Task ${suffix}`)}`, { cookie });
  assert.equal(tasks.status, 200);
  assert.equal(tasks.body.total, 0);

  const workspace = await request("GET", "/workspace", { cookie });
  assert.equal(workspace.status, 200);
  assert.equal(
    workspace.body.workspace.users.some((item) => item.id === user.body.user.id),
    false
  );
  assert.equal(
    workspace.body.workspace.customers.some((item) => item.id === customer.body.customer.id),
    false
  );
  assert.equal(
    workspace.body.workspace.tasks.some((item) => item.id === task.body.task.id),
    false
  );

  const mirror = JSON.parse(fs.readFileSync(path.join(dataDir, "workspace.json"), "utf-8"));
  assert.equal(
    mirror.users.some((item) => item.id === user.body.user.id),
    false
  );
  assert.equal(
    mirror.customers.some((item) => item.id === customer.body.customer.id),
    false
  );
  assert.equal(
    mirror.tasks.some((item) => item.id === task.body.task.id),
    false
  );
});

test("SQL-backed list pagination preserves totals and filters", async () => {
  const cookie = await login();
  const suffix = Date.now().toString(36);

  for (let index = 1; index <= 3; index += 1) {
    const user = await request("POST", "/users", {
      cookie,
      body: {
        account: `page-user-${suffix}-${index}`,
        password: "password123",
        name: `Page User ${suffix} ${index}`,
        title: "Pagination",
        role: index === 3 ? "therapist" : "operations",
      },
    });
    assert.equal(user.status, 201);
  }

  const customers = [];
  for (let index = 1; index <= 3; index += 1) {
    const customer = await request("POST", "/customers", {
      cookie,
      body: {
        name: `Page Customer ${suffix} ${index}`,
        stage: index === 3 ? "改善期" : "初诊建档",
        status: "待跟进",
        riskLevel: index,
        operationsOwnerId: TEST_ACCOUNTS.owner.id,
        therapistId: "",
      },
    });
    assert.equal(customer.status, 201);
    customers.push(customer.body.customer);
  }

  for (let index = 1; index <= 3; index += 1) {
    const task = await request("POST", "/tasks", {
      cookie,
      body: {
        customerId: customers[index - 1].id,
        title: `Page Task ${suffix} ${index}`,
        type: index === 3 ? "风险处理" : "客户跟进",
        dueDate: addDays(localToday(), index),
        priority: "medium",
        status: index === 3 ? "done" : "open",
        assignedRole: "operations",
        assignedUserId: TEST_ACCOUNTS.owner.id,
        note: "pagination",
      },
    });
    assert.equal(task.status, 201);
  }

  const users = await request("GET", `/users?search=page-user-${suffix}&page=2&pageSize=2`, { cookie });
  assert.equal(users.status, 200);
  assert.equal(users.body.total, 3);
  assert.equal(users.body.page, 2);
  assert.equal(users.body.pageSize, 2);
  assert.equal(users.body.items.length, 1);

  const customerPage = await request(
    "GET",
    `/customers?search=${encodeURIComponent(`Page Customer ${suffix}`)}&stage=${encodeURIComponent(
      "初诊建档"
    )}&page=1&pageSize=1`,
    { cookie }
  );
  assert.equal(customerPage.status, 200);
  assert.equal(customerPage.body.total, 2);
  assert.equal(customerPage.body.page, 1);
  assert.equal(customerPage.body.pageSize, 1);
  assert.equal(customerPage.body.items.length, 1);

  const taskPage = await request(
    "GET",
    `/tasks?search=${encodeURIComponent(`Page Task ${suffix}`)}&type=${encodeURIComponent(
      "客户跟进"
    )}&filter=open&page=2&pageSize=1`,
    { cookie }
  );
  assert.equal(taskPage.status, 200);
  assert.equal(taskPage.body.total, 2);
  assert.equal(taskPage.body.page, 2);
  assert.equal(taskPage.body.pageSize, 1);
  assert.equal(taskPage.body.items.length, 1);
});

test("workspace overview and task counts aggregate beyond first page", async () => {
  const cookie = await login();
  const todayStr = localToday();
  const suffix = Date.now().toString(36);

  const customer = await request("POST", "/customers", {
    cookie,
    body: {
      name: `Overview Customer ${suffix}`,
      stage: "续费沟通",
      status: "待续费",
      riskLevel: 5,
      nextFollowupDate: todayStr,
      nextTreatmentDate: addDays(todayStr, 1),
      renewalIntent: "高意向",
      lastVisit: addDays(todayStr, -15),
      intentScore: 90,
      operationsOwnerId: TEST_ACCOUNTS.owner.id,
      therapistId: "",
    },
  });
  assert.equal(customer.status, 201);

  const todayTask = await request("POST", "/tasks", {
    cookie,
    body: {
      customerId: customer.body.customer.id,
      title: `Overview Today ${suffix}`,
      type: "客户跟进",
      dueDate: todayStr,
      priority: "high",
      status: "open",
      assignedRole: "operations",
      assignedUserId: TEST_ACCOUNTS.owner.id,
      note: "",
    },
  });
  assert.equal(todayTask.status, 201);

  const doneTask = await request("POST", "/tasks", {
    cookie,
    body: {
      customerId: customer.body.customer.id,
      title: `Overview Done ${suffix}`,
      type: "客户跟进",
      dueDate: todayStr,
      priority: "medium",
      status: "done",
      assignedRole: "operations",
      assignedUserId: TEST_ACCOUNTS.owner.id,
      note: "",
    },
  });
  assert.equal(doneTask.status, 201);

  const overview = await request("GET", "/workspace/overview", { cookie });
  assert.equal(overview.status, 200);
  assert.ok(overview.body.customers.interestedCount >= 1);
  assert.ok(overview.body.directory.customers.some((c) => c.id === customer.body.customer.id));
  const reassessed = await request("PATCH", "/customers/" + customer.body.customer.id, {
    cookie,
    body: { renewalIntent: "已拒绝" },
  });
  assert.equal(reassessed.body.customer.intentScore, null);
  assert.ok(overview.body.customers.total >= 1);
  assert.ok(overview.body.customers.highRiskCount >= 1);
  assert.ok(overview.body.customers.renewalCount >= 1);
  assert.ok(overview.body.customers.focusCount >= 1);
  assert.ok(overview.body.customers.stageDistribution["续费沟通"] >= 1);
  assert.ok(overview.body.customers.focus.highRisk.some((item) => item.id === customer.body.customer.id));
  assert.ok(overview.body.tasks.todayOpenCount >= 1);
  assert.ok(overview.body.tasks.doneCount >= 1);
  assert.ok(overview.body.tasks.today.some((item) => item.id === todayTask.body.task.id));
  assert.ok(overview.body.tasks.completionByUser.some((row) => row.userId === TEST_ACCOUNTS.owner.id));

  const counts = await request("GET", "/tasks/counts", { cookie });
  assert.equal(counts.status, 200);
  assert.ok(counts.body.today >= 1);
  assert.ok(counts.body.all >= 1);
  assert.ok(counts.body.done >= 1);
});

test("a focused task resolves to the correct page and the seven-day filter includes exactly today through day six", async () => {
  const cookie = await login();
  const search = "range" + Date.now();
  const ids = [];
  for (const n of [0, 6, 7]) {
    const created = await request("POST", "/tasks", {
      cookie,
      body: {
        title: search + n,
        status: "open",
        dueDate: addDays(localToday(), n),
        assignedUserId: TEST_ACCOUNTS.owner.id,
      },
    });
    assert.equal(created.status, 201);
    ids.push(created.body.task.id);
  }
  const counts = await request("GET", "/tasks/counts?search=" + search, { cookie });
  assert.equal(counts.body.week, 2);
  const focused = await request("GET", "/tasks?filter=week&pageSize=1&search=" + search + "&focus=" + ids[1], {
    cookie,
  });
  assert.equal(focused.body.total, 2);
  assert.equal(focused.body.page, 2);
  assert.equal(focused.body.items[0].id, ids[1]);
});

test("AI test uses the latest saved AI config", async () => {
  const cookie = await login();
  const aiBaseUrl = `http://127.0.0.1:${aiPort}`;

  const patch = await request("PATCH", "/workspace/ai", {
    cookie,
    body: {
      enabled: true,
      baseUrl: aiBaseUrl,
      model: "integration-model",
      apiKey: "sk-integration",
      temperature: 0.2,
    },
  });
  assert.equal(patch.status, 200);

  const testConnection = await request("POST", "/ai/test", { cookie, body: {} });
  assert.equal(testConnection.status, 200);
  assert.equal(testConnection.body.content, "AI OK");
  assert.equal(lastAiRequest.path, "/chat/completions");
  assert.equal(lastAiRequest.authorization, "Bearer sk-integration");
  assert.equal(lastAiRequest.body.model, "integration-model");
  assert.equal(lastAiRequest.body.temperature, 0.2);
});

test("ops status requires ops.view for non-owner users", async () => {
  const operationsCookie = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);
  const therapistCookie = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);

  const anonymous = await request("GET", "/ops/status");
  assert.equal(anonymous.status, 401);

  const denied = await request("GET", "/ops/status", { cookie: operationsCookie });
  assert.equal(denied.status, 403);

  const therapistDenied = await request("GET", "/ops/status", { cookie: therapistCookie });
  assert.equal(therapistDenied.status, 403);

  const ownerCookie = await login();
  const patch = await request("PATCH", "/workspace/permissions", {
    cookie: ownerCookie,
    body: {
      permissions: {
        owner: [
          "analytics.view",
          "customers.view_all",
          "tasks.view_all",
          "permissions.manage",
          "users.manage",
          "ai.manage",
          "sync.manage",
          "ops.view",
          "settings.view",
        ],
        operations: ["customer_pool.manage", "tasks.execute", "settings.view", "ops.view"],
        therapist: ["customer_detail.view", "tasks.execute", "settings.view"],
      },
    },
  });
  assert.equal(patch.status, 200);

  const allowed = await request("GET", "/ops/status", { cookie: operationsCookie });
  assert.equal(allowed.status, 200);
  assert.ok(allowed.body.checkedAt);
  assert.equal(allowed.body.audit.hidden, true);
  assert.equal(allowed.body.audit.total, 0);
  assert.deepEqual(allowed.body.audit.topActions, []);

  const auditDenied = await request("GET", "/audit", { cookie: operationsCookie });
  assert.equal(auditDenied.status, 403);
});

test("damaged permission matrix degrades to forbidden for non-owner users without leaking secrets", async () => {
  const ownerCookie = await login();
  const operationsCookie = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);
  const db = new Database(path.join(dataDir, "workspace.db"));
  const original = db.prepare("SELECT value FROM workspace_meta WHERE key = 'permissions'").get()?.value || "";

  try {
    db.prepare("UPDATE workspace_meta SET value = ? WHERE key = 'permissions'").run(
      "{bad permissions apiKey=sk-permission-secret123456 13812345678"
    );

    const denied = await request("GET", "/ops/status", { cookie: operationsCookie });
    assert.equal(denied.status, 403);

    const ownerStatus = await request("GET", "/ops/status", { cookie: ownerCookie });
    assert.equal(ownerStatus.status, 200);
    const text = JSON.stringify(ownerStatus.body);
    assert.equal(
      ownerStatus.body.dataQuality.checks.some((check) => check.id === "permissionAnomalies"),
      true
    );
    assert.equal(text.includes("sk-permission-secret123456"), false);
    assert.equal(text.includes("13812345678"), false);
  } finally {
    db.prepare("UPDATE workspace_meta SET value = ? WHERE key = 'permissions'").run(original);
    db.close();
  }
});
