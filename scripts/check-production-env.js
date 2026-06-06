#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const { maskDiagnosticText } = require("../backend/lib/diagnostics");

const root = path.resolve(__dirname, "..");
const envPath = process.argv[2] ? path.resolve(root, process.argv[2]) : path.join(root, ".env");

function parseEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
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

function list(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function isPlaceholder(value) {
  return /your-domain\.com|your-clinic\.com|example\.com|replace-with/i.test(value || "");
}

function fail(message) {
  failures.push(message);
}

function displayPath(file) {
  const relative = path.relative(root, file);
  if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) return relative;
  return maskDiagnosticText(file);
}

function parseOrigin(name, value) {
  const raw = (value || "").trim();
  if (!raw) {
    fail(`${name} 必须填写完整访问地址，例如 https://scrm.your-clinic.com。`);
    return "";
  }
  if (isPlaceholder(raw)) {
    fail(`${name} 仍是示例占位值，请改成真实访问地址。`);
    return "";
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`${name} 必须是完整访问地址，例如 https://scrm.your-clinic.com 或 http://localhost:18080。`);
    return "";
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    fail(`${name} 只支持 http 或 https。`);
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    fail(`${name} 只填写 origin，不要带路径、查询参数或 #。`);
  }
  return url.origin;
}

function isLocalOrigin(origin) {
  try {
    const { hostname } = new URL(origin);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

const failures = [];
const warnings = [];

if (!fs.existsSync(envPath)) {
  fail(`未找到环境变量文件：${displayPath(envPath)}`);
} else {
  const env = parseEnv(fs.readFileSync(envPath, "utf-8"));

  if ((env.NODE_ENV || "").trim() !== "production") {
    fail("NODE_ENV 必须为 production。");
  }

  const publicOrigin = parseOrigin("PUBLIC_ORIGIN", env.PUBLIC_ORIGIN);
  if (publicOrigin) {
    const publicUrl = new URL(publicOrigin);
    if (publicUrl.protocol !== "https:" && !isLocalOrigin(publicOrigin)) {
      warnings.push("正式生产建议 PUBLIC_ORIGIN 使用 HTTPS；当前不是 HTTPS 且不是本机试跑地址。");
    }
  }

  const appHostPort = Number(env.APP_HOST_PORT || 18080);
  if (!Number.isInteger(appHostPort) || appHostPort <= 0 || appHostPort > 65535) {
    fail("APP_HOST_PORT 必须是 1 到 65535 之间的端口号。");
  }
  const appUid = Number(env.APP_UID || 1000);
  const appGid = Number(env.APP_GID || 1000);
  if (!Number.isInteger(appUid) || appUid <= 0) fail("APP_UID 必须是大于 0 的整数，不能使用 root。");
  if (!Number.isInteger(appGid) || appGid <= 0) fail("APP_GID 必须是大于 0 的整数，不能使用 root。");
  const appBindAddress = (env.APP_BIND_ADDRESS || "127.0.0.1").trim();
  if (!/^(127\.0\.0\.1|0\.0\.0\.0)$/.test(appBindAddress)) {
    fail("APP_BIND_ADDRESS 只支持 127.0.0.1 或 0.0.0.0，避免 Docker 端口绑定使用 hostname 或不明确地址。");
  }
  if (appBindAddress === "0.0.0.0") {
    if ((env.ALLOW_DIRECT_PUBLIC_BIND || "0").trim() !== "1") {
      fail("APP_BIND_ADDRESS=0.0.0.0 会暴露应用高端口；如确需临时直连，请同时设置 ALLOW_DIRECT_PUBLIC_BIND=1。");
    } else {
      warnings.push("APP_BIND_ADDRESS=0.0.0.0 会把应用高端口暴露到公网或局域网，请确认防火墙策略。");
    }
  }

  if ((env.DATA_DIR || "").trim() || (env.DB_FILE || "").trim()) {
    fail("Docker 生产部署不要设置 DATA_DIR 或 DB_FILE；compose 已把 ./data/workspace 挂载到容器 /app/data。");
  }

  if (!/^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY || "")) {
    fail("ENCRYPTION_KEY 必须是 64 位 hex 字符串，不能使用示例占位值。");
  }

  const origins = list(env.CORS_ORIGINS);
  if (origins.length === 0) {
    fail("CORS_ORIGINS 必须填写浏览器访问地址，通常与 PUBLIC_ORIGIN 一致。");
  }
  const normalizedOrigins = [];
  for (const origin of origins) {
    const normalized = parseOrigin("CORS_ORIGINS", origin);
    if (!normalized) continue;
    normalizedOrigins.push(normalized);
    if (!/^https:\/\//i.test(normalized) && !isLocalOrigin(normalized)) {
      warnings.push("正式生产建议 CORS_ORIGINS 使用 HTTPS；当前包含非 HTTPS 且非本机试跑地址。");
    }
  }
  if (publicOrigin && !normalizedOrigins.includes(publicOrigin)) {
    fail("CORS_ORIGINS 必须包含 PUBLIC_ORIGIN。");
  }

  const ttl = Number(env.SESSION_TTL_HOURS || 24);
  if (!Number.isFinite(ttl) || ttl <= 0) {
    fail("SESSION_TTL_HOURS 必须是大于 0 的数字。");
  }
  const rememberTtlDays = Number(env.REMEMBER_SESSION_TTL_DAYS || 30);
  if (!Number.isFinite(rememberTtlDays) || rememberTtlDays <= 0) {
    fail("REMEMBER_SESSION_TTL_DAYS 必须是大于 0 的数字。");
  }

  const logLevel = (env.LOG_LEVEL || "info").trim().toLowerCase();
  if (!["debug", "info", "warn", "error"].includes(logLevel)) {
    fail("LOG_LEVEL 必须是 debug、info、warn 或 error。");
  }
  if ((env.LOG_TO_FILE || "").trim() !== "1") {
    fail("生产环境必须设置 LOG_TO_FILE=1，确保后端错误可被 status:prod 和 /ops/status 读取。");
  }
  const logRetentionDays = Number(env.LOG_RETENTION_DAYS || 30);
  if (!Number.isFinite(logRetentionDays) || logRetentionDays <= 0) {
    fail("LOG_RETENTION_DAYS 必须是大于 0 的数字。");
  }

  const backupRetentionDays = Number(env.BACKUP_RETENTION_DAYS || 7);
  if (!Number.isFinite(backupRetentionDays) || backupRetentionDays <= 0) {
    fail("BACKUP_RETENTION_DAYS 必须是大于 0 的数字。");
  }
  const backupIntervalSeconds = Number(env.BACKUP_INTERVAL_SECONDS || 86400);
  if (!Number.isFinite(backupIntervalSeconds) || backupIntervalSeconds <= 0) {
    fail("BACKUP_INTERVAL_SECONDS 必须是大于 0 的数字。");
  }
  const backupMaxAgeHours = Number(env.BACKUP_MAX_AGE_HOURS || 48);
  if (!Number.isFinite(backupMaxAgeHours) || backupMaxAgeHours <= 0) {
    fail("BACKUP_MAX_AGE_HOURS 必须是大于 0 的数字。");
  }

  if ((env.VITE_ENABLE_DEMO_LOGIN || "").toLowerCase() === "true") {
    fail("生产环境不能启用 VITE_ENABLE_DEMO_LOGIN=true。");
  }

  if ((env.VITE_API_BASE || "").trim() !== "/api") {
    warnings.push("生产部署推荐 VITE_API_BASE=/api，以便通过同源反代访问后端。");
  }
}

if (warnings.length > 0) {
  console.log("生产环境检查警告：");
  warnings.forEach((warning) => console.log(`- ${maskDiagnosticText(warning)}`));
  console.log("");
}

if (failures.length > 0) {
  console.error("生产环境检查失败：");
  failures.forEach((failure) => console.error(`- ${maskDiagnosticText(failure)}`));
  process.exit(1);
}

console.log("生产环境检查通过。");
