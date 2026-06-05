#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const backupStatus = path.join(root, "data", "backups", ".backup-status.json");
const releases = path.join(root, "data", "releases", "current.json");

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

function latestErrors() {
  const logDir = path.join(root, "data", "logs");
  if (!fs.existsSync(logDir)) return [];
  const files = fs
    .readdirSync(logDir)
    .filter((file) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(file))
    .sort()
    .slice(-2);
  return files
    .flatMap((file) => fs.readFileSync(path.join(logDir, file), "utf-8").split(/\r?\n/))
    .filter((line) => /\bERROR\b/i.test(line))
    .slice(-10);
}

async function readyStatus() {
  const env = { ...parseEnv(path.join(root, ".env")), ...process.env };
  const baseUrl = (env.SMOKE_BASE_URL || `http://127.0.0.1:${env.APP_HOST_PORT || 18080}`).replace(/\/+$/, "");
  try {
    const response = await fetch(`${baseUrl}/api/ready`);
    const text = await response.text();
    return `${response.status} ${response.statusText}: ${text}`;
  } catch (err) {
    return `unavailable: ${err.message}`;
  }
}

async function main() {
  console.log("Compose status:");
  console.log(run("docker", ["compose", "ps"]) || "Docker CLI unavailable.");
  console.log("");

  console.log("Ready:");
  console.log(await readyStatus());
  console.log("");

  console.log("Release:");
  console.log(JSON.stringify(readJson(releases) || { status: "unknown" }, null, 2));
  console.log("");

  console.log("Backup:");
  console.log(JSON.stringify(readJson(backupStatus) || { status: "no backup status found" }, null, 2));
  console.log("");

  try {
    const stats = fs.statfsSync(path.join(root, "data"));
    console.log(`Data disk free: ${Math.round((stats.bavail * stats.bsize) / 1024 / 1024)} MiB`);
  } catch {
    console.log("Data disk free: unavailable");
  }
  console.log("");

  const errors = latestErrors();
  console.log("Recent backend errors:");
  console.log(errors.length ? errors.join("\n") : "No recent ERROR lines found.");
}

main().catch((err) => {
  console.error(`status failed: ${err.message}`);
  process.exit(1);
});
