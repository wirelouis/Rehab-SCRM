const fs = require("fs");
const path = require("path");
const { getDb } = require("./db");
const migrations = require("./migrations");
const { buildDataQualityStatus } = require("./dataQuality");
const audit = require("./audit");
const { maskDiagnosticText, readTailLines } = require("./diagnostics");

const MiB = 1024 * 1024;
const LOW_DISK_MIB = 2048;
const CRITICAL_DISK_MIB = 500;

function dataDir() {
  return process.env.DATA_DIR || path.join(__dirname, "..", "data");
}

function readJsonFile(file) {
  if (!fs.existsSync(file)) return { present: false, value: null, error: "" };
  try {
    return { present: true, value: JSON.parse(fs.readFileSync(file, "utf-8")), error: "" };
  } catch (err) {
    return { present: true, value: null, error: maskPII(err.message).slice(0, 180) };
  }
}

function safeDateMs(value) {
  const ms = Date.parse(value || "");
  return Number.isFinite(ms) ? ms : 0;
}

function positiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function shortCommit(value) {
  return value ? maskPII(String(value)).slice(0, 12) : "";
}

function maskPII(value) {
  return maskDiagnosticText(value);
}

function severityRank(value) {
  return { info: 0, warning: 1, critical: 2 }[value] ?? 0;
}

function addRecommendation(recommendations, severity, message) {
  const cleanMessage = maskPII(message).replace(/\s+/g, " ").trim().slice(0, 240);
  if (!cleanMessage) return;
  const existing = recommendations.find((item) => item.message === cleanMessage);
  if (existing) {
    if (severityRank(severity) > severityRank(existing.severity)) existing.severity = severity;
    return;
  }
  recommendations.push({ severity, message: cleanMessage });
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
      quickCheckResult: maskPII(quickCheckResult),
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
      quickCheckResult: maskPII(err.message).slice(0, 180),
      migrations: { appliedCount: 0, lastAppliedAt: "" },
    };
  }
}

function backupStatus(recommendations, nowMs = Date.now()) {
  const maxAgeHours = positiveNumber(process.env.BACKUP_MAX_AGE_HOURS || 48, 48);
  const statusFile = path.join(dataDir(), "backups", ".backup-status.json");
  const statusJson = readJsonFile(statusFile);
  if (!statusJson.present) {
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
  if (!statusJson.value) {
    addRecommendation(recommendations, "critical", "备份状态文件不是有效 JSON，无法判断最近备份是否可用。");
    return {
      ok: false,
      status: "invalid",
      statusFilePresent: true,
      lastAttemptAt: "",
      lastSuccessAt: "",
      lastFailureAt: "",
      ageHours: null,
      maxAgeHours,
      archiveFile: "",
      sqliteBackupUsed: false,
      error: statusJson.error,
    };
  }

  const status = statusJson.value;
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
  const releaseJson = readJsonFile(path.join(dataDir(), "releases", "current.json"));
  if (!releaseJson.present) {
    addRecommendation(recommendations, "info", "尚未发现 release 记录；执行 deploy:prod 后会写入 current.json。");
    return { ok: false, present: false, status: "missing", version: "", deployedAt: "", commit: "" };
  }
  if (!releaseJson.value) {
    addRecommendation(recommendations, "warning", "release 记录不是有效 JSON，请检查 data/releases/current.json。");
    return {
      ok: false,
      present: true,
      status: "invalid",
      version: "",
      deployedAt: "",
      commit: "",
      error: releaseJson.error,
    };
  }
  const release = releaseJson.value;
  return {
    ok: true,
    present: true,
    status: "healthy",
    version: maskPII(release.version || "").slice(0, 120),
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
    return {
      ok: false,
      status: "unavailable",
      freeMiB: null,
      totalMiB: null,
      usedPct: null,
      error: maskPII(err.message).slice(0, 180),
    };
  }
}

function parseLogTimestamp(line) {
  const match = String(line).match(/^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})]/);
  return match ? match[1].replace(" ", "T") + ".000Z" : "";
}

function logStatus(recommendations) {
  const logDir = process.env.LOG_DIR || path.join(dataDir(), "logs");
  try {
    if (!fs.existsSync(logDir)) {
      return { ok: true, logDirPresent: false, errorCount: 0, latestErrorAt: "", recentErrors: [] };
    }
    const files = fs
      .readdirSync(logDir)
      .filter((file) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(file))
      .sort()
      .slice(-3);
    const errorLines = files.flatMap((file) =>
      readTailLines(path.join(logDir, file)).filter((line) => /\bERROR\b/i.test(line))
    );
    const recentErrors = errorLines.slice(-5).map((line) => ({
      timestamp: parseLogTimestamp(line),
      summary: maskPII(line.replace(/^\[[^\]]+]\s*ERROR\s*/i, "")).slice(0, 180),
    }));
    if (errorLines.length > 0) {
      addRecommendation(
        recommendations,
        "warning",
        `最近后端日志尾部发现 ${errorLines.length} 条 ERROR，请查看脱敏摘要并结合服务日志排查。`
      );
    }
    return {
      ok: errorLines.length === 0,
      logDirPresent: true,
      errorCount: errorLines.length,
      latestErrorAt: recentErrors.at(-1)?.timestamp || "",
      recentErrors,
    };
  } catch (err) {
    addRecommendation(recommendations, "warning", "无法读取后端错误日志，请检查 data/logs 权限和挂载。");
    return {
      ok: false,
      logDirPresent: fs.existsSync(logDir),
      errorCount: 0,
      latestErrorAt: "",
      recentErrors: [],
      error: maskPII(err.message).slice(0, 180),
    };
  }
}

function auditStatus(recommendations) {
  try {
    const status = audit.summarize();
    if (status.malformedCount > 0) {
      addRecommendation(
        recommendations,
        "warning",
        `审计日志包含 ${status.malformedCount} 行无法解析，请检查写入完整性或备份恢复记录。`
      );
    }
    return status;
  } catch (err) {
    addRecommendation(recommendations, "warning", "无法读取审计日志，请检查 data/workspace/audit.log 权限。");
    return {
      ok: false,
      present: false,
      total: 0,
      malformedCount: 0,
      latestAt: "",
      recentFailureCount: 0,
      byResult: {},
      topActions: [],
      error: maskPII(err.message).slice(0, 180),
    };
  }
}

function hiddenAuditStatus() {
  return {
    ok: true,
    present: false,
    hidden: true,
    total: 0,
    malformedCount: 0,
    latestAt: "",
    recentFailureCount: 0,
    byResult: {},
    topActions: [],
  };
}

function isPlaceholder(value) {
  return /your-domain\.com|your-clinic\.com|example\.com|replace-with/i.test(value || "");
}

function parseOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw || isPlaceholder(raw)) return null;
  try {
    const url = new URL(raw);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function isLocalOrigin(origin) {
  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

function splitOrigins(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function securityStatus(recommendations) {
  const nodeEnvProduction = process.env.NODE_ENV === "production";
  const encryptionKeyValid = /^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY || "");
  const sessionTtlHours = Number(process.env.SESSION_TTL_HOURS || 24);
  const rememberSessionTtlDays = Number(process.env.REMEMBER_SESSION_TTL_DAYS || 30);
  const logLevel = (process.env.LOG_LEVEL || "info").trim().toLowerCase();
  const logRetentionDays = Number(process.env.LOG_RETENTION_DAYS || 30);
  const backupMaxAgeHours = Number(process.env.BACKUP_MAX_AGE_HOURS || 48);
  const appBindAddress = (process.env.APP_BIND_ADDRESS || "127.0.0.1").trim();
  const appBindAddressValid = appBindAddress === "127.0.0.1" || appBindAddress === "0.0.0.0";
  const directBind = appBindAddress === "0.0.0.0";
  const directBindAllowed = (process.env.ALLOW_DIRECT_PUBLIC_BIND || "0").trim() === "1";
  const publicOrigin = parseOrigin(process.env.PUBLIC_ORIGIN);
  const corsOrigins = splitOrigins(process.env.CORS_ORIGINS);
  const parsedCorsOrigins = corsOrigins.map(parseOrigin).filter(Boolean);
  const checks = {
    nodeEnvProduction,
    encryptionKeyValid: nodeEnvProduction ? encryptionKeyValid : true,
    sessionTtlValid: Number.isFinite(sessionTtlHours) && sessionTtlHours > 0,
    rememberSessionTtlDaysValid: Number.isFinite(rememberSessionTtlDays) && rememberSessionTtlDays > 0,
    appBindAddressValid,
    directPublicBindProtected: !directBind || directBindAllowed,
    logToFile: process.env.LOG_TO_FILE === "1",
    logLevelValid: ["debug", "info", "warn", "error"].includes(logLevel),
    logRetentionDaysValid: Number.isFinite(logRetentionDays) && logRetentionDays > 0,
    backupMaxAgeHoursValid: Number.isFinite(backupMaxAgeHours) && backupMaxAgeHours > 0,
    publicOriginConfigured: Boolean((process.env.PUBLIC_ORIGIN || "").trim()),
    publicOriginValid: Boolean(publicOrigin),
    publicOriginHttpsOrLocal: !publicOrigin || publicOrigin.startsWith("https://") || isLocalOrigin(publicOrigin),
    corsConfigured: corsOrigins.length > 0,
    corsOriginsValid: corsOrigins.length > 0 && parsedCorsOrigins.length === corsOrigins.length,
    corsIncludesPublicOrigin: !publicOrigin || parsedCorsOrigins.includes(publicOrigin),
  };
  if (!checks.nodeEnvProduction)
    addRecommendation(recommendations, "info", "当前不是 NODE_ENV=production，仅适合调试或测试。");
  if (!checks.encryptionKeyValid)
    addRecommendation(recommendations, "critical", "生产环境 ENCRYPTION_KEY 不符合要求。");
  if (!checks.sessionTtlValid)
    addRecommendation(recommendations, "critical", "SESSION_TTL_HOURS 必须是大于 0 的数字。");
  if (!checks.rememberSessionTtlDaysValid)
    addRecommendation(recommendations, "critical", "REMEMBER_SESSION_TTL_DAYS 必须是大于 0 的数字。");
  if (!checks.appBindAddressValid)
    addRecommendation(recommendations, "warning", "APP_BIND_ADDRESS 只支持 127.0.0.1 或 0.0.0.0。");
  if (!checks.directPublicBindProtected)
    addRecommendation(recommendations, "warning", "应用正在绑定 0.0.0.0，请确认防火墙和外层反代策略。");
  if (!checks.logToFile) addRecommendation(recommendations, "warning", "生产环境 LOG_TO_FILE 必须显式设置为 1。");
  if (!checks.logLevelValid)
    addRecommendation(recommendations, "warning", "LOG_LEVEL 必须是 debug、info、warn 或 error。");
  if (!checks.logRetentionDaysValid)
    addRecommendation(recommendations, "warning", "LOG_RETENTION_DAYS 必须是大于 0 的数字。");
  if (!checks.backupMaxAgeHoursValid)
    addRecommendation(recommendations, "warning", "BACKUP_MAX_AGE_HOURS 必须是大于 0 的数字。");
  if (!checks.publicOriginConfigured) addRecommendation(recommendations, "warning", "PUBLIC_ORIGIN 未配置。");
  else if (!checks.publicOriginValid)
    addRecommendation(recommendations, "critical", "PUBLIC_ORIGIN 不是有效 origin 或仍是占位值。");
  else if (!checks.publicOriginHttpsOrLocal)
    addRecommendation(recommendations, "warning", "正式生产建议 PUBLIC_ORIGIN 使用 HTTPS。");
  if (!checks.corsConfigured) addRecommendation(recommendations, "warning", "CORS_ORIGINS 未配置。");
  else if (!checks.corsOriginsValid)
    addRecommendation(recommendations, "critical", "CORS_ORIGINS 包含无效 origin 或占位值。");
  else if (!checks.corsIncludesPublicOrigin)
    addRecommendation(recommendations, "critical", "CORS_ORIGINS 必须包含 PUBLIC_ORIGIN。");
  return { ok: Object.values(checks).every(Boolean), checks };
}

function buildOpsStatus(options = {}) {
  const includeAudit = options.includeAudit !== false;
  const recommendations = [];
  let dataQuality;
  const payload = {
    ok: false,
    checkedAt: new Date().toISOString(),
    readiness: readiness(recommendations),
    database: null,
    backup: null,
    release: null,
    storage: null,
    logs: null,
    audit: null,
    security: null,
    dataQuality: null,
    recommendations,
  };
  payload.database = databaseStatus(recommendations);
  payload.backup = backupStatus(recommendations);
  payload.release = releaseStatus(recommendations);
  payload.storage = storageStatus(recommendations);
  payload.logs = logStatus(recommendations);
  payload.audit = includeAudit ? auditStatus(recommendations) : hiddenAuditStatus();
  payload.security = securityStatus(recommendations);
  try {
    dataQuality = buildDataQualityStatus(getDb(), {
      dataDir: dataDir(),
      logDir: process.env.LOG_DIR || path.join(dataDir(), "logs"),
      auditFile: path.join(dataDir(), "audit.log"),
    });
  } catch (err) {
    dataQuality = buildDataQualityStatus(null);
    dataQuality.checks[0].summary = `数据质量检查失败：${maskPII(err.message).slice(0, 180)}`;
  }
  payload.dataQuality = dataQuality;
  for (const check of dataQuality.checks || []) {
    if (check.status === "healthy") continue;
    addRecommendation(recommendations, check.severity || "warning", check.recommendation || check.summary);
  }
  payload.recommendations.sort((left, right) => severityRank(right.severity) - severityRank(left.severity));
  const releaseForOverall = payload.release?.status === "missing" ? null : payload.release;
  payload.ok = [
    payload.readiness,
    payload.database,
    payload.backup,
    releaseForOverall,
    payload.storage,
    payload.logs,
    includeAudit ? payload.audit : null,
    payload.security,
    payload.dataQuality,
  ].every((section) => !section || section.ok);
  return payload;
}

module.exports = {
  buildOpsStatus,
  maskPII,
  backupStatus,
  releaseStatus,
  logStatus,
  auditStatus,
  hiddenAuditStatus,
  securityStatus,
};
