const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const Database = require("better-sqlite3");
const { checkSqliteIntegrity, validateArchiveEntries } = require("../../scripts/restore-production");

const repoRoot = path.resolve(__dirname, "..", "..");
const backupScript = path.join(repoRoot, "backend", "tools", "backup-data.js");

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

test("restore archive validation rejects unsafe tar entries", () => {
  assert.deepEqual(validateArchiveEntries(["workspace/", "workspace/workspace.db", "snapshots/a.json"]), [
    "workspace",
    "workspace/workspace.db",
    "snapshots/a.json",
  ]);
  assert.throws(() => validateArchiveEntries(["/workspace/workspace.db"]), /非法绝对路径/);
  assert.throws(() => validateArchiveEntries(["C:/workspace/workspace.db"]), /非法绝对路径/);
  assert.throws(() => validateArchiveEntries(["workspace/../secrets.env"]), /非法上级路径/);
  assert.throws(() => validateArchiveEntries(["logs/server.log"]), /非预期路径/);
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

test("backup script writes success status with archive metadata", () => {
  const dir = makeTempDir("rehab-backup-success-");
  const workspaceDir = path.join(dir, "workspace");
  const snapshotsDir = path.join(dir, "snapshots");
  const outputDir = path.join(dir, "backups");
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(snapshotsDir, { recursive: true });
  fs.writeFileSync(path.join(snapshotsDir, "snapshot.json"), "{}");
  createDatabase(path.join(workspaceDir, "workspace.db"));

  const result = runBackup({
    BACKUP_WORKSPACE_DIR: workspaceDir,
    BACKUP_SNAPSHOTS_DIR: snapshotsDir,
    BACKUP_OUTPUT_DIR: outputDir,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);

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
  assert.match(status.error, /No data files found/);

  fs.rmSync(dir, { recursive: true, force: true });
});
