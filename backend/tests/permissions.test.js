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
      const r = await request("GET", "/health");
      if (r.status === 200) return;
    } catch {
      /* still booting */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("backend never became ready");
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
  writeTestWorkspace(dataDir);
  // server.js 直接读 __dirname/data，所以重定向方法是创建一份临时副本？太重。
  // 实际上 backend/data 在 .gitignore 之外的 workspace.json 是种子数据，启动时会自动重建。
  // 这里我们用单独的 PORT，并在测试结束后 kill。
  port = 4040 + Math.floor(Math.random() * 200);
  server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      LOG_LEVEL: "error",
      LOG_TO_FILE: "0",
      DATA_DIR: dataDir,
      DB_FILE: path.join(dataDir, "workspace.db"),
      SQLITE_DUAL_WRITE: "true",
      SQLITE_PRIMARY_READ: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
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
  const r = await request("PATCH", "/customers/test-customer", {
    token,
    body: { name: "试图越权" },
  });
  assert.equal(r.status, 403);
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

test("ai.test requires ai.generate permission (therapist 403)", async () => {
  const token = await login(TEST_ACCOUNTS.therapist.account, TEST_ACCOUNTS.therapist.password);
  const r = await request("POST", "/ai/test", { token, body: {} });
  assert.equal(r.status, 403);
});
