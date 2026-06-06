const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const audit = require("../lib/audit");

function withAuditDir(fn) {
  const previousDataDir = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rehab-audit-test-"));
  process.env.DATA_DIR = dataDir;
  try {
    return fn(dataDir);
  } finally {
    if (previousDataDir === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previousDataDir;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test("audit summarize counts failures from the latest entries only", () => {
  withAuditDir((dataDir) => {
    const lines = [];
    for (let index = 0; index < 25; index += 1) {
      lines.push(
        JSON.stringify({
          timestamp: new Date(Date.UTC(2026, 5, 1, 0, index, 0)).toISOString(),
          userId: "older-user",
          action: "older.failure",
          result: "fail",
        })
      );
    }
    for (let index = 0; index < 20; index += 1) {
      lines.push(
        JSON.stringify({
          timestamp: new Date(Date.UTC(2026, 5, 2, 0, index, 0)).toISOString(),
          userId: "recent-user",
          action: "recent.success",
          result: "success",
        })
      );
    }
    fs.writeFileSync(path.join(dataDir, "audit.log"), lines.join("\n") + "\n");

    const summary = audit.summarize();
    assert.equal(summary.total, 45);
    assert.equal(summary.byResult.fail, 25);
    assert.equal(summary.byResult.success, 20);
    assert.equal(summary.recentFailureCount, 0);
    assert.deepEqual(summary.topActions[0], { action: "older.failure", count: 25 });
  });
});

test("audit summarize reports recent failures when latest entries fail", () => {
  withAuditDir((dataDir) => {
    const lines = [];
    for (let index = 0; index < 20; index += 1) {
      lines.push(
        JSON.stringify({
          timestamp: new Date(Date.UTC(2026, 5, 1, 0, index, 0)).toISOString(),
          userId: "older-user",
          action: "older.success",
          result: "success",
        })
      );
    }
    for (let index = 0; index < 3; index += 1) {
      lines.push(
        JSON.stringify({
          timestamp: new Date(Date.UTC(2026, 5, 2, 0, index, 0)).toISOString(),
          userId: "recent-user",
          action: "recent.failure",
          result: "warning",
        })
      );
    }
    fs.writeFileSync(path.join(dataDir, "audit.log"), lines.join("\n") + "\n");

    const summary = audit.summarize();
    assert.equal(summary.total, 23);
    assert.equal(summary.recentFailureCount, 3);
    assert.equal(summary.latestAt, "2026-06-02T00:02:00.000Z");
  });
});

test("audit summarize reports malformed lines without leaking their content", () => {
  withAuditDir((dataDir) => {
    fs.writeFileSync(
      path.join(dataDir, "audit.log"),
      [
        JSON.stringify({
          timestamp: "2026-06-02T00:00:00.000Z",
          userId: "owner-1",
          action: "login",
          result: "success",
        }),
        "{ bad json with apiKey=sk-audit-malformed123456 13812345678 }",
        "123",
      ].join("\n") + "\n"
    );

    const summary = audit.summarize();
    const text = JSON.stringify(summary);
    assert.equal(summary.ok, false);
    assert.equal(summary.present, true);
    assert.equal(summary.total, 1);
    assert.equal(summary.malformedCount, 2);
    assert.equal(text.includes("sk-audit-malformed123456"), false);
    assert.equal(text.includes("13812345678"), false);
  });
});

test("audit summarize scans without loading the whole log into memory", () => {
  withAuditDir((dataDir) => {
    const file = path.join(dataDir, "audit.log");
    fs.writeFileSync(
      file,
      [
        JSON.stringify({
          timestamp: "2026-06-02T00:00:00.000Z",
          userId: "owner-1",
          action: "login",
          result: "success",
        }),
        JSON.stringify({
          timestamp: "2026-06-02T00:01:00.000Z",
          userId: "owner-1",
          action: "ops.status.read",
          result: "warning",
        }),
      ].join("\n") + "\n"
    );
    const originalReadFileSync = fs.readFileSync;
    fs.readFileSync = function patchedReadFileSync(target, ...args) {
      if (target === file) throw new Error("full audit read is not allowed");
      return originalReadFileSync.call(this, target, ...args);
    };

    try {
      const summary = audit.summarize();
      assert.equal(summary.total, 2);
      assert.equal(summary.recentFailureCount, 1);
      assert.equal(summary.byResult.success, 1);
      assert.equal(summary.byResult.warning, 1);
    } finally {
      fs.readFileSync = originalReadFileSync;
    }
  });
});

test("audit pagination returns sanitized entries and masks action secrets", () => {
  withAuditDir((dataDir) => {
    fs.writeFileSync(
      path.join(dataDir, "audit.log"),
      `${JSON.stringify({
        timestamp: "2026-06-02T00:00:00.000Z",
        userId: "owner-1",
        action: "login.sk-live-secret123456.13812345678",
        target: "customer-1",
        ip: "203.0.113.88",
        userAgent: "test",
        detail: "token=raw-secret",
        result: "fail",
      })}\n`
    );

    const page = audit.paginate(1, 20);
    assert.equal(page.items.length, 1);
    assert.deepEqual(Object.keys(page.items[0]), ["timestamp", "userId", "action", "result"]);
    assert.equal(JSON.stringify(page).includes("203.0.113.88"), false);
    assert.equal(JSON.stringify(page).includes("raw-secret"), false);
    assert.equal(JSON.stringify(page).includes("sk-live-secret123456"), false);
    assert.equal(JSON.stringify(page).includes("13812345678"), false);
    assert.match(page.items[0].action, /138\*\*\*\*5678/);
  });
});

test("audit pagination scans without loading the whole log and keeps descending pages", () => {
  withAuditDir((dataDir) => {
    const file = path.join(dataDir, "audit.log");
    const lines = [];
    for (let index = 0; index < 25; index += 1) {
      lines.push(
        JSON.stringify({
          timestamp: new Date(Date.UTC(2026, 5, 2, 0, index, 0)).toISOString(),
          userId: "owner-1",
          action: `action.${index}`,
          result: "success",
        })
      );
    }
    fs.writeFileSync(file, lines.join("\n") + "\n");
    const originalReadFileSync = fs.readFileSync;
    fs.readFileSync = function patchedReadFileSync(target, ...args) {
      if (target === file) throw new Error("full audit read is not allowed");
      return originalReadFileSync.call(this, target, ...args);
    };

    try {
      const page = audit.paginate(2, 10);
      assert.equal(page.total, 25);
      assert.equal(page.items.length, 10);
      assert.equal(page.items[0].action, "action.14");
      assert.equal(page.items.at(-1).action, "action.5");
    } finally {
      fs.readFileSync = originalReadFileSync;
    }
  });
});

test("audit pagination caps page and page size to bound the scan window", () => {
  withAuditDir((dataDir) => {
    const file = path.join(dataDir, "audit.log");
    fs.writeFileSync(
      file,
      `${JSON.stringify({
        timestamp: "2026-06-02T00:00:00.000Z",
        userId: "owner-1",
        action: "bounded.page",
        result: "success",
      })}\n`
    );

    const page = audit.paginate(999999, 999999);

    assert.equal(page.page, 1000);
    assert.equal(page.pageSize, 100);
    assert.equal(page.total, 1);
    assert.deepEqual(page.items, []);
  });
});
