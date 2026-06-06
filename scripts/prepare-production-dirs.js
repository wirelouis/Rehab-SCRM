#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { maskDiagnosticText } = require("../backend/lib/diagnostics");

const root = path.resolve(__dirname, "..");
const dirs = ["data", "data/workspace", "data/logs", "data/snapshots", "data/backups", "data/releases", "secrets"];
const envPath = path.join(root, ".env");

function parseEnvFile(file) {
  const result = {};
  if (!fs.existsSync(file)) return result;
  for (const rawLine of fs.readFileSync(file, "utf-8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index < 0) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

const env = { ...parseEnvFile(envPath), ...process.env };

function configuredUid() {
  return Number(env.APP_UID || 1000);
}

function configuredGid() {
  return Number(env.APP_GID || 1000);
}

function assertConfiguredUser() {
  const uid = configuredUid();
  const gid = configuredGid();
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(gid) || gid <= 0) {
    console.error("APP_UID and APP_GID must be positive integers.");
    process.exit(1);
  }
}

function ensureDir(relativePath) {
  const full = path.join(root, relativePath);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

function maybeChown(fullPath) {
  if (process.platform === "win32") return;
  if (typeof process.getuid !== "function" || process.getuid() !== 0) return;
  fs.chownSync(fullPath, configuredUid(), configuredGid());
}

function assertWritable(fullPath) {
  const probe = path.join(fullPath, `.write-test-${process.pid}`);
  try {
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
  } catch (err) {
    console.error(`not writable: ${path.relative(root, fullPath)} (${maskDiagnosticText(err.message)})`);
    process.exitCode = 1;
  }
}

function canConfiguredUserWrite(fullPath) {
  if (process.platform === "win32") return true;
  const stat = fs.statSync(fullPath);
  const mode = stat.mode;
  const uid = configuredUid();
  const gid = configuredGid();
  const ownerWriteExecute = (mode & 0o300) === 0o300;
  const groupWriteExecute = (mode & 0o030) === 0o030;
  const otherWriteExecute = (mode & 0o003) === 0o003;
  if (stat.uid === uid) return ownerWriteExecute;
  if (stat.gid === gid) return groupWriteExecute;
  return otherWriteExecute;
}

function assertConfiguredUserWritable(fullPath) {
  try {
    if (canConfiguredUserWrite(fullPath)) return;
    console.error(
      `configured APP_UID/APP_GID cannot write: ${path.relative(root, fullPath)} (${configuredUid()}:${configuredGid()})`
    );
    process.exitCode = 1;
  } catch (err) {
    console.error(`permission check failed: ${path.relative(root, fullPath)} (${maskDiagnosticText(err.message)})`);
    process.exitCode = 1;
  }
}

assertConfiguredUser();

for (const dir of dirs) {
  const full = ensureDir(dir);
  maybeChown(full);
  assertWritable(full);
  assertConfiguredUserWritable(full);
  console.log(`ready: ${path.relative(root, full)}`);
}

if (process.exitCode) {
  console.error("Production directory preparation failed.");
  process.exit(process.exitCode);
}

console.log("Production directories are ready.");
