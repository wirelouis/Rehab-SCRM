const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { auditStatus, backupStatus, logStatus, releaseStatus, securityStatus } = require("../lib/opsStatus");

test("log status degrades when log path is unreadable and masks local paths", () => {
  const previousLogDir = process.env.LOG_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-status-test-"));
  const logFile = path.join(dataDir, "logs");
  fs.writeFileSync(logFile, "not a directory");
  process.env.LOG_DIR = logFile;
  const recommendations = [];

  try {
    const status = logStatus(recommendations);
    const text = JSON.stringify(status);
    assert.equal(status.ok, false);
    assert.equal(recommendations.length, 1);
    assert.equal(text.includes(path.basename(dataDir)), false);
    assert.match(text, /\[path]/);
  } finally {
    if (previousLogDir === undefined) delete process.env.LOG_DIR;
    else process.env.LOG_DIR = previousLogDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("log status masks IP, phone, and paths in recent error summaries", () => {
  const previousLogDir = process.env.LOG_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-log-mask-test-"));
  const logDir = path.join(dataDir, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(
    path.join(logDir, "server-2026-06-06.log"),
    "[2026-06-06 12:00:00] ERROR request from 203.0.113.88 phone 13812345678 failed at C:/secret/app.js\n"
  );
  process.env.LOG_DIR = logDir;

  try {
    const recommendations = [];
    const status = logStatus(recommendations);
    const text = JSON.stringify(status);
    assert.equal(status.ok, false);
    assert.equal(status.errorCount, 1);
    assert.ok(recommendations.some((item) => item.message.includes("最近后端日志尾部发现 1 条 ERROR")));
    assert.equal(text.includes("203.0.113.88"), false);
    assert.equal(text.includes("13812345678"), false);
    assert.equal(text.includes("C:/secret"), false);
    assert.match(text, /\[ip]/);
    assert.match(text, /138\*\*\*\*5678/);
  } finally {
    if (previousLogDir === undefined) delete process.env.LOG_DIR;
    else process.env.LOG_DIR = previousLogDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("log status reads bounded tails from large log files", () => {
  const previousLogDir = process.env.LOG_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-log-tail-test-"));
  const logDir = path.join(dataDir, "logs");
  fs.mkdirSync(logDir, { recursive: true });
  fs.writeFileSync(
    path.join(logDir, "server-2026-06-06.log"),
    "[2026-06-06 08:00:00] ERROR old startup error should not be in the tail window\n" +
      "INFO filler line\n".repeat(30_000) +
      "[2026-06-06 12:00:00] ERROR recent bounded tail error from 203.0.113.88\n"
  );
  process.env.LOG_DIR = logDir;

  try {
    const recommendations = [];
    const status = logStatus(recommendations);
    const text = JSON.stringify(status);
    assert.equal(status.ok, false);
    assert.equal(status.errorCount, 1);
    assert.ok(recommendations.some((item) => item.message.includes("最近后端日志尾部发现 1 条 ERROR")));
    assert.equal(status.latestErrorAt, "2026-06-06T12:00:00.000Z");
    assert.equal(text.includes("old startup error"), false);
    assert.equal(text.includes("203.0.113.88"), false);
  } finally {
    if (previousLogDir === undefined) delete process.env.LOG_DIR;
    else process.env.LOG_DIR = previousLogDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("audit status degrades when audit log is unreadable and masks local paths", () => {
  const previousDataDir = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-audit-test-"));
  fs.mkdirSync(path.join(dataDir, "audit.log"));
  process.env.DATA_DIR = dataDir;
  const recommendations = [];

  try {
    const status = auditStatus(recommendations);
    const text = JSON.stringify(status);
    assert.equal(status.ok, false);
    assert.equal(status.total, 0);
    assert.equal(recommendations.length, 1);
    assert.equal(text.includes(path.basename(dataDir)), false);
  } finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("audit status reports malformed audit lines as recommendations", () => {
  const previousDataDir = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-audit-malformed-test-"));
  fs.writeFileSync(
    path.join(dataDir, "audit.log"),
    `${JSON.stringify({
      timestamp: "2026-06-06T00:00:00.000Z",
      userId: "owner-1",
      action: "ops.status.read",
      result: "success",
    })}\n{bad json apiKey=sk-bad-audit123456 13812345678}\n`
  );
  process.env.DATA_DIR = dataDir;
  const recommendations = [];

  try {
    const status = auditStatus(recommendations);
    const text = JSON.stringify(status);
    assert.equal(status.ok, false);
    assert.equal(status.total, 1);
    assert.equal(status.malformedCount, 1);
    assert.ok(recommendations.some((item) => item.message.includes("审计日志包含 1 行无法解析")));
    assert.equal(text.includes("sk-bad-audit123456"), false);
    assert.equal(text.includes("13812345678"), false);
  } finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("backup and release status distinguish malformed JSON from missing files", () => {
  const previousDataDir = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-json-status-test-"));
  fs.mkdirSync(path.join(dataDir, "backups"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "releases"), { recursive: true });
  fs.writeFileSync(path.join(dataDir, "backups", ".backup-status.json"), "{bad json");
  fs.writeFileSync(path.join(dataDir, "releases", "current.json"), "{bad json");
  process.env.DATA_DIR = dataDir;

  try {
    const recommendations = [];
    const backup = backupStatus(recommendations);
    const release = releaseStatus(recommendations);
    assert.equal(backup.ok, false);
    assert.equal(backup.status, "invalid");
    assert.equal(backup.statusFilePresent, true);
    assert.equal(release.ok, false);
    assert.equal(release.present, true);
    assert.equal(release.status, "invalid");
    assert.ok(recommendations.some((item) => item.message.includes("备份状态文件不是有效 JSON")));
    assert.ok(recommendations.some((item) => item.message.includes("release 记录不是有效 JSON")));
  } finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("release status masks version and commit fields before returning diagnostics", () => {
  const previousDataDir = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-ops-release-mask-test-"));
  fs.mkdirSync(path.join(dataDir, "releases"), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, "releases", "current.json"),
    JSON.stringify({
      version: "release apiKey=sk-release-secret123456 13812345678 C:/secret/release.txt",
      deployedAt: "2026-06-06T00:00:00.000Z",
      commit: "sk-commit-secret123456",
    })
  );
  process.env.DATA_DIR = dataDir;

  try {
    const recommendations = [];
    const release = releaseStatus(recommendations);
    const text = JSON.stringify(release);
    assert.equal(release.ok, true);
    assert.equal(text.includes("sk-release-secret123456"), false);
    assert.equal(text.includes("sk-commit-secret123456"), false);
    assert.equal(text.includes("13812345678"), false);
    assert.equal(text.includes("C:/secret"), false);
    assert.match(text, /\[secret]/);
    assert.match(text, /138\*\*\*\*5678/);
  } finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test("security status reports invalid logging configuration", () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
    APP_BIND_ADDRESS: process.env.APP_BIND_ADDRESS,
    SESSION_TTL_HOURS: process.env.SESSION_TTL_HOURS,
    REMEMBER_SESSION_TTL_DAYS: process.env.REMEMBER_SESSION_TTL_DAYS,
    LOG_LEVEL: process.env.LOG_LEVEL,
    LOG_TO_FILE: process.env.LOG_TO_FILE,
    LOG_RETENTION_DAYS: process.env.LOG_RETENTION_DAYS,
    BACKUP_MAX_AGE_HOURS: process.env.BACKUP_MAX_AGE_HOURS,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
  };
  process.env.APP_BIND_ADDRESS = "localhost";
  process.env.LOG_LEVEL = "verbose";
  process.env.LOG_TO_FILE = "0";
  process.env.LOG_RETENTION_DAYS = "0";
  process.env.BACKUP_MAX_AGE_HOURS = "0";
  process.env.REMEMBER_SESSION_TTL_DAYS = "0";
  const recommendations = [];

  try {
    const status = securityStatus(recommendations);
    assert.equal(status.ok, false);
    assert.equal(status.checks.appBindAddressValid, false);
    assert.equal(status.checks.logToFile, false);
    assert.equal(status.checks.logLevelValid, false);
    assert.equal(status.checks.logRetentionDaysValid, false);
    assert.equal(status.checks.backupMaxAgeHoursValid, false);
    assert.equal(status.checks.rememberSessionTtlDaysValid, false);
    assert.ok(recommendations.some((item) => item.message.includes("APP_BIND_ADDRESS")));
    assert.ok(recommendations.some((item) => item.message.includes("LOG_TO_FILE")));
    assert.ok(recommendations.some((item) => item.message.includes("LOG_LEVEL")));
    assert.ok(recommendations.some((item) => item.message.includes("LOG_RETENTION_DAYS")));
    assert.ok(recommendations.some((item) => item.message.includes("BACKUP_MAX_AGE_HOURS")));
    assert.ok(recommendations.some((item) => item.message.includes("REMEMBER_SESSION_TTL_DAYS")));
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("security status validates public origin and CORS origin contracts without echoing values", () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
    APP_BIND_ADDRESS: process.env.APP_BIND_ADDRESS,
    ALLOW_DIRECT_PUBLIC_BIND: process.env.ALLOW_DIRECT_PUBLIC_BIND,
    SESSION_TTL_HOURS: process.env.SESSION_TTL_HOURS,
    REMEMBER_SESSION_TTL_DAYS: process.env.REMEMBER_SESSION_TTL_DAYS,
    LOG_LEVEL: process.env.LOG_LEVEL,
    LOG_TO_FILE: process.env.LOG_TO_FILE,
    LOG_RETENTION_DAYS: process.env.LOG_RETENTION_DAYS,
    BACKUP_MAX_AGE_HOURS: process.env.BACKUP_MAX_AGE_HOURS,
    CORS_ORIGINS: process.env.CORS_ORIGINS,
    PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
  };
  process.env.NODE_ENV = "production";
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  process.env.APP_BIND_ADDRESS = "127.0.0.1";
  process.env.SESSION_TTL_HOURS = "24";
  process.env.REMEMBER_SESSION_TTL_DAYS = "30";
  process.env.LOG_LEVEL = "info";
  process.env.LOG_TO_FILE = "1";
  process.env.LOG_RETENTION_DAYS = "30";
  process.env.BACKUP_MAX_AGE_HOURS = "48";
  process.env.PUBLIC_ORIGIN = "https://scrm.your-clinic.com";
  process.env.CORS_ORIGINS = "https://ops.invalid";
  const recommendations = [];

  try {
    const status = securityStatus(recommendations);
    const text = JSON.stringify({ status, recommendations });

    assert.equal(status.ok, false);
    assert.equal(status.checks.publicOriginValid, false);
    assert.equal(status.checks.corsOriginsValid, true);
    assert.equal(status.checks.corsIncludesPublicOrigin, true);
    assert.ok(recommendations.some((item) => item.message.includes("PUBLIC_ORIGIN 不是有效 origin")));
    assert.equal(text.includes("scrm.your-clinic.com"), false);
    assert.equal(text.includes("https://ops.invalid"), false);

    process.env.PUBLIC_ORIGIN = "https://scrm.invalid";
    process.env.CORS_ORIGINS = "https://ops.invalid";
    recommendations.length = 0;
    const mismatch = securityStatus(recommendations);

    assert.equal(mismatch.checks.publicOriginValid, true);
    assert.equal(mismatch.checks.corsIncludesPublicOrigin, false);
    assert.ok(recommendations.some((item) => item.message.includes("CORS_ORIGINS 必须包含 PUBLIC_ORIGIN")));
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
