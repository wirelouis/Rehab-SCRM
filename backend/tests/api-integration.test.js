const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { TEST_ACCOUNTS, writeTestWorkspace } = require("./helpers/testWorkspace");

let appServer;
let aiServer;
let port;
let aiPort;
let dataDir;
let lastAiRequest;

function request(method, urlPath, { cookie, body } = {}) {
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
    if (body !== undefined) req.write(JSON.stringify(body));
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

async function waitForReady() {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const res = await request("GET", "/health");
      if (res.status === 200) return;
    } catch {
      /* still booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("backend never became ready");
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
  appServer = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      LOG_TO_FILE: "0",
      SESSION_TTL_HOURS: "2",
      DATA_DIR: dataDir,
      DB_FILE: path.join(dataDir, "workspace.db"),
      SQLITE_DUAL_WRITE: "true",
      SQLITE_PRIMARY_READ: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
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

test("cookie session refreshes via GET /auth/session", async () => {
  const cookie = await login();
  const session = await request("GET", "/auth/session", { cookie });
  assert.equal(session.status, 200);
  assert.equal(session.body.user.account, TEST_ACCOUNTS.owner.account);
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
