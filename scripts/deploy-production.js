#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { maskDiagnosticText } = require("../backend/lib/diagnostics");

const root = path.resolve(__dirname, "..");
const LIVE_SQLITE_SIDE_FILES = new Set(["workspace.db-wal", "workspace.db-shm"]);

function printableCommand(command, args) {
  const displayCommand = command === process.execPath ? "node" : command;
  return [displayCommand, ...args].join(" ");
}

function run(command, args, options = {}) {
  console.log(`\n$ ${printableCommand(command, args)}`);
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    ...options,
  });
  if (result.error) {
    console.error(`Command failed: ${printableCommand(command, args)} (${maskDiagnosticText(result.error.message)})`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status || 1);
}

function output(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf-8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

function hasWorkspaceData(workspaceDir = path.join(root, "data", "workspace")) {
  if (!fs.existsSync(workspaceDir)) return false;
  return fs.readdirSync(workspaceDir, { withFileTypes: true }).some((entry) => {
    if (entry.name.startsWith(".")) return false;
    const full = path.join(workspaceDir, entry.name);
    try {
      if (entry.isDirectory()) return hasWorkspaceData(full);
      if (!entry.isFile()) return false;
      return !LIVE_SQLITE_SIDE_FILES.has(entry.name);
    } catch {
      return false;
    }
  });
}

function main() {
  const version = process.env.APP_VERSION || output("git", ["rev-parse", "--short", "HEAD"]) || "local";
  process.env.APP_VERSION = version;

  run(process.execPath, [path.join("scripts", "prepare-production-dirs.js")]);
  run(process.execPath, [path.join("scripts", "check-production-env.js")]);
  run(process.execPath, [path.join("scripts", "doctor-production.js")]);
  if (hasWorkspaceData()) {
    run(process.execPath, [path.join("scripts", "backup-production.js")]);
  } else {
    console.log("\n未发现现有 data/workspace 数据；按首部署处理，跳过预部署备份。");
  }
  run("docker", ["compose", "--env-file", ".env", "config", "--quiet"]);
  run("docker", ["compose", "build"]);
  run("docker", ["compose", "up", "-d"]);
  run(process.execPath, [path.join("scripts", "smoke-production.js")]);

  const releaseDir = path.join(root, "data", "releases");
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.writeFileSync(
    path.join(releaseDir, "current.json"),
    JSON.stringify(
      {
        version,
        deployedAt: new Date().toISOString(),
        commit: output("git", ["rev-parse", "HEAD"]) || "",
      },
      null,
      2
    ) + "\n"
  );

  console.log(`\nDeployment completed: ${version}`);
}

if (require.main === module) {
  main();
}

module.exports = { hasWorkspaceData };
