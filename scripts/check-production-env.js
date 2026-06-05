#!/usr/bin/env node

const fs = require("fs");
const path = require("path");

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
  return /your-domain\.com|replace-with/i.test(value || "");
}

function fail(message) {
  failures.push(message);
}

const failures = [];
const warnings = [];

if (!fs.existsSync(envPath)) {
  fail(`未找到环境变量文件：${envPath}`);
} else {
  const env = parseEnv(fs.readFileSync(envPath, "utf-8"));

  if ((env.NODE_ENV || "").trim() !== "production") {
    fail("NODE_ENV 必须为 production。");
  }

  const siteDomain = (env.SITE_DOMAIN || "").trim();
  if (!siteDomain) {
    fail("SITE_DOMAIN 必须填写正式访问域名，例如 scrm.your-clinic.com。");
  } else {
    if (isPlaceholder(siteDomain)) fail("SITE_DOMAIN 仍是示例占位值，请改成你的真实域名。");
    if (/^https?:\/\//i.test(siteDomain)) fail("SITE_DOMAIN 只填写域名，不要带 https:// 或 http://。");
    if (siteDomain.includes("/")) fail("SITE_DOMAIN 不能包含路径或斜杠，只填写域名本身。");
    if (/localhost|127\.0\.0\.1|\[::1\]/i.test(siteDomain)) fail("SITE_DOMAIN 不能使用本地地址。");
  }

  const acmeEmail = (env.ACME_EMAIL || "").trim();
  if (!acmeEmail) {
    fail("ACME_EMAIL 必须填写证书通知邮箱。");
  } else {
    if (isPlaceholder(acmeEmail)) fail("ACME_EMAIL 仍是示例占位值，请改成真实邮箱。");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acmeEmail)) fail("ACME_EMAIL 格式不像有效邮箱。");
  }

  if (!/^[0-9a-fA-F]{64}$/.test(env.ENCRYPTION_KEY || "")) {
    fail("ENCRYPTION_KEY 必须是 64 位 hex 字符串，不能使用示例占位值。");
  }

  const origins = list(env.CORS_ORIGINS);
  if (origins.length === 0) {
    fail("CORS_ORIGINS 必须填写真实生产域名。");
  }
  for (const origin of origins) {
    if (isPlaceholder(origin)) fail("CORS_ORIGINS 仍包含示例占位域名。");
    if (/localhost|127\.0\.0\.1|\[::1\]/i.test(origin)) fail(`生产 CORS_ORIGINS 不能包含本地地址：${origin}`);
    if (!/^https:\/\//i.test(origin)) warnings.push(`建议生产 CORS_ORIGINS 使用 HTTPS：${origin}`);
  }
  if (siteDomain && !isPlaceholder(siteDomain)) {
    const expectedOrigin = `https://${siteDomain}`;
    if (!origins.includes(expectedOrigin)) {
      fail(`CORS_ORIGINS 必须包含正式访问地址：${expectedOrigin}`);
    }
  }

  const ttl = Number(env.SESSION_TTL_HOURS || 24);
  if (!Number.isFinite(ttl) || ttl <= 0) {
    fail("SESSION_TTL_HOURS 必须是大于 0 的数字。");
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
  warnings.forEach((warning) => console.log(`- ${warning}`));
  console.log("");
}

if (failures.length > 0) {
  console.error("生产环境检查失败：");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("生产环境检查通过。");
