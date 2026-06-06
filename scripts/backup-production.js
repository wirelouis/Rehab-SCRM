#!/usr/bin/env node

const path = require("path");
const fs = require("fs");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const backupScript = path.join(root, "backend", "tools", "backup-data.js");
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

const backupEnv = { ...parseEnvFile(envPath), ...process.env };

function run(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    env: backupEnv,
    stdio: "inherit",
  });
}

function dockerAvailable() {
  const result = spawnSync("docker", ["compose", "version"], {
    cwd: root,
    encoding: "utf-8",
  });
  return result.status === 0;
}

let result;
if (dockerAvailable()) {
  result = run("docker", [
    "compose",
    "run",
    "--rm",
    "--no-deps",
    "--build",
    "--entrypoint",
    "node",
    "backup",
    "tools/backup-data.js",
  ]);
} else {
  result = run(process.execPath, [backupScript]);
}

process.exit(result.status ?? 1);
