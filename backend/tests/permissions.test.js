// 端到端权限矩阵测试：直接构造 ctx 并调用 server.js 注册的路由处理器太重。
// 这里通过 fork 后端进程 + HTTP 请求验证 owner/operations/therapist 的权限边界。
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { TEST_ACCOUNTS, writeTestWorkspace } = require("./helpers/testWorkspace");

let server;
let port;
let dataDir;
let serverOutput = { stdout: "", stderr: "" };

function request(method, urlPath, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Cookie: token } : {}),
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          const cookie = res.headers["set-cookie"]?.[0];
          let parsed;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed, cookie });
        });
      }
    );
    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

async function login(account, password) {
  const r = await request("POST", "/auth/login", { body: { account, password } });
  assert.equal(r.status, 200, `login failed for ${account}: ${JSON.stringify(r.body)}`);
  return r.cookie;
}

async function waitForReady() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const r = await request("GET", "/ready");
      if (r.status === 200) return;
    } catch {
      /* still booting */
    }
    if (server && (server.exitCode !== null || server.signalCode !== null)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`backend never became ready\n${formatProcessOutput(server, serverOutput)}`);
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

test.before(async () => {
  // 清理旧的数据文件，确保使用最新的 seed 数据
  const dataDirPath = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-perm-test-"));
  const workspaceFile = path.join(dataDirPath, "workspace.json");
  const dbFile = path.join(dataDirPath, "workspace.db");
  const dbShmFile = path.join(dataDirPath, "workspace.db-shm");
  const dbWalFile = path.join(dataDirPath, "workspace.db-wal");

  // 使用 try-catch 防止文件被锁定时报错
  try {
    if (fs.existsSync(workspaceFile)) fs.unlinkSync(workspaceFile);
  } catch {}
  try {
    if (fs.existsSync(dbFile)) fs.unlinkSync(dbFile);
  } catch {}
  try {
    if (fs.existsSync(dbShmFile)) fs.unlinkSync(dbShmFile);
  } catch {}
  try {
    if (fs.existsSync(dbWalFile)) fs.unlinkSync(dbWalFile);
  } catch {}

  // 给后端一份隔离的 data dir，避免污染主仓库 workspace.json
  dataDir = dataDirPath;
  writeTestWorkspace(dataDir, {
    customers: [
      {
        id: "customer-owned",
        name: "Owned Customer",
        gender: "女",
        age: 35,
        phone: "13800000001",
        source: "线下",
        stage: "初诊建档",
        status: "治疗中",
        riskLevel: 2,
        issue: "肩颈",
        goal: "缓解疼痛",
        tags: [],
        operationsOwnerId: TEST_ACCOUNTS.operations.id,
        therapistId: TEST_ACCOUNTS.therapist.id,
        packageValue: 0,
        expectedRenewalValue: 0,
        lastVisit: "2026-06-01",
        adherence: "中",
        intentScore: 60,
        summary: "",
        memberMessage: "",
        teamPlan: "",
        followups: [],
      },
      {
        id: "customer-other",
        name: "Other Customer",
        gender: "男",
        age: 40,
        phone: "13800000002",
        source: "转介绍",
        stage: "改善期",
        status: "待跟进",
        riskLevel: 3,
        issue: "腰背",
        goal: "恢复训练",
        tags: [],
        operationsOwnerId: TEST_ACCOUNTS.operations.id,
        therapistId: TEST_ACCOUNTS.owner.id,
        packageValue: 0,
        expectedRenewalValue: 0,
        lastVisit: "2026-06-02",
        adherence: "中",
        intentScore: 60,
        summary: "",
        memberMessage: "",
        teamPlan: "",
        followups: [],
      },
    ],
    tasks: [
      {
        id: "task-owned",
        customerId: "customer-owned",
        title: "Owned Task",
        type: "回访",
        dueDate: "2026-06-04",
        priority: "medium",
        status: "open",
        assignedRole: "therapist",
        assignedUserId: TEST_ACCOUNTS.therapist.id,
        note: "",
        createdAt: "2026-06-04",
        completedAt: "",
      },
      {
        id: "task-other",
        customerId: "customer-other",
        title: "Other Task",
        type: "回访",
        dueDate: "2026-06-04",
        priority: "medium",
        status: "open",
        assignedRole: "therapist",
        assignedUserId: TEST_ACCOUNTS.owner.id,
        note: "",
        createdAt: "2026-06-04",
        completedAt: "",
      },
    ],
  });
  // server.js 直接读 __dirname/data，所以重定向方法是创建一份临时副本？太重。
  // 实际上 backend/data 在 .gitignore 之外的 workspace.json 是种子数据，启动时会自动重建。
  // 这里我们用单独的 PORT，并在测试结束后 kill。
  port = 4040 + Math.floor(Math.random() * 200);
  serverOutput = { stdout: "", stderr: "" };
  server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      LOG_TO_FILE: "0",
      DATA_DIR: dataDir,
      DB_FILE: path.join(dataDir, "workspace.db"),
      SQLITE_DUAL_WRITE: "true",
      SQLITE_PRIMARY_READ: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  captureProcessOutput(server, serverOutput);
  await waitForReady();
});

test.after(() => {
  if (server && !server.killed) server.kill("SIGTERM");
  if (dataDir) {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

test("unauthenticated PATCH returns 401", async () => {
  const r = await request("PATCH", "/customers/test-customer", { body: { name: "x" } });
  assert.equal(r.status, 401);
});

test("login: invalid credentials", async () => {
  const r = await request("POST", "/auth/login", { body: { account: TEST_ACCOUNTS.owner.account, password: "wrong" } });
  assert.equal(r.status, 401);
});

test("login: bad payload returns 400", async () => {
  const r = await request("POST", "/auth/login", { body: { account: "" } });
  assert.equal(r.status, 400);
});

test("therapist cannot manage customer pool (403)", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("PATCH", "/customers/customer-owned", {
    token,
    body: { name: "试图越权" },
  });
  assert.equal(r.status, 403);
});

test("therapist can update own therapy schedule fields", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("PATCH", "/customers/customer-owned", {
    token,
    body: { nextTreatmentDate: "2026-06-10", assessment: "治疗师记录" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.customer.nextTreatmentDate, "2026-06-10");
  assert.equal(r.body.customer.assessment, "治疗师记录");
});

test("invalid customer patch returns 400", async () => {
  const token = await login(TEST_ACCOUNTS.owner.account, TEST_ACCOUNTS.owner.password);
  const r = await request("PATCH", "/customers/test-customer", {
    token,
    body: { stage: "不存在的阶段" },
  });
  assert.equal(r.status, 400);
});

test("invalid task patch returns 400", async () => {
  const token = await login(TEST_ACCOUNTS.owner.account, TEST_ACCOUNTS.owner.password);
  const r = await request("PATCH", "/tasks/test-task", {
    token,
    body: { priority: "urgent" },
  });
  assert.equal(r.status, 400);
});

test("therapist cannot read audit log (403)", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("GET", "/audit", { token });
  assert.equal(r.status, 403);
});

test("owner can read audit log (200)", async () => {
  const token = await login(TEST_ACCOUNTS.owner.account, TEST_ACCOUNTS.owner.password);
  const r = await request("GET", "/audit", { token });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.items));
});

test("operations cannot patch workspace meta without sync.manage", async () => {
  const token = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);
  const r = await request("PATCH", "/workspace/meta", {
    token,
    body: { clinicName: "越权修改" },
  });
  assert.equal(r.status, 403);
});

test("snapshot listing requires sync.manage but legacy full export and restore remain owner-only", async () => {
  const ownerToken = await login(TEST_ACCOUNTS.owner.account, TEST_ACCOUNTS.owner.password);
  const operationsToken = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);

  const denied = await request("GET", "/workspace/snapshots", { token: operationsToken });
  assert.equal(denied.status, 403);

  const patch = await request("PATCH", "/workspace/permissions", {
    token: ownerToken,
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
        operations: ["customer_pool.manage", "tasks.execute", "settings.view", "sync.manage"],
        therapist: ["customer_detail.view", "tasks.execute", "settings.view"],
      },
    },
  });
  assert.equal(patch.status, 200);

  const allowed = await request("GET", "/workspace/snapshots", { token: operationsToken });
  assert.equal(allowed.status, 200);
  assert.ok(Array.isArray(allowed.body.snapshots));

  const legacyExport = await request("GET", "/workspace", { token: operationsToken });
  assert.equal(legacyExport.status, 403);
  assert.match(legacyExport.body.message, /仅 owner/);

  const legacySync = await request("POST", "/workspace/sync", {
    token: operationsToken,
    body: { workspace: { customers: [], tasks: [], activities: [] } },
  });
  assert.equal(legacySync.status, 403);
  assert.match(legacySync.body.message, /仅 owner/);

  const legacyRestore = await request("POST", "/workspace/restore/missing", { token: operationsToken });
  assert.equal(legacyRestore.status, 403);
  assert.match(legacyRestore.body.message, /仅 owner/);
});

test("operations cannot patch AI config without ai.manage", async () => {
  const token = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);
  const r = await request("PATCH", "/workspace/ai", {
    token,
    body: { enabled: true, model: "gpt-4.1-mini" },
  });
  assert.equal(r.status, 403);
});

test("operations cannot patch permissions without permissions.manage", async () => {
  const token = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);
  const r = await request("PATCH", "/workspace/permissions", {
    token,
    body: { permissions: { owner: ["users.manage"], operations: [], therapist: [] } },
  });
  assert.equal(r.status, 403);
});

test("therapist cannot list users", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("GET", "/users?page=1&pageSize=20", { token });
  assert.equal(r.status, 403);
});

test("workspace response masks apiKey and strips passwords", async () => {
  const token = await login(TEST_ACCOUNTS.owner.account, TEST_ACCOUNTS.owner.password);
  const r = await request("GET", "/workspace", { token });
  assert.equal(r.status, 200);
  for (const u of r.body.workspace.users) {
    assert.equal(u.password, undefined, "password should not be returned");
  }
  // apiKey 默认空，但 GET 不应返回明文 enc:... 串
  if (r.body.workspace.ai.apiKey) {
    assert.notMatch(r.body.workspace.ai.apiKey, /^enc:/);
  }
});

test("therapist cannot read legacy full workspace export", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("GET", "/workspace", { token });
  assert.equal(r.status, 403);
});

test("therapist granular lists are scoped to assigned data", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const customers = await request("GET", "/customers?page=1&pageSize=20", { token });
  assert.equal(customers.status, 200);
  assert.deepEqual(
    customers.body.items.map((item) => item.id),
    ["customer-owned"]
  );

  const { body } = await request("GET", "/workspace/overview", { token });
  assert.deepEqual(
    body.directory.customers.map((c) => c.id),
    ["customer-owned"]
  );
  for (const user of body.directory.members)
    assert.deepEqual(Object.keys(user).sort(), ["id", "name", "role", "title"]);
  const tasks = await request("GET", "/tasks?page=1&pageSize=20", { token });
  assert.equal(tasks.status, 200);
  assert.deepEqual(
    tasks.body.items.map((item) => item.id),
    ["task-owned"]
  );
});

test("therapist cannot access another customer's detail or task", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);

  const otherCustomer = await request("GET", "/customers/customer-other", { token });
  assert.equal(otherCustomer.status, 403);

  const otherTask = await request("POST", "/tasks/task-other/complete", { token, body: {} });
  assert.equal(otherTask.status, 403);
});

test("ai.test requires ai.generate permission (therapist 403)", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("POST", "/ai/test", { token, body: {} });
  assert.equal(r.status, 403);
});

test("removed customer and task read permissions block granular reads", async () => {
  const ownerToken = await login(TEST_ACCOUNTS.owner.account, TEST_ACCOUNTS.owner.password);
  const operationsToken = await login(TEST_ACCOUNTS.operations.account, TEST_ACCOUNTS.operations.password);
  const therapistToken = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const ownerPerms = [
    "analytics.view",
    "customers.view_all",
    "tasks.view_all",
    "permissions.manage",
    "users.manage",
    "ai.manage",
    "sync.manage",
    "settings.view",
  ];

  const noCustomerRead = await request("PATCH", "/workspace/permissions", {
    token: ownerToken,
    body: {
      permissions: {
        owner: ownerPerms,
        operations: ["tasks.execute"],
        therapist: ["tasks.execute"],
      },
    },
  });
  assert.equal(noCustomerRead.status, 200);

  const operationsCustomers = await request("GET", "/customers?page=1&pageSize=20", { token: operationsToken });
  assert.equal(operationsCustomers.status, 403);
  const scoped = await request("GET", "/workspace/overview", { token: operationsToken });
  assert.deepEqual(scoped.body.directory.customers, []);
  const operationsCustomerDetail = await request("GET", "/customers/customer-owned", { token: operationsToken });
  assert.equal(operationsCustomerDetail.status, 403);

  const noTaskRead = await request("PATCH", "/workspace/permissions", {
    token: ownerToken,
    body: {
      permissions: {
        owner: ownerPerms,
        operations: ["customer_pool.manage"],
        therapist: ["customer_detail.view"],
      },
    },
  });
  assert.equal(noTaskRead.status, 200);

  const operationsTasks = await request("GET", "/tasks?page=1&pageSize=20", { token: operationsToken });
  assert.equal(operationsTasks.status, 403);
  const therapistTasks = await request("GET", "/tasks?page=1&pageSize=20", { token: therapistToken });
  assert.equal(therapistTasks.status, 403);

  const noTherapistCustomerDetail = await request("PATCH", "/workspace/permissions", {
    token: ownerToken,
    body: {
      permissions: {
        owner: ownerPerms,
        operations: ["customer_pool.manage", "tasks.execute"],
        therapist: ["tasks.execute"],
      },
    },
  });
  assert.equal(noTherapistCustomerDetail.status, 200);

  const therapistCustomers = await request("GET", "/customers?page=1&pageSize=20", { token: therapistToken });
  assert.equal(therapistCustomers.status, 403);
  const therapistCustomerDetail = await request("GET", "/customers/customer-owned", { token: therapistToken });
  assert.equal(therapistCustomerDetail.status, 403);
});
