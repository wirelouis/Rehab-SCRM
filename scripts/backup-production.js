#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");
const backupDir = path.join(dataRoot, "backups");
const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
const archive = path.join(backupDir, `rehab-scrm-${timestamp}.tar.gz`);

function fail(message) {
  console.error(`备份失败：${message}`);
  process.exit(1);
}

function hasEntries(dir) {
  try {
    return fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

fs.mkdirSync(backupDir, { recursive: true });

const existingSources = ["workspace", "snapshots"].filter((dir) => fs.existsSync(path.join(dataRoot, dir)));
const sources = existingSources.filter((dir) => hasEntries(path.join(dataRoot, dir)));
if (sources.length === 0) {
  fail("没有找到可备份的数据文件。请确认生产服务已经初始化，并且 data/workspace 或 data/snapshots 中已有内容。");
}

const tar = spawnSync("tar", ["-czf", archive, "-C", dataRoot, ...sources], {
  cwd: root,
  encoding: "utf-8",
});

if (tar.status !== 0) {
  fail(`系统 tar 命令执行失败。请确认服务器安装了 tar。\n${(tar.stderr || tar.stdout).trim()}`);
}

console.log("备份完成。");
console.log(`文件：${archive}`);
console.log(`包含：${sources.map((item) => `data/${item}`).join("、")}`);
console.log("请把重要备份同步到服务器以外的位置，例如云存储或机构自己的备份盘。");
