const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const Database = require("better-sqlite3");
const {
  checkSqliteIntegrity,
  replaceDataFromStaging,
  rollbackFromSafety,
  validateArchiveEntries,
  validateArchiveListingTypes,
  validateExtractedTree,
} = require("../../scripts/restore-production");
const { hasWorkspaceData } = require("../../scripts/deploy-production");
const { hasContentFiles } = require("../tools/backup-data");

const repoRoot = path.resolve(__dirname, "..", "..");
const backupScript = path.join(repoRoot, "backend", "tools", "backup-data.js");
const backupProductionScript = path.join(repoRoot, "scripts", "backup-production.js");
const backupHealthScript = path.join(repoRoot, "backend", "tools", "check-backup-health.js");
const checkEnvScript = path.join(repoRoot, "scripts", "check-production-env.js");
const ciWorkflow = path.join(repoRoot, ".github", "workflows", "ci.yml");
const composeFile = path.join(repoRoot, "docker-compose.yml");
const deployScript = path.join(repoRoot, "scripts", "deploy-production.js");
const doctorScript = path.join(repoRoot, "scripts", "doctor-production.js");
const dockerignoreFile = path.join(repoRoot, ".dockerignore");
const frontendProductionEnv = path.join(repoRoot, "frontend", ".env.production");
const prepareScript = path.join(repoRoot, "scripts", "prepare-production-dirs.js");
const restoreScript = path.join(repoRoot, "scripts", "restore-production.js");
const smokeScript = path.join(repoRoot, "scripts", "smoke-production.js");
const statusScript = path.join(repoRoot, "scripts", "status-production.js");
const rootPackageFile = path.join(repoRoot, "package.json");

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createDatabase(file) {
  const db = new Database(file);
  try {
    db.exec("CREATE TABLE marker (id INTEGER PRIMARY KEY, value TEXT); INSERT INTO marker (value) VALUES ('ok');");
  } finally {
    db.close();
  }
}

function runBackup(env) {
  return spawnSync(process.execPath, [backupScript], {
    cwd: repoRoot,
    env: {
      ...process.env,
      BACKUP_RETENTION_DAYS: "7",
      ...env,
    },
    encoding: "utf-8",
  });
}

function productionEnv(overrides = {}) {
  const env = {
    VITE_API_BASE: "/api",
    APP_BIND_ADDRESS: "127.0.0.1",
    APP_HOST_PORT: "18080",
    APP_UID: "1000",
    APP_GID: "1000",
    PUBLIC_ORIGIN: "https://scrm.ci.invalid",
    NODE_ENV: "production",
    SESSION_TTL_HOURS: "24",
    REMEMBER_SESSION_TTL_DAYS: "30",
    CORS_ORIGINS: "https://scrm.ci.invalid",
    LOG_LEVEL: "info",
    LOG_TO_FILE: "1",
    LOG_RETENTION_DAYS: "30",
    ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    BACKUP_RETENTION_DAYS: "7",
    BACKUP_INTERVAL_SECONDS: "86400",
    BACKUP_MAX_AGE_HOURS: "48",
    VITE_ENABLE_DEMO_LOGIN: "false",
    ...overrides,
  };
  return Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

function runCheckEnv(content) {
  const dir = makeTempDir("rehab-check-env-");
  const envFile = path.join(dir, ".env");
  fs.writeFileSync(envFile, content);
  const result = spawnSync(process.execPath, [checkEnvScript, envFile], {
    cwd: repoRoot,
    encoding: "utf-8",
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

function runNodeScript(script, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function startSmokeServer() {
  const seen = { login: false, session: false };
  const server = http.createServer((req, res) => {
    if (req.url === "/api/ready") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === "/api/live") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<!doctype html><html><body>ok</body></html>");
      return;
    }
    if (req.url === "/api/auth/login" && req.method === "POST") {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk;
      });
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        seen.login = body.account === "owner" && body.password === "secret-password";
        res.writeHead(seen.login ? 200 : 401, {
          "Content-Type": "application/json",
          "Set-Cookie": "token=smoke-session; HttpOnly; Path=/",
        });
        res.end(JSON.stringify({ ok: seen.login }));
      });
      return;
    }
    if (req.url === "/api/auth/session") {
      seen.session = String(req.headers.cookie || "").includes("token=smoke-session");
      res.writeHead(seen.session ? 200 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify(seen.session ? { user: { id: "owner" } } : { error: "unauthorized" }));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, seen, port: server.address().port }));
  });
}

test("restore archive validation rejects unsafe tar entries", () => {
  assert.deepEqual(validateArchiveEntries(["workspace/", "workspace/workspace.db", "snapshots/a.json"]), [
    "workspace",
    "workspace/workspace.db",
    "snapshots/a.json",
  ]);
  assert.throws(() => validateArchiveEntries(["snapshots/a.json"]), /缺少 workspace 数据/);
  assert.throws(() => validateArchiveEntries(["/workspace/workspace.db"]), /非法绝对路径/);
  assert.throws(() => validateArchiveEntries(["C:/workspace/workspace.db"]), /非法绝对路径/);
  assert.throws(() => validateArchiveEntries(["workspace/../secrets.env"]), /非法上级路径/);
  assert.throws(() => validateArchiveEntries(["logs/server.log"]), /非预期路径/);
});

test("restore archive metadata validation rejects links and special files before extraction", () => {
  assert.doesNotThrow(() =>
    validateArchiveListingTypes([
      "drwxr-xr-x owner/group 0 2026-06-05 12:00 workspace/",
      "-rw-r--r-- owner/group 42 2026-06-05 12:00 workspace/workspace.db",
    ])
  );
  assert.throws(
    () => validateArchiveListingTypes(["lrwxrwxrwx owner/group 0 2026-06-05 12:00 workspace/link -> /etc/passwd"]),
    /tar 条目类型/
  );
  assert.throws(
    () =>
      validateArchiveListingTypes(["hrw-r--r-- owner/group 0 2026-06-05 12:00 workspace/hard link to workspace/db"]),
    /tar 条目类型/
  );
  assert.throws(
    () => validateArchiveListingTypes(["prw-r--r-- owner/group 0 2026-06-05 12:00 workspace/fifo"]),
    /tar 条目类型/
  );
});

test("deploy script validates compose config without printing merged secrets", () => {
  const source = fs.readFileSync(deployScript, "utf-8");
  assert.match(source, /"config",\s*"--quiet"/);
});

test("deploy script skips pre-deploy backup only for empty first deployments", () => {
  const source = fs.readFileSync(deployScript, "utf-8");
  assert.match(source, /function hasWorkspaceData\(/);
  assert.match(source, /if \(hasWorkspaceData\(\)\)/);
  assert.match(source, /backup-production\.js/);
  assert.match(source, /跳过预部署备份/);
});

test("deploy workspace data detection ignores empty directories and SQLite side files", () => {
  const dir = makeTempDir("rehab-deploy-workspace-detect-");
  try {
    fs.mkdirSync(path.join(dir, "empty-nested"), { recursive: true });
    fs.writeFileSync(path.join(dir, "workspace.db-wal"), "wal");
    fs.writeFileSync(path.join(dir, "workspace.db-shm"), "shm");
    assert.equal(hasWorkspaceData(dir), false);

    fs.writeFileSync(path.join(dir, "workspace.db"), "sqlite bytes");
    assert.equal(hasWorkspaceData(dir), true);

    fs.rmSync(path.join(dir, "workspace.db"), { force: true });
    fs.writeFileSync(path.join(dir, "empty-nested", "workspace.json"), "{}");
    assert.equal(hasWorkspaceData(dir), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("production CI validates compose config without printing merged secrets", () => {
  const source = fs.readFileSync(ciWorkflow, "utf-8");
  assert.match(source, /docker compose --env-file \.env config --quiet/);
  assert.match(source, /APP_UID=\$\(id -u\)/);
  assert.match(source, /APP_GID=\$\(id -g\)/);
  assert.match(source, /VITE_ENABLE_DEMO_LOGIN=false/);
});

test("compose honors production logging env instead of hardcoding log level", () => {
  const source = fs.readFileSync(composeFile, "utf-8");
  assert.match(source, /LOG_LEVEL=\$\{LOG_LEVEL:-info\}/);
  assert.match(source, /LOG_TO_FILE=\$\{LOG_TO_FILE:-1\}/);
  assert.doesNotMatch(source, /^\s*-\s*LOG_LEVEL=info$/m);
});

test("frontend production env disables demo login", () => {
  const source = fs.readFileSync(frontendProductionEnv, "utf-8");
  assert.match(source, /^VITE_ENABLE_DEMO_LOGIN=false$/m);
});

test("root package exposes documented e2e script", () => {
  const pkg = JSON.parse(fs.readFileSync(rootPackageFile, "utf-8"));
  assert.equal(pkg.scripts["test:e2e"], "cd frontend && npm run test:e2e --");
});

test("smoke script bounds each HTTP request so CI does not hang indefinitely", () => {
  const source = fs.readFileSync(smokeScript, "utf-8");

  assert.match(source, /SMOKE_REQUEST_TIMEOUT_MS/);
  assert.match(source, /AbortController/);
  assert.match(source, /controller\.abort\(\)/);
  assert.match(source, /clearTimeout\(timeout\)/);
  assert.doesNotMatch(source, /\/ frontend smoke failed/);
});

test("backup production wrapper passes .env values to host fallback", () => {
  const source = fs.readFileSync(backupProductionScript, "utf-8");

  assert.match(source, /parseEnvFile\(envPath\)/);
  assert.match(source, /const backupEnv = \{ \.\.\.parseEnvFile\(envPath\), \.\.\.process\.env \}/);
  assert.match(source, /env: backupEnv/);
});

test("dockerignore excludes local tooling and test artifacts from build context", () => {
  const ignored = new Set(
    fs
      .readFileSync(dockerignoreFile, "utf-8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  );
  for (const item of [
    ".agents",
    ".codex",
    ".plans",
    "*.log",
    "backend/tests",
    "backend/.server-pid.txt",
    "frontend/tests",
    "frontend/test-results",
    "frontend/playwright-report",
  ]) {
    assert.equal(ignored.has(item), true, `${item} should be excluded from Docker build context`);
  }
  assert.equal(ignored.has("!frontend/.env.production"), true, "frontend production env should stay in Docker builds");
});

test("production env check requires file logging and valid log retention", () => {
  assert.equal(runCheckEnv(productionEnv()).status, 0);

  const noFileLog = runCheckEnv(productionEnv({ LOG_TO_FILE: "0" }));
  assert.notEqual(noFileLog.status, 0);
  assert.match(noFileLog.stderr, /LOG_TO_FILE=1/);

  const badRetention = runCheckEnv(productionEnv({ LOG_RETENTION_DAYS: "0" }));
  assert.notEqual(badRetention.status, 0);
  assert.match(badRetention.stderr, /LOG_RETENTION_DAYS/);
});

test("production env check requires valid short and remembered session TTLs", () => {
  const badShortTtl = runCheckEnv(productionEnv({ SESSION_TTL_HOURS: "0" }));
  assert.notEqual(badShortTtl.status, 0);
  assert.match(badShortTtl.stderr, /SESSION_TTL_HOURS/);

  const badRememberTtl = runCheckEnv(productionEnv({ REMEMBER_SESSION_TTL_DAYS: "0" }));
  assert.notEqual(badRememberTtl.status, 0);
  assert.match(badRememberTtl.stderr, /REMEMBER_SESSION_TTL_DAYS/);
});

test("production env check rejects reserved example.com origins", () => {
  const result = runCheckEnv(
    productionEnv({
      PUBLIC_ORIGIN: "https://scrm.example.com",
      CORS_ORIGINS: "https://scrm.example.com",
    })
  );
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /示例占位值/);
});

test("production env check only treats exact loopback hosts as local HTTP origins", () => {
  const local = runCheckEnv(
    productionEnv({
      PUBLIC_ORIGIN: "http://localhost:18080",
      CORS_ORIGINS: "http://localhost:18080",
    })
  );
  assert.equal(local.status, 0, local.stderr || local.stdout);
  assert.doesNotMatch(local.stdout, /正式生产建议 PUBLIC_ORIGIN 使用 HTTPS/);

  const misleading = runCheckEnv(
    productionEnv({
      PUBLIC_ORIGIN: "http://notlocalhost.invalid:18080",
      CORS_ORIGINS: "http://notlocalhost.invalid:18080",
    })
  );
  assert.equal(misleading.status, 0, misleading.stderr || misleading.stdout);
  assert.match(misleading.stdout, /正式生产建议 PUBLIC_ORIGIN 使用 HTTPS/);
  assert.match(misleading.stdout, /正式生产建议 CORS_ORIGINS 使用 HTTPS/);
  assert.equal(misleading.stdout.includes("notlocalhost.invalid"), false);
});

test("production env check reports CORS mismatch without echoing origin values", () => {
  const mismatch = runCheckEnv(
    productionEnv({
      PUBLIC_ORIGIN: "https://scrm.invalid",
      CORS_ORIGINS: "https://ops.invalid",
    })
  );

  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /CORS_ORIGINS 必须包含 PUBLIC_ORIGIN/);
  assert.equal(mismatch.stderr.includes("https://scrm.invalid"), false);
  assert.equal(mismatch.stderr.includes("https://ops.invalid"), false);
});

test("production env check requires explicit supported Docker bind address", () => {
  const hostnameBind = runCheckEnv(productionEnv({ APP_BIND_ADDRESS: "localhost" }));
  assert.notEqual(hostnameBind.status, 0);
  assert.match(hostnameBind.stderr, /APP_BIND_ADDRESS 只支持 127\.0\.0\.1 或 0\.0\.0\.0/);

  const publicBindWithoutGuard = runCheckEnv(productionEnv({ APP_BIND_ADDRESS: "0.0.0.0" }));
  assert.notEqual(publicBindWithoutGuard.status, 0);
  assert.match(publicBindWithoutGuard.stderr, /ALLOW_DIRECT_PUBLIC_BIND=1/);

  const publicBindWithGuard = runCheckEnv(
    productionEnv({ APP_BIND_ADDRESS: "0.0.0.0", ALLOW_DIRECT_PUBLIC_BIND: "1" })
  );
  assert.equal(publicBindWithGuard.status, 0, publicBindWithGuard.stderr || publicBindWithGuard.stdout);
});

test("doctor script does not echo PUBLIC_ORIGIN values in pass output", () => {
  const source = fs.readFileSync(doctorScript, "utf-8");
  assert.match(source, /PUBLIC_ORIGIN 已填写。/);
  assert.doesNotMatch(source, /PUBLIC_ORIGIN 已填写：\$\{env\.PUBLIC_ORIGIN\}/);
});

test("prepare script checks the configured container user from .env", () => {
  const source = fs.readFileSync(prepareScript, "utf-8");
  assert.match(source, /parseEnvFile\(envPath\)/);
  assert.match(source, /assertConfiguredUserWritable\(full\)/);
});

test("restore extracted tree validation accepts regular workspace and snapshot files", () => {
  const dir = makeTempDir("rehab-restore-tree-ok-");
  fs.mkdirSync(path.join(dir, "workspace"), { recursive: true });
  fs.mkdirSync(path.join(dir, "snapshots"), { recursive: true });
  fs.writeFileSync(path.join(dir, "workspace", "workspace.json"), "{}");
  fs.writeFileSync(path.join(dir, "snapshots", "snapshot.json"), "{}");

  validateExtractedTree(dir);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("restore extracted tree validation rejects symbolic links", { skip: process.platform === "win32" }, () => {
  const dir = makeTempDir("rehab-restore-tree-symlink-");
  fs.mkdirSync(path.join(dir, "workspace"), { recursive: true });
  fs.writeFileSync(path.join(dir, "target.txt"), "target");
  fs.symlinkSync(path.join(dir, "target.txt"), path.join(dir, "workspace", "passwd-link"));

  try {
    assert.throws(() => validateExtractedTree(dir), /符号链接/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("restore SQLite integrity check accepts valid db and rejects corrupt db", () => {
  const dir = makeTempDir("rehab-restore-test-");
  const goodDb = path.join(dir, "workspace.db");
  const badDb = path.join(dir, "bad.db");
  createDatabase(goodDb);
  fs.writeFileSync(badDb, "not sqlite");

  assert.deepEqual(checkSqliteIntegrity(goodDb, { dockerFallback: false }), { checked: true, engine: "host" });
  assert.throws(
    () => checkSqliteIntegrity(badDb, { dockerFallback: false }),
    /database disk image is malformed|file is not a database|SQLite/
  );

  fs.rmSync(dir, { recursive: true, force: true });
});

test("restore replacement can roll back from the pre-restore safety copy", () => {
  const dir = makeTempDir("rehab-restore-rollback-");
  const dataRoot = path.join(dir, "data");
  const safetyDir = path.join(dir, "safety");
  const stagingDir = path.join(dir, "staging");
  fs.mkdirSync(path.join(dataRoot, "workspace"), { recursive: true });
  fs.mkdirSync(path.join(dataRoot, "snapshots"), { recursive: true });
  fs.mkdirSync(path.join(safetyDir, "workspace"), { recursive: true });
  fs.mkdirSync(path.join(safetyDir, "snapshots"), { recursive: true });
  fs.mkdirSync(path.join(stagingDir, "workspace"), { recursive: true });
  fs.writeFileSync(path.join(dataRoot, "workspace", "old.txt"), "old workspace");
  fs.writeFileSync(path.join(dataRoot, "snapshots", "old.json"), "old snapshot");
  fs.writeFileSync(path.join(safetyDir, "workspace", "old.txt"), "old workspace");
  fs.writeFileSync(path.join(safetyDir, "snapshots", "old.json"), "old snapshot");
  fs.writeFileSync(path.join(stagingDir, "workspace", "new.txt"), "new workspace");

  replaceDataFromStaging(stagingDir, dataRoot);
  assert.equal(fs.readFileSync(path.join(dataRoot, "workspace", "new.txt"), "utf-8"), "new workspace");
  assert.equal(fs.existsSync(path.join(dataRoot, "snapshots")), true);
  assert.equal(fs.readdirSync(path.join(dataRoot, "snapshots")).length, 0);

  rollbackFromSafety(safetyDir, ["workspace", "snapshots"], dataRoot);
  assert.equal(fs.readFileSync(path.join(dataRoot, "workspace", "old.txt"), "utf-8"), "old workspace");
  assert.equal(fs.readFileSync(path.join(dataRoot, "snapshots", "old.json"), "utf-8"), "old snapshot");

  fs.rmSync(dir, { recursive: true, force: true });
});

test("restore script adjusts restored data ownership for non-root containers", () => {
  const source = fs.readFileSync(restoreScript, "utf-8");
  assert.match(source, /applyRestoredOwnership/);
  assert.match(source, /chownTree/);
  assert.match(source, /APP_UID/);
  assert.match(source, /APP_GID/);
});

test("backup script writes success status with archive metadata", () => {
  const dir = makeTempDir("rehab-backup-success-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputDir = path.join(dir, "backups");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(path.join(workspaceDir, "empty-nested"), { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.writeFileSync(path.join(snapshotsDir, "snapshot.json"), "{}");
  createDatabase(path.join(workspaceDir, "workspace.db"));

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputDir,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.equal(result.stdout.includes(outputDir), false);

  const status = JSON.parse(fs.readFileSync(path.join(outputDir, ".backup-status.json"), "utf-8"));
  assert.ok(status.lastAttemptAt);
  assert.ok(status.lastSuccessAt);
  assert.equal(status.lastFailureAt, "");
  assert.equal(status.error, "");
  assert.equal(status.sqliteBackupUsed, true);
  assert.deepEqual(status.includes, ["workspace", "snapshots"]);
  assert.equal(fs.existsSync(status.archive), true);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup script writes failure status when no data exists", () => {
  const dir = makeTempDir("rehab-backup-failure-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputDir = path.join(dir, "backups");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputDir,
  });
  assert.notEqual(result.status, 0);

  const status = JSON.parse(fs.readFileSync(path.join(outputDir, ".backup-status.json"), "utf-8"));
  assert.ok(status.lastAttemptAt);
  assert.ok(status.lastFailureAt);
  assert.match(status.error, /No workspace data files found/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup content detection ignores empty nested directories", () => {
  const dir = makeTempDir("rehab-backup-content-detect-");
  try {
    fs.mkdirSync(path.join(dir, "nested", "empty"), { recursive: true });
    assert.equal(hasContentFiles(dir), false);

    fs.writeFileSync(path.join(dir, "nested", "workspace.json"), "{}");
    assert.equal(hasContentFiles(dir), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("backup script rejects invalid retention days and records failure status", () => {
  const dir = makeTempDir("rehab-backup-bad-retention-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputDir = path.join(dir, "backups");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputDir,
    BACKUP_RETENTION_DAYS: "0",
  });

  assert.notEqual(result.status, 0);
  const status = JSON.parse(fs.readFileSync(path.join(outputDir, ".backup-status.json"), "utf-8"));
  assert.match(status.error, /BACKUP_RETENTION_DAYS/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup script refuses snapshots-only archives without workspace data", () => {
  const dir = makeTempDir("rehab-backup-snapshots-only-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputDir = path.join(dir, "backups");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.writeFileSync(path.join(snapshotsDir, "snapshot.json"), "{}");

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputDir,
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /No workspace data files found/);
  const status = JSON.parse(fs.readFileSync(path.join(outputDir, ".backup-status.json"), "utf-8"));
  assert.match(status.error, /No workspace data files found/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup script masks sensitive failure details in status file", () => {
  const dir = makeTempDir("rehab-backup-mask-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputPath = path.join(dir, "sk-backup-secret123456-13812345678");
  const statusFile = path.join(dir, "backup-status.json");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.writeFileSync(outputPath, "not a directory");

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputPath,
    BACKUP_STATUS_FILE: statusFile,
  });
  assert.notEqual(result.status, 0);

  const status = JSON.parse(fs.readFileSync(statusFile, "utf-8"));
  assert.ok(status.lastFailureAt);
  assert.equal(status.error.includes("sk-backup-secret123456"), false);
  assert.equal(status.error.includes("13812345678"), false);
  assert.equal(status.error.includes(path.basename(outputPath)), false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup script preserves failure output when status file cannot be written", () => {
  const dir = makeTempDir("rehab-backup-status-unwritable-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputPath = path.join(dir, "backups-as-file");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.writeFileSync(outputPath, "not a directory");

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputPath,
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Backup status update failed/);
  assert.match(result.stderr, /Backup failed/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup healthcheck masks latest failure details", () => {
  const dir = makeTempDir("rehab-backup-health-mask-");
  const statusFile = path.join(dir, ".backup-status.json");
  const successAt = new Date(Date.now() - 60_000).toISOString();
  const failureAt = new Date().toISOString();
  fs.writeFileSync(
    statusFile,
    JSON.stringify(
      {
        lastSuccessAt: successAt,
        lastFailureAt: failureAt,
        error: "apiKey=sk-health-secret123456 13812345678 C:/secret/backup.log /opt/rehab-scrm/data/workspace.db",
      },
      null,
      2
    )
  );

  const result = spawnSync(process.execPath, [backupHealthScript], {
    cwd: repoRoot,
    env: { ...process.env, BACKUP_STATUS_FILE: statusFile, BACKUP_MAX_AGE_HOURS: "48" },
    encoding: "utf-8",
  });
  const output = result.stderr || result.stdout;
  assert.notEqual(result.status, 0);
  assert.equal(output.includes("sk-health-secret123456"), false);
  assert.equal(output.includes("13812345678"), false);
  assert.equal(output.includes("C:/secret"), false);
  assert.equal(output.includes("/opt/rehab-scrm"), false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("backup healthcheck does not echo absolute status file paths", () => {
  const dir = makeTempDir("rehab-backup-health-path-sk-healthpath-secret123456-13812345678-");
  const statusFile = path.join(dir, "missing-status.json");

  const result = spawnSync(process.execPath, [backupHealthScript], {
    cwd: repoRoot,
    env: { ...process.env, BACKUP_STATUS_FILE: statusFile, BACKUP_MAX_AGE_HOURS: "48" },
    encoding: "utf-8",
  });
  const output = result.stderr || result.stdout;

  assert.notEqual(result.status, 0);
  assert.match(output, /Backup status file not found/);
  assert.equal(output.includes(statusFile), false);
  assert.equal(output.includes("sk-healthpath-secret123456"), false);
  assert.equal(output.includes("13812345678"), false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("status script handles missing Docker and empty data directories", () => {
  const dir = makeTempDir("rehab-status-empty-");
  const result = spawnSync(process.execPath, [statusScript], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: "",
      STATUS_DATA_ROOT: dir,
      SMOKE_BASE_URL: "http://127.0.0.1:9",
    },
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Compose:/);
  assert.match(result.stdout, /Docker CLI unavailable/);
  assert.match(result.stdout, /Ready:/);
  assert.match(result.stdout, /Database:/);
  assert.match(result.stdout, /"status": "missing"/);
  assert.match(result.stdout, /DataQuality:/);
  assert.match(result.stdout, /not_checked/);
  assert.match(result.stdout, /Logs:\s+recentErrorCount=0/s);
  assert.match(result.stdout, /Security:/);
  assert.match(result.stdout, /"appBindAddressValid": true/);
  assert.match(result.stdout, /Recommendations:/);
  assert.match(result.stdout, /Docker CLI 不可用/);
  assert.match(result.stdout, /Ready 接口不可用/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("status script bounds ready checks so diagnostics do not hang indefinitely", () => {
  const source = fs.readFileSync(statusScript, "utf-8");

  assert.match(source, /STATUS_REQUEST_TIMEOUT_MS/);
  assert.match(source, /AbortController/);
  assert.match(source, /controller\.abort\(\)/);
  assert.match(source, /clearTimeout\(timeout\)/);
});

test("status script recommendations are actionable and masked", () => {
  const dir = makeTempDir("rehab-status-recommendations-");
  const logDir = path.join(dir, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(
    path.join(logDir, "server-2026-06-06.log"),
    "[2026-06-06 12:00:00] ERROR failed phone 13812345678 apiKey=sk-status-secret123456 C:/secret/db.sqlite /opt/rehab-scrm/data/workspace.db\n"
  );

  const result = spawnSync(process.execPath, [statusScript], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: "",
      STATUS_DATA_ROOT: dir,
      SMOKE_BASE_URL: "http://127.0.0.1:9",
      NODE_ENV: "production",
      LOG_TO_FILE: "0",
      ENCRYPTION_KEY: "bad-key",
      BACKUP_MAX_AGE_HOURS: "0",
      CORS_ORIGINS: "",
      PUBLIC_ORIGIN: "",
    },
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Recommendations:/);
  assert.match(result.stdout, /"maxAgeHours": 48/);
  assert.match(result.stdout, /生产环境 ENCRYPTION_KEY 不符合要求/);
  assert.match(result.stdout, /LOG_TO_FILE/);
  assert.match(result.stdout, /BACKUP_MAX_AGE_HOURS/);
  assert.match(result.stdout, /最近后端日志尾部发现 1 条 ERROR/);
  assert.equal(result.stdout.includes("13812345678"), false);
  assert.equal(result.stdout.includes("sk-status-secret123456"), false);
  assert.equal(result.stdout.includes("C:/secret"), false);
  assert.equal(result.stdout.includes("/opt/rehab-scrm"), false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("status script reports origin contract problems without echoing origin values", () => {
  const dir = makeTempDir("rehab-status-origin-contract-");
  const result = spawnSync(process.execPath, [statusScript], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: "",
      STATUS_DATA_ROOT: dir,
      SMOKE_BASE_URL: "http://127.0.0.1:9",
      NODE_ENV: "production",
      LOG_TO_FILE: "1",
      LOG_LEVEL: "info",
      LOG_RETENTION_DAYS: "30",
      ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      PUBLIC_ORIGIN: "https://scrm.invalid",
      CORS_ORIGINS: "https://ops.invalid",
    },
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /"publicOriginValid": true/);
  assert.match(result.stdout, /"corsIncludesPublicOrigin": false/);
  assert.match(result.stdout, /CORS_ORIGINS 必须包含 PUBLIC_ORIGIN/);
  assert.equal(result.stdout.includes("https://scrm.invalid"), false);
  assert.equal(result.stdout.includes("https://ops.invalid"), false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("status script reports invalid remembered session TTL", () => {
  const dir = makeTempDir("rehab-status-remember-ttl-");
  const result = spawnSync(process.execPath, [statusScript], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: "",
      STATUS_DATA_ROOT: dir,
      SMOKE_BASE_URL: "http://127.0.0.1:9",
      NODE_ENV: "production",
      LOG_TO_FILE: "1",
      LOG_LEVEL: "info",
      LOG_RETENTION_DAYS: "30",
      SESSION_TTL_HOURS: "24",
      REMEMBER_SESSION_TTL_DAYS: "0",
      ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      PUBLIC_ORIGIN: "https://scrm.invalid",
      CORS_ORIGINS: "https://scrm.invalid",
    },
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /"rememberSessionTtlDaysValid": false/);
  assert.match(result.stdout, /REMEMBER_SESSION_TTL_DAYS 必须是大于 0 的数字/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("status script masks release metadata before printing diagnostics", () => {
  const dir = makeTempDir("rehab-status-release-mask-");
  fs.mkdirSync(path.join(dir, "releases"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "releases", "current.json"),
    JSON.stringify({
      version: "release apiKey=sk-release-secret123456 13812345678 C:/secret/release.txt",
      deployedAt: "2026-06-06T00:00:00.000Z",
      commit: "sk-commit-secret123456",
    })
  );

  const result = spawnSync(process.execPath, [statusScript], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PATH: "",
      STATUS_DATA_ROOT: dir,
      SMOKE_BASE_URL: "http://127.0.0.1:9",
    },
    encoding: "utf-8",
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /Release:/);
  assert.equal(result.stdout.includes("sk-release-secret123456"), false);
  assert.equal(result.stdout.includes("sk-commit-secret123456"), false);
  assert.equal(result.stdout.includes("13812345678"), false);
  assert.equal(result.stdout.includes("C:/secret"), false);
  assert.match(result.stdout, /\[secret]/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test("smoke script verifies login cookie session when credentials are provided", async () => {
  const { server, seen, port } = await startSmokeServer();
  try {
    const result = await runNodeScript(smokeScript, {
      SMOKE_BASE_URL: `http://127.0.0.1:${port}`,
      SMOKE_ACCOUNT: "owner",
      SMOKE_PASSWORD: "secret-password",
      SMOKE_TIMEOUT_MS: "5000",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(seen.login, true);
    assert.equal(seen.session, true);
    assert.match(result.stdout, /Smoke checks passed/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
