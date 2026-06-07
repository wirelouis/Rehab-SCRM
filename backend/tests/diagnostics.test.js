const test = require("node:test");
const assert = require("node:assert/strict");
const { maskDiagnosticText } = require("../lib/diagnostics");

test("diagnostic masking hides encrypted values and API key headers", () => {
  const text = maskDiagnosticText(
    [
      "X-API-Key: raw-header-secret",
      "OpenAI-API-Key: another-header-secret",
      "OPENAI_API_KEY=raw-env-secret",
      "SESSION_SECRET=raw-session-secret",
      "DATABASE_PASSWORD=raw-db-password",
      "apiKey=enc:bad:bad:bad",
      "stored enc:00112233445566778899aabb:00112233445566778899aabbccddeeff:001122",
      "scandir '/tmp/rehab-ops-status-test-secret/logs'",
      'open "/opt/rehab-scrm/data/workspace.db"',
      "bind 127.0.0.1 direct 0.0.0.0 loopback ::1",
    ].join("\n")
  );

  assert.equal(text.includes("raw-header-secret"), false);
  assert.equal(text.includes("another-header-secret"), false);
  assert.equal(text.includes("raw-env-secret"), false);
  assert.equal(text.includes("raw-session-secret"), false);
  assert.equal(text.includes("raw-db-password"), false);
  assert.equal(text.includes("enc:bad:bad:bad"), false);
  assert.equal(text.includes("00112233445566778899aabb"), false);
  assert.equal(text.includes("rehab-ops-status-test-secret"), false);
  assert.equal(text.includes("/opt/rehab-scrm"), false);
  assert.match(text, /X-API-Key: \[secret]/);
  assert.match(text, /OpenAI-API-Key: \[secret]/);
  assert.match(text, /OPENAI_API_KEY=\[secret]/);
  assert.match(text, /SESSION_SECRET=\[secret]/);
  assert.match(text, /DATABASE_PASSWORD=\[secret]/);
  assert.match(text, /apiKey=\[secret]/);
  assert.match(text, /'\[path]/);
  assert.match(text, /"\[path]/);
  assert.match(text, /127\.0\.0\.1/);
  assert.match(text, /0\.0\.0\.0/);
  assert.match(text, /::1/);
});
