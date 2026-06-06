#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { summarizeFile } = require("../backend/lib/audit");
const { buildDataQualityStatus, notCheckedDataQualityStatus } = require("../backend/lib/dataQuality");
const { maskDiagnosticText, readTailLines } = require("../backend/lib/diagnostics");

const root = path.resolve(__dirname, "..");
const dataRoot = path.resolve(process.env.STATUS_DATA_ROOT || path.join(root, "data"));
const workspaceDataRoot = path.join(dataRoot, "workspace");
const backupStatusFile = path.join(dataRoot, "backups", ".backup-status.json");
const releases = path.join(dataRoot, "releases", "current.json");
const auditLog = path.join(workspaceDataRoot, "audit.log");
const LOW_DISK_MIB = 2048;
const CRITICAL_DISK_MIB = 500;
const requestTimeoutMs = Number(process.env.STATUS_REQUEST_TIMEOUT_MS || 5_000);

function parseEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const rawLine of fs.readFileSync(file, "utf-8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("=");
    if (index < 0) continue;
    env[line.slice(0, index).trim()] = line
      .slice(index + 1)
      .trim()
      .replace(/^['"]|['"]$/g, "");
  }
  return env;
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf-8" });
  const output = result.status === 0 ? result.stdout.trim() : (result.stderr || result.stdout || "").trim();
  return maskPII(output);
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

function backupStatusSummary(env, nowMs = Date.now()) {
  const maxAgeHours = positiveNumber(env.BACKUP_MAX_AGE_HOURS || 48, 48);
  const statusJson = readJsonFile(backupStatusFile);
  if (!statusJson.present) {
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

function releaseStatusSummary() {
  const releaseJson = readJsonFile(releases);
  if (!releaseJson.present)
    return { ok: false, present: false, status: "missing", version: "", deployedAt: "", commit: "" };
  if (!releaseJson.value) {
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

function latestErrors() {
  const logDir = path.join(dataRoot, "logs");
  try {
    if (!fs.existsSync(logDir)) return [];
    const files = fs
      .readdirSync(logDir)
      .filter((file) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(file))
      .sort()
      .slice(-3);
    return files
      .flatMap((file) => readTailLines(path.join(logDir, file)))
      .filter((line) => /\bERROR\b/i.test(line))
      .slice(-5)
      .map((line) => maskPII(line.replace(/^\[[^\]]+]\s*ERROR\s*/i, "")).slice(0, 180));
  } catch (err) {
    return [`log status unavailable: ${maskPII(err.message).slice(0, 180)}`];
  }
}

async function readyStatus(env) {
  const baseUrl = (env.SMOKE_BASE_URL || `http://127.0.0.1:${env.APP_HOST_PORT || 18080}`).replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const response = await fetch(`${baseUrl}/api/ready`, { signal: controller.signal });
    const text = await response.text();
    return maskPII(`${response.status} ${response.statusText}: ${text}`);
  } catch (err) {
    return `unavailable: ${maskPII(err.message)}`;
  } finally {
    clearTimeout(timeout);
  }
}

function loadBetterSqlite() {
  try {
    return require("../backend/node_modules/better-sqlite3");
  } catch {
    return null;
  }
}

function databaseStatus() {
  const dbFile = path.join(workspaceDataRoot, "workspace.db");
  if (!fs.existsSync(dbFile)) return { status: "missing", dbFile: "data/workspace/workspace.db" };
  const Database = loadBetterSqlite();
  if (!Database) return { status: "present", dbFile: "data/workspace/workspace.db", quickCheck: "not checked" };
  let db;
  try {
    db = new Database(dbFile, { readonly: true, fileMustExist: true });
    const rows = db.prepare("PRAGMA quick_check").all();
    return { status: "checked", quickCheck: rows.map((row) => Object.values(row)[0]).join("; ") };
  } catch (err) {
    return {
      status: "error",
      dbFile: "data/workspace/workspace.db",
      quickCheck: "not checked",
      error: maskPII(err.message).slice(0, 180),
    };
  } finally {
    if (db) db.close();
  }
}

function dataQualityStatus() {
  const dbFile = path.join(workspaceDataRoot, "workspace.db");
  if (!fs.existsSync(dbFile)) return notCheckedDataQualityStatus("data/workspace/workspace.db 不存在。");
  const Database = loadBetterSqlite();
  if (!Database) return notCheckedDataQualityStatus("better-sqlite3 未安装，未执行 SQLite 数据质量检查。");
  let db;
  try {
    db = new Database(dbFile, { readonly: true, fileMustExist: true });
    return buildDataQualityStatus(db, {
      dataDir: workspaceDataRoot,
      logDir: path.join(dataRoot, "logs"),
      auditFile: path.join(workspaceDataRoot, "audit.log"),
    });
  } catch (err) {
    return notCheckedDataQualityStatus(`SQLite 数据质量检查失败：${maskPII(err.message).slice(0, 180)}`);
  } finally {
    if (db) db.close();
  }
}

function auditStatus() {
  try {
    return summarizeFile(auditLog);
  } catch (err) {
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

function printDataQuality(status) {
  console.log(`status=${status.status} ok=${status.ok} issueCount=${status.issueCount}`);
  if (status.totals) {
    console.log(
      `totals users=${status.totals.users ?? "-"} customers=${status.totals.customers ?? "-"} tasks=${status.totals.tasks ?? "-"} activities=${status.totals.activities ?? "-"}`
    );
  }
  if (status.severityCounts) {
    console.log(
      `severity critical=${status.severityCounts.critical} warning=${status.severityCounts.warning} notChecked=${status.severityCounts.notChecked} healthy=${status.severityCounts.healthy}`
    );
  }
  for (const check of status.checks || []) {
    if (check.status === "healthy") continue;
    console.log(`[${check.status}] ${check.label}: ${check.summary}`);
    if (check.recommendation) console.log(`  recommendation: ${check.recommendation}`);
  }
  if ((status.checks || []).every((check) => check.status === "healthy")) console.log("No data quality issues found.");
}

function printAudit(status) {
  if (status.error) {
    console.log(`Audit status unavailable: ${status.error}`);
    return;
  }
  if (!status.present) {
    console.log("No audit log found.");
    return;
  }
  console.log(
    `total=${status.total} malformed=${status.malformedCount || 0} latestAt=${status.latestAt || "-"} recentFailureCount=${status.recentFailureCount}`
  );
  if (status.byResult && Object.keys(status.byResult).length) {
    console.log(
      `byResult=${Object.entries(status.byResult)
        .map(([result, count]) => `${result}:${count}`)
        .join(", ")}`
    );
  }
  if (status.topActions.length) {
    console.log(`topActions=${status.topActions.map((item) => `${item.action}:${item.count}`).join(", ")}`);
  }
}

function storageStatus() {
  try {
    const stats = fs.statfsSync(dataRoot);
    const freeMiB = Math.round((stats.bavail * stats.bsize) / 1024 / 1024);
    const totalMiB = Math.round((stats.blocks * stats.bsize) / 1024 / 1024);
    return { freeMiB, totalMiB, usedPct: totalMiB ? Math.round(((totalMiB - freeMiB) / totalMiB) * 100) : 0 };
  } catch {
    return { status: "unavailable" };
  }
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

function securityStatus(env) {
  const nodeEnvProduction = env.NODE_ENV === "production";
  const sessionTtlHours = Number(env.SESSION_TTL_HOURS || 24);
  const rememberSessionTtlDays = Number(env.REMEMBER_SESSION_TTL_DAYS || 30);
  const logLevel = (env.LOG_LEVEL || "info").trim().toLowerCase();
  const logRetentionDays = Number(env.LOG_RETENTION_DAYS || 30);
  const backupMaxAgeHours = Number(env.BACKUP_MAX_AGE_HOURS || 48);
  const appBindAddress = (env.APP_BIND_ADDRESS || "127.0.0.1").trim();
  const directBind = appBindAddress === "0.0.0.0";
  const publicOrigin = parseOrigin(env.PUBLIC_ORIGIN);
  const corsOrigins = splitOrigins(env.CORS_ORIGINS);
  const parsedCorsOrigins = corsOrigins.map(parseOrigin).filter(Boolean);
  const checks = {
    nodeEnvProduction,
    encryptionKeyValid: nodeEnvProduction ? /^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY || "") : true,
    sessionTtlValid: Number.isFinite(sessionTtlHours) && sessionTtlHours > 0,
    rememberSessionTtlDaysValid: Number.isFinite(rememberSessionTtlDays) && rememberSessionTtlDays > 0,
    appBindAddressValid: appBindAddress === "127.0.0.1" || appBindAddress === "0.0.0.0",
    directPublicBindProtected: !directBind || (env.ALLOW_DIRECT_PUBLIC_BIND || "0").trim() === "1",
    logToFile: env.LOG_TO_FILE === "1",
    logLevelValid: ["debug", "info", "warn", "error"].includes(logLevel),
    logRetentionDaysValid: Number.isFinite(logRetentionDays) && logRetentionDays > 0,
    backupMaxAgeHoursValid: Number.isFinite(backupMaxAgeHours) && backupMaxAgeHours > 0,
    publicOriginConfigured: Boolean((env.PUBLIC_ORIGIN || "").trim()),
    publicOriginValid: Boolean(publicOrigin),
    publicOriginHttpsOrLocal: !publicOrigin || publicOrigin.startsWith("https://") || isLocalOrigin(publicOrigin),
    corsConfigured: corsOrigins.length > 0,
    corsOriginsValid: corsOrigins.length > 0 && parsedCorsOrigins.length === corsOrigins.length,
    corsIncludesPublicOrigin: !publicOrigin || parsedCorsOrigins.includes(publicOrigin),
  };
  return { ok: Object.values(checks).every(Boolean), checks };
}

function collectRecommendations({
  compose,
  ready,
  database,
  backup,
  release,
  storage,
  dataQuality,
  errors,
  audit,
  security,
}) {
  const recommendations = [];

  if (/Docker CLI unavailable/i.test(compose)) {
    addRecommendation(recommendations, "warning", "Docker CLI 不可用，本机未检查 compose 容器状态。");
  } else if (/error|failed|cannot connect/i.test(compose)) {
    addRecommendation(recommendations, "warning", "Docker compose 状态异常，请检查 Docker 服务和容器状态。");
  }

  if (/^unavailable:/i.test(ready)) {
    addRecommendation(recommendations, "warning", "Ready 接口不可用，请确认服务已启动并检查外层反代到 /api/ready。");
  } else if (!/^200\b/.test(ready)) {
    addRecommendation(recommendations, "critical", "Ready 接口未返回 200，请先处理后端就绪失败。");
  }

  if (database.status === "missing") {
    addRecommendation(recommendations, "warning", "未发现 data/workspace/workspace.db，请先初始化管理员并启动服务。");
  } else if (database.status === "error") {
    addRecommendation(recommendations, "critical", "数据库 quick_check 无法完成，请检查 SQLite 文件和 backend 日志。");
  } else if (database.quickCheck && database.quickCheck !== "ok" && database.quickCheck !== "not checked") {
    addRecommendation(recommendations, "critical", "SQLite quick_check 未通过，请立即备份并排查数据文件。");
  } else if (database.quickCheck === "not checked") {
    addRecommendation(recommendations, "warning", "宿主机未安装 better-sqlite3，数据库 quick_check 未执行。");
  }

  if (!backup.ok) {
    const severity =
      backup.status === "invalid" || backup.status === "failed" || backup.status === "no_success"
        ? "critical"
        : "warning";
    addRecommendation(
      recommendations,
      severity,
      "备份状态不健康，请确认 backup 服务、最近成功备份和 BACKUP_MAX_AGE_HOURS。"
    );
  }

  if (!release.present) {
    addRecommendation(
      recommendations,
      "info",
      "尚未发现 release 记录；执行 deploy:prod 后会写入 data/releases/current.json。"
    );
  } else if (release.status === "invalid") {
    addRecommendation(recommendations, "warning", "release 记录不是有效 JSON，请检查 data/releases/current.json。");
  }

  if (storage.status === "unavailable") {
    addRecommendation(recommendations, "warning", "无法读取 data 磁盘空间。");
  } else if (typeof storage.freeMiB === "number" && storage.freeMiB < CRITICAL_DISK_MIB) {
    addRecommendation(recommendations, "critical", "data 所在磁盘剩余空间低于 500 MiB。");
  } else if (typeof storage.freeMiB === "number" && storage.freeMiB < LOW_DISK_MIB) {
    addRecommendation(recommendations, "warning", "data 所在磁盘剩余空间低于 2 GiB。");
  }

  for (const check of dataQuality.checks || []) {
    if (check.status === "healthy") continue;
    addRecommendation(recommendations, check.severity || "warning", check.recommendation || check.summary);
  }

  if (errors.length > 0) {
    addRecommendation(
      recommendations,
      "warning",
      `最近后端日志尾部发现 ${errors.length} 条 ERROR，请查看脱敏摘要并结合服务日志排查。`
    );
  }

  if (audit.error) {
    addRecommendation(recommendations, "warning", "无法读取审计日志，请检查 data/workspace/audit.log 权限。");
  } else if (audit.malformedCount > 0) {
    addRecommendation(
      recommendations,
      "warning",
      `审计日志包含 ${audit.malformedCount} 行无法解析，请检查写入完整性或备份恢复记录。`
    );
  }

  const checks = security.checks || {};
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

  return recommendations.sort((left, right) => severityRank(right.severity) - severityRank(left.severity));
}

function printRecommendations(recommendations) {
  if (recommendations.length === 0) {
    console.log("No recommendations.");
    return;
  }
  for (const item of recommendations) {
    console.log(`[${item.severity}] ${item.message}`);
  }
}

async function main() {
  const env = { ...parseEnv(path.join(root, ".env")), ...process.env };
  const compose = run("docker", ["compose", "ps"]) || "Docker CLI unavailable.";
  const ready = await readyStatus(env);
  const database = databaseStatus();
  const backup = backupStatusSummary(env);
  const release = releaseStatusSummary();
  const storage = storageStatus();
  const dataQuality = dataQualityStatus();
  const errors = latestErrors();
  const audit = auditStatus();
  const security = securityStatus(env);

  console.log("Compose:");
  console.log(compose);
  console.log("");

  console.log("Ready:");
  console.log(ready);
  console.log("");

  console.log("Database:");
  console.log(JSON.stringify(database, null, 2));
  console.log("");

  console.log("Backup:");
  console.log(JSON.stringify(backup, null, 2));
  console.log("");

  console.log("Release:");
  console.log(JSON.stringify(release, null, 2));
  console.log("");

  console.log("Storage:");
  console.log(JSON.stringify(storage, null, 2));
  console.log("");

  console.log("DataQuality:");
  printDataQuality(dataQuality);
  console.log("");

  console.log("Logs:");
  console.log(`recentErrorCount=${errors.length}`);
  console.log(errors.length ? errors.join("\n") : "No recent ERROR lines found.");
  console.log("");

  console.log("Audit:");
  printAudit(audit);
  console.log("");

  console.log("Security:");
  console.log(JSON.stringify(security, null, 2));
  console.log("");

  console.log("Recommendations:");
  printRecommendations(
    collectRecommendations({
      compose,
      ready,
      database,
      backup,
      release,
      storage,
      dataQuality,
      errors,
      audit,
      security,
    })
  );
}

main().catch((err) => {
  console.error(`status failed: ${maskPII(err.message)}`);
  process.exit(1);
});
