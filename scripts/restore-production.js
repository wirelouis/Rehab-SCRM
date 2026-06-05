#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");
const args = process.argv.slice(2);
const confirmed = args.includes("--confirm");
const archiveArg = args.find((arg) => !arg.startsWith("--"));
const archive = archiveArg ? path.resolve(root, archiveArg) : "";
const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
const safetyDir = path.join(dataRoot, `pre-restore-${timestamp}`);

function fail(message) {
  console.error(`恢复失败：${message}`);
  process.exit(1);
}

if (!archive) {
  fail("请提供备份文件路径，例如 npm run restore:prod -- data/backups/rehab-scrm-20260605-120000.tar.gz --confirm");
}

if (!confirmed) {
  fail("恢复会覆盖 data/workspace 和 data/snapshots。请确认已停服务并追加 --confirm。");
}

if (!fs.existsSync(archive)) {
  fail(`备份文件不存在：${archive}`);
}

fs.mkdirSync(dataRoot, { recursive: true });
fs.mkdirSync(safetyDir, { recursive: true });

const existingSources = ["workspace", "snapshots"].filter((dir) => fs.existsSync(path.join(dataRoot, dir)));
for (const dir of existingSources) {
  fs.cpSync(path.join(dataRoot, dir), path.join(safetyDir, dir), { recursive: true, force: true });
}

const tar = spawnSync("tar", ["-xzf", archive, "-C", dataRoot], {
  cwd: root,
  encoding: "utf-8",
});

if (tar.status !== 0) {
  fail(`系统 tar 命令执行失败。当前数据已保存在 ${safetyDir}。\n${(tar.stderr || tar.stdout).trim()}`);
}

console.log("恢复完成。");
console.log(`使用备份：${archive}`);
if (existingSources.length > 0) {
  console.log(`恢复前数据已保存在：${safetyDir}`);
} else {
  console.log("恢复前没有发现已有 workspace/snapshots 数据。");
}
console.log("下一步：启动服务后检查 backend 日志和登录流程。");
