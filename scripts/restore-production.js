#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { maskDiagnosticText } = require("../backend/lib/diagnostics");

const root = path.resolve(__dirname, "..");
const dataRoot = path.join(root, "data");
const envPath = path.join(root, ".env");

function restoreError(message) {
  return new Error(message);
}

function fail(message) {
  console.error(`恢复失败：${maskDiagnosticText(message)}`);
  process.exit(1);
}

function displayPath(file) {
  const relative = path.relative(root, file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative.replace(/\\/g, "/");
  return maskDiagnosticText(file);
}

function timestampForPath(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\..+/, "").replace("T", "-");
}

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

function configuredUser(env = { ...parseEnvFile(envPath), ...process.env }) {
  const uid = Number(env.APP_UID || 1000);
  const gid = Number(env.APP_GID || 1000);
  if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(gid) || gid <= 0) {
    throw restoreError("APP_UID 和 APP_GID 必须是大于 0 的整数，不能使用 root。");
  }
  return { uid, gid };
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
  if (!normalized.some((entry) => entry === "workspace" || entry.startsWith("workspace/"))) {
    throw restoreError("备份包缺少 workspace 数据，拒绝恢复。");
  }
  return normalized;
}

function validateArchiveListingTypes(lines) {
  for (const line of lines) {
    const trimmed = String(line || "").trim();
    if (!trimmed) continue;
    const type = trimmed[0];
    if (type === "-" || type === "d") continue;
    throw restoreError(`备份包包含不支持的 tar 条目类型：${type}`);
  }
}

function tar(args) {
  const result = spawnSync("tar", args, {
    cwd: root,
    encoding: "utf-8",
  });
  if (result.status !== 0) {
    throw restoreError(
      `系统 tar 命令执行失败。请确认服务器安装了 tar。\n${maskDiagnosticText((result.stderr || result.stdout).trim())}`
    );
  }
  return result.stdout;
}

function validateArchive(archive) {
  const listing = tar(["-tzf", archive]);
  const verboseListing = tar(["-tvzf", archive]);
  const entries = validateArchiveEntries(listing.split(/\r?\n/).filter(Boolean));
  validateArchiveListingTypes(verboseListing.split(/\r?\n/));
  return entries;
}

function assertStagingChild(stagingDir, file) {
  const relative = path.relative(stagingDir, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw restoreError(`恢复 staging 路径异常：${file}`);
  }
  return relative.replace(/\\/g, "/");
}

function validateExtractedTree(stagingDir, currentDir = stagingDir) {
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    const relative = assertStagingChild(stagingDir, fullPath);
    if (entry.isSymbolicLink()) {
      throw restoreError(`备份包包含不支持的符号链接：${relative}`);
    }
    const stat = fs.lstatSync(fullPath);
    if (stat.isSymbolicLink()) {
      throw restoreError(`备份包包含不支持的符号链接：${relative}`);
    }
    if (stat.isDirectory()) {
      validateExtractedTree(stagingDir, fullPath);
      continue;
    }
    if (!stat.isFile()) {
      throw restoreError(`备份包包含不支持的特殊文件：${relative}`);
    }
    if (stat.nlink > 1) {
      throw restoreError(`备份包包含不支持的硬链接：${relative}`);
    }
  }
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
      `SQLite integrity_check 未通过，且宿主机未安装 backend 依赖时需要 Docker 完成校验。\n${maskDiagnosticText(
        result.stderr || result.stdout || ""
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
    if (!ok) throw restoreError(`SQLite integrity_check 未通过：${maskDiagnosticText(JSON.stringify(rows))}`);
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

function replaceDataFromStaging(stagingDir, targetRoot = dataRoot) {
  for (const dir of ["workspace", "snapshots"]) {
    fs.rmSync(path.join(targetRoot, dir), { recursive: true, force: true });
    const restoredDir = path.join(stagingDir, dir);
    if (fs.existsSync(restoredDir)) {
      fs.cpSync(restoredDir, path.join(targetRoot, dir), { recursive: true, force: true });
    } else {
      fs.mkdirSync(path.join(targetRoot, dir), { recursive: true });
    }
  }
}

function rollbackFromSafety(safetyDir, existingSources, targetRoot = dataRoot) {
  for (const dir of ["workspace", "snapshots"]) {
    fs.rmSync(path.join(targetRoot, dir), { recursive: true, force: true });
  }
  for (const dir of existingSources) {
    const safeCopy = path.join(safetyDir, dir);
    if (fs.existsSync(safeCopy)) {
      fs.cpSync(safeCopy, path.join(targetRoot, dir), { recursive: true, force: true });
    }
  }
}

function chownTree(target, uid, gid) {
  const stat = fs.lstatSync(target);
  if (stat.isSymbolicLink()) throw restoreError(`恢复后路径包含符号链接：${displayPath(target)}`);
  fs.chownSync(target, uid, gid);
  if (!stat.isDirectory()) return;
  for (const entry of fs.readdirSync(target)) {
    chownTree(path.join(target, entry), uid, gid);
  }
}

function applyRestoredOwnership(targets, env) {
  if (process.platform === "win32") return { applied: false, reason: "win32" };
  if (typeof process.getuid !== "function" || process.getuid() !== 0) {
    return { applied: false, reason: "not_root" };
  }
  const { uid, gid } = configuredUser(env);
  for (const target of targets) {
    if (fs.existsSync(target)) chownTree(target, uid, gid);
  }
  return { applied: true, uid, gid };
}

function main() {
  const args = process.argv.slice(2);
  const confirmed = args.includes("--confirm");
  const archiveArg = args.find((arg) => !arg.startsWith("--"));
  const archive = archiveArg ? path.resolve(root, archiveArg) : "";
  const timestamp = timestampForPath();
  const safetyDir = path.join(dataRoot, `pre-restore-${timestamp}`);
  const stagingDir = path.join(dataRoot, `.restore-staging-${timestamp}-${process.pid}`);
  let ownershipResult = { applied: false, reason: "" };
  let replacementStarted = false;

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
    validateExtractedTree(stagingDir);
    checkSqliteIntegrity(path.join(stagingDir, "workspace", "workspace.db"));

    existingSources = copyExistingToSafety(safetyDir);
    replacementStarted = true;
    replaceDataFromStaging(stagingDir);
    ownershipResult = applyRestoredOwnership([path.join(dataRoot, "workspace"), path.join(dataRoot, "snapshots")]);
  } catch (err) {
    let rollbackMessage = "";
    if (replacementStarted) {
      try {
        rollbackFromSafety(safetyDir, existingSources);
        rollbackMessage = "已尝试从恢复前安全副本回滚当前数据目录。";
      } catch (rollbackErr) {
        rollbackMessage = `自动回滚失败，请人工检查 ${displayPath(safetyDir)}：${rollbackErr.message}`;
      }
    }
    fail([err.message, rollbackMessage].filter(Boolean).join(" "));
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  console.log("恢复完成。");
  console.log(`使用备份：${displayPath(archive)}`);
  if (existingSources.length > 0) {
    console.log(`恢复前数据已保存在：${displayPath(safetyDir)}`);
  } else {
    console.log("恢复前没有发现已有 workspace/snapshots 数据。");
  }
  if (ownershipResult.applied) {
    console.log(`已按 APP_UID/APP_GID 调整恢复数据归属：${ownershipResult.uid}:${ownershipResult.gid}`);
  } else if (ownershipResult.reason === "not_root") {
    console.log("当前不是 root，未调整恢复数据归属；如容器无法写入，请运行 npm run prepare:prod 检查权限。");
  }
  console.log("下一步：启动服务后检查 backend 日志和登录流程。");
}

if (require.main === module) {
  main();
}

module.exports = {
  checkSqliteIntegrity,
  applyRestoredOwnership,
  normalizedArchiveEntry,
  validateArchiveEntries,
  validateArchiveListingTypes,
  validateExtractedTree,
  validateEntry,
  replaceDataFromStaging,
  rollbackFromSafety,
};
