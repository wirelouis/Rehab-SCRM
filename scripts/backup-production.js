#!/usr/bin/env node

const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const backupScript = path.join(root, "backend", "tools", "backup-data.js");

function run(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    env: process.env,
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
