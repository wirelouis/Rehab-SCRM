const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const backendDir = path.join(__dirname, "..");
const scriptPath = path.join(backendDir, "init-admin.js");
const legacyOutputPattern = /rehab-jingan-001|re-jingan-001|Rehab SCRM|愈康康复门店管理系统|静安旗舰门店|康复路 18 号/;

function makeDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rehab-init-admin-test-"));
}

function cleanupDataDir(dataDir) {
  try {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    /* ignore locked temp files on Windows */
  }
}

function runInit({ dataDir, args = [], env = {}, input } = {}) {
  const targetDir = dataDir || makeDataDir();
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATA_DIR: targetDir,
      DB_FILE: path.join(targetDir, "workspace.db"),
      SQLITE_DUAL_WRITE: "true",
      SQLITE_PRIMARY_READ: "true",
      ...env,
    },
    input,
    encoding: "utf-8",
  });
  return { result, dataDir: targetDir };
}

function runInteractiveInit({ dataDir, answers }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: backendDir,
      env: {
        ...process.env,
        NODE_ENV: "production",
        DATA_DIR: dataDir,
        DB_FILE: path.join(dataDir, "workspace.db"),
        SQLITE_DUAL_WRITE: "true",
        SQLITE_PRIMARY_READ: "true",
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    const prompts = [
      /门店编码: /,
      /门店\/机构正式名称: /,
      /分店名称（可选）: /,
      /管理员登录账号: /,
      /管理员密码（至少 8 个字符）: /,
      /再次输入管理员密码: /,
      /管理员姓名（可选）: /,
      /确认创建以上信息？输入 yes 继续，其他内容取消: /,
    ];
    const sent = new Set();
    let stdout = "";
    let stderr = "";

    const timeout = setTimeout(() => {
      child.kill();
      reject(new Error(`interactive init timed out\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
    }, 10000);

    function feedAnswers() {
      for (let index = 0; index < prompts.length; index += 1) {
        if (!sent.has(index) && prompts[index].test(stdout)) {
          sent.add(index);
          child.stdin.write(`${answers[index]}\n`);
          if (sent.size === prompts.length) child.stdin.end();
        }
      }
    }

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf-8");
      feedAnswers();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf-8");
    });
    child.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    child.on("close", (status) => {
      clearTimeout(timeout);
      resolve({ status, stdout, stderr });
    });
  });
}

test("init-admin help explains owner setup without legacy placeholders", () => {
  const { result, dataDir } = runInit({ args: ["--help"] });

  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /第一个账号固定为老板\/管理员（owner）/);
    assert.doesNotMatch(result.stdout, legacyOutputPattern);
  } finally {
    cleanupDataDir(dataDir);
  }
});

test("init-admin rejects non-interactive setup without clinic name", () => {
  const { result, dataDir } = runInit({
    env: {
      INIT_ADMIN_NON_INTERACTIVE: "1",
      WORKSPACE_CODE: "clinic-init-test",
      INIT_ADMIN_ACCOUNT: "owner",
      INIT_ADMIN_PASSWORD: "StrongPass123",
    },
  });

  try {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /CLINIC_NAME/);
    assert.ok(!fs.existsSync(path.join(dataDir, "workspace.json")));
  } finally {
    cleanupDataDir(dataDir);
  }
});

test("init-admin creates first owner in non-interactive mode", () => {
  const { result, dataDir } = runInit({
    env: {
      INIT_ADMIN_NON_INTERACTIVE: "1",
      WORKSPACE_CODE: "clinic-init-test",
      CLINIC_NAME: "Init Test Clinic",
      BRANCH_NAME: "Init Test Branch",
      INIT_ADMIN_ACCOUNT: "owner",
      INIT_ADMIN_PASSWORD: "StrongPass123",
      INIT_ADMIN_NAME: "Init Owner",
    },
  });

  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const workspace = JSON.parse(fs.readFileSync(path.join(dataDir, "workspace.json"), "utf-8"));
    assert.equal(workspace.workspaceCode, "clinic-init-test");
    assert.equal(workspace.meta.clinicName, "Init Test Clinic");
    assert.equal(workspace.meta.branchName, "Init Test Branch");
    assert.equal(workspace.users.length, 1);
    assert.equal(workspace.users[0].account, "owner");
    assert.equal(workspace.users[0].name, "Init Owner");
    assert.equal(workspace.users[0].title, "老板/管理员");
    assert.equal(workspace.users[0].role, "owner");
    assert.ok(workspace.permissions.owner.includes("ops.view"));
    assert.ok(workspace.permissions.therapist.includes("tasks.execute"));
    assert.equal(result.stdout.includes(dataDir), false);
    assert.match(result.stdout, /数据文件：(?:\[path]|data\/)/);
    assert.deepEqual(workspace.onboarding, {
      permissionsReviewedAt: "",
      permissionsChangedAt: "",
      completedAt: "",
      updatedAt: "",
    });
    assert.notEqual(workspace.users[0].password, "StrongPass123");
    assert.match(workspace.users[0].password, /^\$2[aby]\$/);
    assert.ok(fs.existsSync(path.join(dataDir, "workspace.db")));
  } finally {
    cleanupDataDir(dataDir);
  }
});

test("init-admin completes defaults when initializing an existing empty workspace", () => {
  const dataDir = makeDataDir();
  fs.writeFileSync(
    path.join(dataDir, "workspace.json"),
    JSON.stringify({
      workspaceCode: "clinic-old-empty",
      meta: { clinicName: "Old Empty Clinic" },
      permissions: {
        owner: ["settings.view"],
        customRole: ["unknown.permission"],
      },
      onboarding: { completedAt: "2026-01-01T00:00:00.000Z" },
      users: [],
      customers: [{ id: "customer-keep", name: "Keep Customer", stage: "初诊建档", status: "待跟进" }],
      tasks: [],
      activities: [],
    }),
    "utf-8"
  );

  const { result } = runInit({
    dataDir,
    env: {
      INIT_ADMIN_NON_INTERACTIVE: "1",
      WORKSPACE_CODE: "clinic-old-empty",
      CLINIC_NAME: "Old Empty Clinic",
      INIT_ADMIN_ACCOUNT: "owner",
      INIT_ADMIN_PASSWORD: "StrongPass123",
    },
  });

  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const workspace = JSON.parse(fs.readFileSync(path.join(dataDir, "workspace.json"), "utf-8"));
    assert.equal(workspace.customers.length, 1);
    assert.ok(workspace.permissions.owner.includes("ops.view"));
    assert.ok(workspace.permissions.owner.includes("users.manage"));
    assert.ok(workspace.permissions.operations.includes("customer_pool.manage"));
    assert.ok(workspace.permissions.therapist.includes("tasks.execute"));
    assert.deepEqual(workspace.permissions.customRole, ["unknown.permission"]);
    assert.equal(workspace.ai.baseUrl, "https://api.openai.com/v1");
    assert.equal(workspace.onboarding.completedAt, "2026-01-01T00:00:00.000Z");
    assert.equal(workspace.onboarding.permissionsReviewedAt, "");
  } finally {
    cleanupDataDir(dataDir);
  }
});

test("init-admin refuses to overwrite an existing user", () => {
  const dataDir = makeDataDir();
  fs.writeFileSync(
    path.join(dataDir, "workspace.json"),
    JSON.stringify({
      workspaceCode: "clinic-existing-001",
      meta: { clinicName: "Existing Clinic" },
      users: [{ id: "user-existing", account: "owner", role: "owner" }],
      customers: [],
      tasks: [],
      activities: [],
    }),
    "utf-8"
  );

  const { result } = runInit({
    dataDir,
    env: {
      INIT_ADMIN_NON_INTERACTIVE: "1",
      WORKSPACE_CODE: "clinic-new-001",
      CLINIC_NAME: "New Clinic",
      INIT_ADMIN_ACCOUNT: "new-owner",
      INIT_ADMIN_PASSWORD: "StrongPass123",
    },
  });

  try {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /已经存在用户/);
  } finally {
    cleanupDataDir(dataDir);
  }
});

test("interactive init does not present legacy placeholders as reusable defaults", async () => {
  const dataDir = makeDataDir();
  fs.writeFileSync(
    path.join(dataDir, "workspace.json"),
    JSON.stringify({
      workspaceCode: "rehab-jingan-001",
      meta: {
        clinicName: "Rehab SCRM",
        branchName: "静安旗舰门店",
        servicePhone: "400-820-2026",
        address: "上海市静安区康复路 18 号",
      },
      users: [],
      customers: [],
      tasks: [],
      activities: [],
    }),
    "utf-8"
  );

  const result = await runInteractiveInit({
    dataDir,
    answers: [
      "clinic-real-001",
      "真实康复诊所",
      "旗舰店",
      "owner",
      "StrongPass123",
      "StrongPass123",
      "门店负责人",
      "yes",
    ],
  });

  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.doesNotMatch(result.stdout, legacyOutputPattern);
    assert.doesNotMatch(result.stdout, /当前检测到/);

    const workspace = JSON.parse(fs.readFileSync(path.join(dataDir, "workspace.json"), "utf-8"));
    assert.equal(workspace.workspaceCode, "clinic-real-001");
    assert.equal(workspace.meta.clinicName, "真实康复诊所");
    assert.equal(workspace.meta.branchName, "旗舰店");
    assert.equal(workspace.users?.[0]?.role, "owner");
  } finally {
    cleanupDataDir(dataDir);
  }
});
