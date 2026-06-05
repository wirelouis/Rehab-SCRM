const fs = require("fs");
const path = require("path");
const { getDb } = require("./db");
const migrations = require("./migrations");

const MiB = 1024 * 1024;
const LOW_DISK_MIB = 2048;
const CRITICAL_DISK_MIB = 500;

function dataDir() {
  return process.env.DATA_DIR || path.join(__dirname, "..", "data");
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8"));
  } catch {
    return null;
  }
}

function safeDateMs(value) {
  const ms = Date.parse(value || "");
  return Number.isFinite(ms) ? ms : 0;
}

function shortCommit(value) {
  return value ? String(value).slice(0, 12) : "";
}

function maskPII(value) {
  return String(value || "")
    .replace(/(\d{3})\d{4}(\d{4})/g, "$1****$2")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]");
}

function severityRank(value) {
  return { info: 0, warning: 1, critical: 2 }[value] ?? 0;
}

function addRecommendation(recommendations, severity, message) {
  recommendations.push({ severity, message });
}

function readiness(recommendations) {
  const checks = {
    database: false,
    initialized: false,
    encryptionKey: process.env.NODE_ENV !== "production" || /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY || ""),
  };
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    checks.database = true;
    const users = db.prepare("SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL").get();
    checks.initialized = Number(users.count || 0) > 0;
  } catch {
    checks.database = false;
  }
  if (!checks.database)
    addRecommendation(recommendations, "critical", "数据库不可读，请检查 backend 日志和 data/workspace 权限。");
  if (!checks.initialized) addRecommendation(recommendations, "critical", "系统尚未完成首次管理员初始化。");
  if (!checks.encryptionKey)
    addRecommendation(recommendations, "critical", "生产环境 ENCRYPTION_KEY 未配置为 64 位 hex。");
  return { ok: Object.values(checks).every(Boolean), checks };
}

function databaseStatus(recommendations) {
  try {
    const db = getDb();
    const rows = db.prepare("PRAGMA quick_check").all();
    const quickCheckResult = rows.map((row) => Object.values(row)[0]).join("; ");
    const quickCheck = rows.length === 1 && Object.values(rows[0])[0] === "ok";
    const applied = migrations.listMigrations();
    if (!quickCheck)
      addRecommendation(recommendations, "critical", "SQLite quick_check 未通过，请立即备份并排查数据文件。");
    return {
      ok: quickCheck,
      readable: true,
      quickCheck,
      quickCheckResult,
      migrations: {
        appliedCount: applied.length,
        lastAppliedAt: applied.at(-1)?.applied_at || "",
      },
    };
  } catch (err) {
    addRecommendation(recommendations, "critical", "数据库状态检查失败。");
    return {
      ok: false,
      readable: false,
      quickCheck: false,
      quickCheckResult: err.message,
      migrations: { appliedCount: 0, lastAppliedAt: "" },
    };
  }
}

function backupStatus(recommendations, nowMs = Date.now()) {
  const maxAgeHours = Number(process.env.BACKUP_MAX_AGE_HOURS || 48);
  const statusFile = path.join(dataDir(), "backups", ".backup-status.json");
  const status = readJson(statusFile);
  if (!status) {
    addRecommendation(recommendations, "warning", "尚未发现备份状态，请确认 backup 服务或手动备份已成功运行。");
    return {
      ok: false,
      status: "missing",
      statusFilePresent: false,
      lastAttemptAt: "",
      lastSuccessAt: "",
      lastFailureAt: "",
      ageHours: null,
      maxAgeHours,
      archiveFile: "",
      sqliteBackupUsed: false,
      error: "",
    };
  }

  const successMs = safeDateMs(status.lastSuccessAt);
  const failureMs = safeDateMs(status.lastFailureAt);
  const ageHours = successMs ? (nowMs - successMs) / 3_600_000 : null;
  let state = "healthy";
  if (!successMs) state = "no_success";
  else if (failureMs > successMs) state = "failed";
  else if (Number.isFinite(maxAgeHours) && maxAgeHours > 0 && ageHours > maxAgeHours) state = "stale";

  if (state === "no_success") addRecommendation(recommendations, "critical", "尚无成功备份记录。");
  if (state === "failed") addRecommendation(recommendations, "critical", "最近一次备份失败，请检查 backup 服务日志。");
  if (state === "stale") addRecommendation(recommendations, "warning", "最近成功备份已超过 BACKUP_MAX_AGE_HOURS。");

  return {
    ok: state === "healthy",
    status: state,
    statusFilePresent: true,
    lastAttemptAt: status.lastAttemptAt || "",
    lastSuccessAt: status.lastSuccessAt || "",
    lastFailureAt: status.lastFailureAt || "",
    ageHours: ageHours === null ? null : Number(ageHours.toFixed(1)),
    maxAgeHours,
    archiveFile: status.archive ? path.basename(status.archive) : "",
    sqliteBackupUsed: Boolean(status.sqliteBackupUsed),
    error: status.error ? maskPII(status.error).slice(0, 180) : "",
  };
}

function releaseStatus(recommendations) {
  const release = readJson(path.join(dataDir(), "releases", "current.json"));
  if (!release) {
    addRecommendation(recommendations, "info", "尚未发现 release 记录；执行 deploy:prod 后会写入 current.json。");
    return { ok: false, present: false, version: "", deployedAt: "", commit: "" };
  }
  return {
    ok: true,
    present: true,
    version: release.version || "",
    deployedAt: release.deployedAt || "",
    commit: shortCommit(release.commit),
  };
}

function storageStatus(recommendations) {
  try {
    const stats = fs.statfsSync(dataDir());
    const freeMiB = Math.round((stats.bavail * stats.bsize) / MiB);
    const totalMiB = Math.round((stats.blocks * stats.bsize) / MiB);
    const usedPct = totalMiB > 0 ? Math.round(((totalMiB - freeMiB) / totalMiB) * 100) : 0;
    const status = freeMiB < CRITICAL_DISK_MIB ? "critical" : freeMiB < LOW_DISK_MIB ? "warning" : "healthy";
    if (status === "critical") addRecommendation(recommendations, "critical", "data 所在磁盘剩余空间低于 500 MiB。");
    if (status === "warning") addRecommendation(recommendations, "warning", "data 所在磁盘剩余空间低于 2 GiB。");
    return { ok: status !== "critical", status, freeMiB, totalMiB, usedPct };
  } catch (err) {
    addRecommendation(recommendations, "warning", "无法读取 data 磁盘空间。");
    return { ok: false, status: "unavailable", freeMiB: null, totalMiB: null, usedPct: null, error: err.message };
  }
}

function parseLogTimestamp(line) {
  const match = String(line).match(/^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})]/);
  return match ? match[1].replace(" ", "T") + ".000Z" : "";
}

function logStatus() {
  const logDir = process.env.LOG_DIR || path.join(dataDir(), "logs");
  if (!fs.existsSync(logDir)) {
    return { ok: true, logDirPresent: false, errorCount: 0, latestErrorAt: "", recentErrors: [] };
  }
  const files = fs
    .readdirSync(logDir)
    .filter((file) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(file))
    .sort()
    .slice(-3);
  const errorLines = files.flatMap((file) =>
    fs
      .readFileSync(path.join(logDir, file), "utf-8")
      .split(/\r?\n/)
      .filter((line) => /\bERROR\b/i.test(line))
  );
  const recentErrors = errorLines.slice(-5).map((line) => ({
    timestamp: parseLogTimestamp(line),
    summary: maskPII(line.replace(/^\[[^\]]+]\s*ERROR\s*/i, "")).slice(0, 180),
  }));
  return {
    ok: true,
    logDirPresent: true,
    errorCount: errorLines.length,
    latestErrorAt: recentErrors.at(-1)?.timestamp || "",
    recentErrors,
  };
}

function securityStatus(recommendations) {
  const nodeEnvProduction = process.env.NODE_ENV === "production";
  const encryptionKeyValid = /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY || "");
  const sessionTtlHours = Number(process.env.SESSION_TTL_HOURS || 24);
  const directBind = (process.env.APP_BIND_ADDRESS || "127.0.0.1").trim() === "0.0.0.0";
  const directBindAllowed = (process.env.ALLOW_DIRECT_PUBLIC_BIND || "0").trim() === "1";
  const checks = {
    nodeEnvProduction,
    encryptionKeyValid: nodeEnvProduction ? encryptionKeyValid : true,
    sessionTtlValid: Number.isFinite(sessionTtlHours) && sessionTtlHours > 0,
    directPublicBindProtected: !directBind || directBindAllowed,
    logToFile: process.env.LOG_TO_FILE === "1" || nodeEnvProduction,
    corsConfigured: Boolean((process.env.CORS_ORIGINS || "").trim()),
    publicOriginConfigured: Boolean((process.env.PUBLIC_ORIGIN || "").trim()),
  };
  if (!checks.nodeEnvProduction)
    addRecommendation(recommendations, "info", "当前不是 NODE_ENV=production，仅适合调试或测试。");
  if (!checks.encryptionKeyValid)
    addRecommendation(recommendations, "critical", "生产环境 ENCRYPTION_KEY 不符合要求。");
  if (!checks.sessionTtlValid)
    addRecommendation(recommendations, "critical", "SESSION_TTL_HOURS 必须是大于 0 的数字。");
  if (!checks.directPublicBindProtected)
    addRecommendation(recommendations, "warning", "应用正在绑定 0.0.0.0，请确认防火墙和外层反代策略。");
  if (!checks.corsConfigured) addRecommendation(recommendations, "warning", "CORS_ORIGINS 未配置。");
  if (!checks.publicOriginConfigured) addRecommendation(recommendations, "warning", "PUBLIC_ORIGIN 未配置。");
  return { ok: Object.values(checks).every(Boolean), checks };
}

function buildOpsStatus() {
  const recommendations = [];
  const payload = {
    ok: false,
    checkedAt: new Date().toISOString(),
    readiness: readiness(recommendations),
    database: null,
    backup: null,
    release: null,
    storage: null,
    logs: null,
    security: null,
    recommendations,
  };
  payload.database = databaseStatus(recommendations);
  payload.backup = backupStatus(recommendations);
  payload.release = releaseStatus(recommendations);
  payload.storage = storageStatus(recommendations);
  payload.logs = logStatus();
  payload.security = securityStatus(recommendations);
  payload.recommendations.sort((left, right) => severityRank(right.severity) - severityRank(left.severity));
  payload.ok = [payload.readiness, payload.database, payload.backup, payload.storage, payload.security].every(
    (section) => section.ok
  );
  return payload;
}

module.exports = {
  buildOpsStatus,
  maskPII,
};
