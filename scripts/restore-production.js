#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");

function restoreError(message) {
  return new Error(message);
}

function fail(message) {
  console.error(`恢复失败：${message}`);
  process.exit(1);
}

function timestampForPath(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
}

function normalizedArchiveEntry(entry) {
  return String(entry || "")
    .replace(/\\/g, "/")
    .trim()
    .replace(/\/+$/, "");
}

function validateEntry(entry) {
  const normalized = normalizedArchiveEntry(entry);
  if (!normalized) return "";
  if (normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized)) {
    throw restoreError(`备份包包含非法绝对路径：${entry}`);
  }
  if (normalized.split("/").includes("..")) {
    throw restoreError(`备份包包含非法上级路径：${entry}`);
  }
  const rootDir = normalized.split("/")[0];
  if (!["workspace", "snapshots"].includes(rootDir)) {
    throw restoreError(`备份包包含非预期路径：${entry}`);
  }
  return normalized;
}

function validateArchiveEntries(entries) {
  const normalized = entries.map(validateEntry).filter(Boolean);
  if (normalized.length === 0) throw restoreError("备份包为空。");
  return normalized;
}

function tar(args) {
  const result = spawnSync("tar", args, {
    cwd: root,
    encoding: "utf-8",
  });
  if (result.status !== 0) {
    throw restoreError(`系统 tar 命令执行失败。请确认服务器安装了 tar。\n${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout;
}

function validateArchive(archive) {
  const listing = tar(["-tzf", archive]);
  return validateArchiveEntries(listing.split(/\r?\n/).filter(Boolean));
}

function loadBetterSqlite() {
  try {
    return require("../backend/node_modules/better-sqlite3");
  } catch {
    try {
      return require("better-sqlite3");
    } catch {
      return null;
    }
  }
}

function assertDataRootChild(file) {
  const relative = path.relative(dataRoot, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw restoreError(`SQLite 校验路径必须位于 data 目录内：${file}`);
  }
  return relative.replace(/\\/g, "/");
}

function dockerIntegrityCheck(dbFile) {
  const relativeDbFile = assertDataRootChild(dbFile);
  const mountedDbFile = `/restore-data/${relativeDbFile}`;
  const code = `
    const Database = require("better-sqlite3");
    const db = new Database(${JSON.stringify(mountedDbFile)}, { readonly: true, fileMustExist: true });
    try {
      const rows = db.prepare("PRAGMA integrity_check").all();
      const ok = rows.length === 1 && Object.values(rows[0])[0] === "ok";
      if (!ok) {
        console.error(JSON.stringify(rows));
        process.exit(2);
      }
    } finally {
      db.close();
    }
  `;
  const result = spawnSync(
    "docker",
    [
      "compose",
      "run",
      "--rm",
      "--no-deps",
      "--build",
      "--entrypoint",
      "node",
      "--volume",
      `${dataRoot}:/restore-data:ro`,
      "backend",
      "-e",
      code,
    ],
    {
      cwd: root,
      encoding: "utf-8",
    }
  );
  if (result.status !== 0) {
    throw restoreError(
      `SQLite integrity_check 未通过，且宿主机未安装 backend 依赖时需要 Docker 完成校验。\n${(
        result.stderr ||
        result.stdout ||
        ""
      ).trim()}`
    );
  }
  return { checked: true, engine: "docker" };
}

function checkSqliteIntegrity(dbFile, options = {}) {
  if (!fs.existsSync(dbFile)) return { checked: false, reason: "missing" };
  const Database = loadBetterSqlite();
  if (!Database) {
    if (options.dockerFallback === false) {
      throw restoreError("无法加载 better-sqlite3，不能执行 SQLite integrity_check。");
    }
    return dockerIntegrityCheck(dbFile);
  }
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    const rows = db.prepare("PRAGMA integrity_check").all();
    const ok = rows.length === 1 && Object.values(rows[0])[0] === "ok";
    if (!ok) throw restoreError(`SQLite integrity_check 未通过：${JSON.stringify(rows)}`);
    return { checked: true, engine: "host" };
  } finally {
    db.close();
  }
}

function copyExistingToSafety(safetyDir) {
  const existingSources = ["workspace", "snapshots"].filter((dir) => fs.existsSync(path.join(dataRoot, dir)));
  for (const dir of existingSources) {
    fs.cpSync(path.join(dataRoot, dir), path.join(safetyDir, dir), { recursive: true, force: true });
  }
  return existingSources;
}

function replaceDataFromStaging(stagingDir) {
  for (const dir of ["workspace", "snapshots"]) {
    fs.rmSync(path.join(dataRoot, dir), { recursive: true, force: true });
    const restoredDir = path.join(stagingDir, dir);
    if (fs.existsSync(restoredDir)) {
      fs.cpSync(restoredDir, path.join(dataRoot, dir), { recursive: true, force: true });
    }
  }
}

function main() {
  const args = process.argv.slice(2);
  const confirmed = args.includes("--confirm");
  const archiveArg = args.find((arg) => !arg.startsWith("--"));
  const archive = archiveArg ? path.resolve(root, archiveArg) : "";
  const timestamp = timestampForPath();
  const safetyDir = path.join(dataRoot, `pre-restore-${timestamp}`);
  const stagingDir = path.join(dataRoot, `.restore-staging-${timestamp}-${process.pid}`);

  if (!archive) {
    fail("请提供备份文件路径，例如 npm run restore:prod -- data/backups/rehab-scrm-20260605-120000.tar.gz --confirm");
  }

  if (!confirmed) {
    fail("恢复会覆盖 data/workspace 和 data/snapshots。请确认已停服务并追加 --confirm。");
  }

  if (!fs.existsSync(archive)) {
    fail(`备份文件不存在：${archive}`);
  }

  let existingSources = [];
  try {
    fs.mkdirSync(dataRoot, { recursive: true });
    fs.mkdirSync(safetyDir, { recursive: true });
    fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.mkdirSync(stagingDir, { recursive: true });

    validateArchive(archive);
    tar(["-xzf", archive, "-C", stagingDir]);
    checkSqliteIntegrity(path.join(stagingDir, "workspace", "workspace.db"));

    existingSources = copyExistingToSafety(safetyDir);
    replaceDataFromStaging(stagingDir);
  } catch (err) {
    fail(err.message);
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  console.log("恢复完成。");
  console.log(`使用备份：${archive}`);
  if (existingSources.length > 0) {
    console.log(`恢复前数据已保存在：${safetyDir}`);
  } else {
    console.log("恢复前没有发现已有 workspace/snapshots 数据。");
  }
  console.log("下一步：启动服务后检查 backend 日志和登录流程。");
}

if (require.main === module) {
  main();
}

module.exports = {
  checkSqliteIntegrity,
  normalizedArchiveEntry,
  validateArchiveEntries,
  validateEntry,
};
