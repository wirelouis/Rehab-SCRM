#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");

function run(command, args, options = {}) {
  console.log(`\n$ ${[command, ...args].join(" ")}`);
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    ...options,
  });
  if (result.status !== 0) process.exit(result.status || 1);
}

function output(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf-8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

const version = process.env.APP_VERSION || output("git", ["rev-parse", "--short", "HEAD"]) || "local";
process.env.APP_VERSION = version;

run(process.execPath, [path.join("scripts", "prepare-production-dirs.js")]);
run(process.execPath, [path.join("scripts", "check-production-env.js")]);
run(process.execPath, [path.join("scripts", "doctor-production.js")]);
run(process.execPath, [path.join("scripts", "backup-production.js")]);
run("docker", ["compose", "--env-file", ".env", "config"]);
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
