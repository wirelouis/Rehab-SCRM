#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const dirs = ["data", "data/workspace", "data/logs", "data/snapshots", "data/backups", "data/releases", "secrets"];

function ensureDir(relativePath) {
  const full = path.join(root, relativePath);
  fs.mkdirSync(full, { recursive: true });
  return full;
}

function maybeChown(fullPath) {
  if (process.platform === "win32") return;
  if (typeof process.getuid !== "function" || process.getuid() !== 0) return;
  const uid = Number(process.env.APP_UID || 1000);
  const gid = Number(process.env.APP_GID || 1000);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(gid) || gid <= 0) {
    console.error("APP_UID and APP_GID must be positive integers.");
    process.exit(1);
  }
  fs.chownSync(fullPath, uid, gid);
}

function assertWritable(fullPath) {
  const probe = path.join(fullPath, `.write-test-${process.pid}`);
  try {
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe, { force: true });
  } catch (err) {
    console.error(`not writable: ${path.relative(root, fullPath)} (${err.message})`);
    process.exitCode = 1;
  }
}

for (const dir of dirs) {
  const full = ensureDir(dir);
  maybeChown(full);
  assertWritable(full);
  console.log(`ready: ${path.relative(root, full)}`);
}

if (process.exitCode) {
  console.error("Production directory preparation failed.");
  process.exit(process.exitCode);
}

console.log("Production directories are ready.");
