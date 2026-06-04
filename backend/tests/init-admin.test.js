const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("init-admin creates first owner in non-interactive mode", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-init-admin-test-"));
  const result = spawnSync(process.execPath, [path.join(__dirname, "..", "init-admin.js")], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATA_DIR: dataDir,
      DB_FILE: path.join(dataDir, "workspace.db"),
      INIT_ADMIN_NON_INTERACTIVE: "1",
      WORKSPACE_CODE: "rehab-init-test",
      CLINIC_NAME: "Init Test Clinic",
      BRANCH_NAME: "Init Test Branch",
      INIT_ADMIN_ACCOUNT: "owner",
      INIT_ADMIN_PASSWORD: "StrongPass123",
      INIT_ADMIN_NAME: "Init Owner",
      INIT_ADMIN_TITLE: "Owner",
      SQLITE_DUAL_WRITE: "true",
      SQLITE_PRIMARY_READ: "true",
    },
    encoding: "utf-8",
  });

  try {
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const workspace = JSON.parse(fs.readFileSync(path.join(dataDir, "workspace.json"), "utf-8"));
    assert.equal(workspace.workspaceCode, "rehab-init-test");
    assert.equal(workspace.meta.clinicName, "Init Test Clinic");
    assert.equal(workspace.users.length, 1);
    assert.equal(workspace.users[0].account, "owner");
    assert.equal(workspace.users[0].role, "owner");
    assert.notEqual(workspace.users[0].password, "StrongPass123");
    assert.match(workspace.users[0].password, /^\$2[aby]\$/);
    assert.ok(fs.existsSync(path.join(dataDir, "workspace.db")));
  } finally {
    try {
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      /* ignore locked temp files on Windows */
    }
  }
});
