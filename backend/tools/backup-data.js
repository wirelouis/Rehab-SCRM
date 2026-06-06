#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { maskDiagnosticText } = require("../lib/diagnostics");

const backendRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(backendRoot, "..");

const workspaceDir = path.resolve(process.env.BACKUP_WORKSPACE_DIR || path.join(repoRoot, "data", "workspace"));
const snapshotsDir = path.resolve(process.env.BACKUP_SNAPSHOTS_DIR || path.join(repoRoot, "data", "snapshots"));
const outputDir = path.resolve(process.env.BACKUP_OUTPUT_DIR || path.join(repoRoot, "data", "backups"));
const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS || 7);
const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
const stageDir = path.join(outputDir, `.backup-staging-${timestamp}-${process.pid}`);
const archive = path.join(outputDir, `rehab-scrm-${timestamp}.tar.gz`);
const statusFile = path.resolve(process.env.BACKUP_STATUS_FILE || path.join(outputDir, ".backup-status.json"));

const LIVE_SQLITE_FILES = new Set(["workspace.db", "workspace.db-wal", "workspace.db-shm"]);

function fail(message) {
  throw new Error(message);
}

function displayPath(file) {
  const relative = path.relative(repoRoot, file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative.replace(/\\/g, "/");
  return maskDiagnosticText(file);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function hasEntries(dir) {
  try {
    return fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

function hasContentFiles(dir) {
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && hasContentFiles(fullPath)) return true;
      if (entry.isFile()) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function copyDirectory(source, target, shouldSkip = () => false) {
  if (!fs.existsSync(source)) return;
  ensureDir(target);
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (shouldSkip(entry.name)) continue;
    const sourcePath = path.join(source, entry.name);
    const targetPath = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath, shouldSkip);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, targetPath);
    }
  }
}

function loadBetterSqlite() {
  try {
    return require("better-sqlite3");
  } catch {
    return null;
  }
}

async function backupSqlite(sourceDb, targetDb) {
  if (!fs.existsSync(sourceDb)) return false;
  const Database = loadBetterSqlite();
  if (!Database) {
    fail(
      "better-sqlite3 is required to create a consistent SQLite backup. Run backup inside Docker or install backend dependencies."
    );
  }
  const db = new Database(sourceDb, { readonly: true, fileMustExist: true });
  try {
    await db.backup(targetDb);
    return true;
  } finally {
    db.close();
  }
}

function createArchive(items) {
  const result = spawnSync("tar", ["-czf", archive, "-C", stageDir, ...items], {
    encoding: "utf-8",
  });
  if (result.status !== 0) {
    fail(`tar command failed. Please make sure tar is installed.\n${(result.stderr || result.stdout).trim()}`);
  }
}

function pruneOldBackups() {
  if (!Number.isFinite(retentionDays) || retentionDays <= 0) return;
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  for (const file of fs.readdirSync(outputDir)) {
    if (!/^rehab-scrm-\d{8}-\d{6}\.tar\.gz$/.test(file)) continue;
    const filePath = path.join(outputDir, file);
    const stat = fs.statSync(filePath);
    if (stat.mtimeMs < cutoff) fs.rmSync(filePath, { force: true });
  }
}

function readStatus() {
  try {
    return JSON.parse(fs.readFileSync(statusFile, "utf-8"));
  } catch {
    return {};
  }
}

function writeStatus(patch) {
  ensureDir(path.dirname(statusFile));
  const next = { ...readStatus(), ...patch };
  fs.writeFileSync(statusFile, JSON.stringify(next, null, 2) + "\n");
}

function writeStatusBestEffort(patch) {
  try {
    writeStatus(patch);
  } catch (err) {
    console.error(`Backup status update failed: ${maskDiagnosticText(err.message).slice(0, 180)}`);
  }
}

async function main() {
  ensureDir(outputDir);
  ensureDir(stageDir);
  writeStatus({ lastAttemptAt: new Date().toISOString() });

  if (!Number.isFinite(retentionDays) || retentionDays <= 0) {
    fail("BACKUP_RETENTION_DAYS must be a positive number.");
  }

  const stagedWorkspace = path.join(stageDir, "workspace");
  const stagedSnapshots = path.join(stageDir, "snapshots");

  copyDirectory(workspaceDir, stagedWorkspace, (name) => LIVE_SQLITE_FILES.has(name));
  const sqliteBackedUp = await backupSqlite(
    path.join(workspaceDir, "workspace.db"),
    path.join(stagedWorkspace, "workspace.db")
  );
  copyDirectory(snapshotsDir, stagedSnapshots);

  const items = [];
  if (!hasContentFiles(stagedWorkspace)) {
    fail("No workspace data files found. Initialize the production service before creating a backup.");
  }
  items.push("workspace");
  if (hasEntries(stagedSnapshots)) items.push("snapshots");

  createArchive(items);
  pruneOldBackups();

  writeStatus({
    lastSuccessAt: new Date().toISOString(),
    lastFailureAt: "",
    archive,
    error: "",
    includes: items,
    sqliteBackupUsed: sqliteBackedUp,
  });

  console.log("Backup completed.");
  console.log(`File: ${displayPath(archive)}`);
  console.log(`Includes: ${items.map((item) => `data/${item}`).join(", ")}`);
  if (sqliteBackedUp) console.log("SQLite database was copied with the native backup API.");
}

if (require.main === module) {
  main()
    .catch((err) => {
      const error = maskDiagnosticText(err.message).slice(0, 180);
      writeStatusBestEffort({
        lastFailureAt: new Date().toISOString(),
        error,
      });
      console.error(`Backup failed: ${error}`);
      process.exitCode = 1;
    })
    .finally(() => {
      fs.rmSync(stageDir, { recursive: true, force: true });
    });
}

module.exports = { hasContentFiles };
