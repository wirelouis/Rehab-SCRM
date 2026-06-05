#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");
const backupStatus = path.join(dataRoot, "backups", ".backup-status.json");
const releases = path.join(dataRoot, "releases", "current.json");

function parseEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const rawLine of fs.readFileSync(file, "utf-8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index < 0) continue;
    env[line.slice(0, index).trim()] = line
      .slice(index + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
  }
  return env;
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf-8" });
  return result.status === 0 ? result.stdout.trim() : (result.stderr || result.stdout || "").trim();
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

function maskPII(value) {
  return String(value || "")
    .replace(/(\d{3})\d{4}(\d{4})/g, "$1****$2")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]");
}

function latestErrors() {
  const logDir = path.join(dataRoot, "logs");
  if (!fs.existsSync(logDir)) return [];
  const files = fs
    .readdirSync(logDir)
    .filter((file) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(file))
    .sort()
    .slice(-3);
  return files
    .flatMap((file) => fs.readFileSync(path.join(logDir, file), "utf-8").split(/\r?\n/))
    .filter((line) => /\bERROR\b/i.test(line))
    .slice(-5)
    .map((line) => maskPII(line).slice(0, 220));
}

async function readyStatus(env) {
  const baseUrl = (env.SMOKE_BASE_URL || `http://127.0.0.1:${env.APP_HOST_PORT || 18080}`).replace(/\/+$/, "");
  try {
    const response = await fetch(`${baseUrl}/api/ready`);
    const text = await response.text();
    return `${response.status} ${response.statusText}: ${text}`;
  } catch (err) {
    return `unavailable: ${err.message}`;
  }
}

function loadBetterSqlite() {
  try {
    return require("../backend/node_modules/better-sqlite3");
  } catch {
    return null;
  }
}

function databaseStatus() {
  const dbFile = path.join(dataRoot, "workspace", "workspace.db");
  if (!fs.existsSync(dbFile)) return { status: "missing", dbFile: "data/workspace/workspace.db" };
  const Database = loadBetterSqlite();
  if (!Database) return { status: "present", dbFile: "data/workspace/workspace.db", quickCheck: "not checked" };
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    const rows = db.prepare("PRAGMA quick_check").all();
    return { status: "checked", quickCheck: rows.map((row) => Object.values(row)[0]).join("; ") };
  } finally {
    db.close();
  }
}

function storageStatus() {
  try {
    const stats = fs.statfsSync(dataRoot);
    const freeMiB = Math.round((stats.bavail * stats.bsize) / 1024 / 1024);
    const totalMiB = Math.round((stats.blocks * stats.bsize) / 1024 / 1024);
    return { freeMiB, totalMiB, usedPct: totalMiB ? Math.round(((totalMiB - freeMiB) / totalMiB) * 100) : 0 };
  } catch {
    return { status: "unavailable" };
  }
}

function securityStatus(env) {
  const directBind = (env.APP_BIND_ADDRESS || "127.0.0.1").trim() === "0.0.0.0";
  return {
    nodeEnvProduction: env.NODE_ENV === "production",
    encryptionKeyValid: /^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY || ""),
    corsConfigured: Boolean((env.CORS_ORIGINS || "").trim()),
    publicOriginConfigured: Boolean((env.PUBLIC_ORIGIN || "").trim()),
    directPublicBindProtected: !directBind || (env.ALLOW_DIRECT_PUBLIC_BIND || "0").trim() === "1",
  };
}

async function main() {
  const env = { ...parseEnv(path.join(root, ".env")), ...process.env };

  console.log("Compose:");
  console.log(run("docker", ["compose", "ps"]) || "Docker CLI unavailable.");
  console.log("");

  console.log("Ready:");
  console.log(await readyStatus(env));
  console.log("");

  console.log("Database:");
  console.log(JSON.stringify(databaseStatus(), null, 2));
  console.log("");

  console.log("Backup:");
  console.log(JSON.stringify(readJson(backupStatus) || { status: "no backup status found" }, null, 2));
  console.log("");

  console.log("Release:");
  console.log(JSON.stringify(readJson(releases) || { status: "unknown" }, null, 2));
  console.log("");

  console.log("Storage:");
  console.log(JSON.stringify(storageStatus(), null, 2));
  console.log("");

  console.log("Logs:");
  const errors = latestErrors();
  console.log(errors.length ? errors.join("\n") : "No recent ERROR lines found.");
  console.log("");

  console.log("Security:");
  console.log(JSON.stringify(securityStatus(env), null, 2));
}

main().catch((err) => {
  console.error(`status failed: ${err.message}`);
  process.exit(1);
});
