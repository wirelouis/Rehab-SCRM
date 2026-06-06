const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { maskPII } = require("../lib/logger");

test("logger masking removes common secrets and local paths", () => {
  const masked = maskPII(
    'GET /api/ready from 203.0.113.88 ipv6 2001:db8:85a3::8a2e:370:7334 at 09:41:08 notify 13812345678 admin@example.com apiKey=sk-logger-secret123456 Bearer rawtoken123 Authorization: Basic dXNlcjpwYXNz\nCookie: token=session-cookie-secret; other=1\nSet-Cookie: token=set-cookie-secret; Path=/\n{"password":"json-password","token":"json-token"} eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturesecret123 C:/Program Files/Rehab/app.js /opt/rehab-scrm/data/workspace.db'
  );

  assert.equal(masked.includes("203.0.113.88"), false);
  assert.equal(masked.includes("2001:db8:85a3::8a2e:370:7334"), false);
  assert.equal(masked.includes("09:41:08"), true);
  assert.equal(masked.includes("13812345678"), false);
  assert.equal(masked.includes("admin@example.com"), false);
  assert.equal(masked.includes("sk-logger-secret123456"), false);
  assert.equal(masked.includes("rawtoken123"), false);
  assert.equal(masked.includes("dXNlcjpwYXNz"), false);
  assert.equal(masked.includes("session-cookie-secret"), false);
  assert.equal(masked.includes("set-cookie-secret"), false);
  assert.equal(masked.includes("json-password"), false);
  assert.equal(masked.includes("json-token"), false);
  assert.equal(masked.includes("signaturesecret123"), false);
  assert.equal(masked.includes("C:/Program Files"), false);
  assert.equal(masked.includes("/opt/rehab-scrm"), false);
  assert.equal(masked.includes("/api/ready"), true);
  assert.match(masked, /Cookie: \[secret]/);
  assert.match(masked, /Set-Cookie: \[secret]/);
  assert.match(masked, /Authorization: \[secret]/);
  assert.match(masked, /\[ip]/);
  assert.match(masked, /138\*\*\*\*5678/);
  assert.match(masked, /\[email]/);
  assert.match(masked, /\[path]/);
});

test("logger masking keeps documented bind addresses readable", () => {
  const masked = maskPII("bind 127.0.0.1 fallback 0.0.0.0 client 203.0.113.88");
  assert.match(masked, /127\.0\.0\.1/);
  assert.match(masked, /0\.0\.0\.0/);
  assert.equal(masked.includes("203.0.113.88"), false);
  assert.match(masked, /\[ip]/);
});

test("logger falls back to console when file log directory is invalid", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-logger-test-"));
  const logPath = path.join(dir, "logs");
  fs.writeFileSync(logPath, "not a directory");

  try {
    const result = spawnSync(
      process.execPath,
      ["-e", "const { log } = require('./lib/logger'); log('info', 'hello 203.0.113.88');"],
      {
        cwd: path.join(__dirname, ".."),
        env: { ...process.env, LOG_TO_FILE: "1", LOG_DIR: logPath },
        encoding: "utf-8",
      }
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /hello \[ip]/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
