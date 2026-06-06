import { expect, test } from "vitest";
import type { OpsStatus } from "@/api/workspace";
import { buildDiagnosticSummary, maskDiagnosticText, opsStatusText } from "./opsDiagnostics";

function makeStatus(overrides: Partial<OpsStatus> = {}): OpsStatus {
  const status: OpsStatus = {
    ok: false,
    checkedAt: "2026-06-06T00:00:00.000Z",
    readiness: { ok: true, checks: { database: true, initialized: true, encryptionKey: true } },
    database: {
      ok: true,
      readable: true,
      quickCheck: true,
      quickCheckResult: "ok",
      migrations: { appliedCount: 3, lastAppliedAt: "2026-06-06T00:00:00.000Z" },
    },
    backup: {
      ok: true,
      status: "healthy",
      statusFilePresent: true,
      lastAttemptAt: "2026-06-06T00:00:00.000Z",
      lastSuccessAt: "2026-06-06T00:00:00.000Z",
      lastFailureAt: "",
      ageHours: 1,
      maxAgeHours: 48,
      archiveFile: "backup.tar.gz",
      sqliteBackupUsed: true,
      error: "",
    },
    release: {
      ok: true,
      present: true,
      version: "1.0.0",
      deployedAt: "2026-06-06T00:00:00.000Z",
      commit: "abcdef123456",
    },
    storage: { ok: true, status: "healthy", freeMiB: 4096, totalMiB: 32768, usedPct: 88 },
    logs: { ok: true, logDirPresent: true, errorCount: 0, latestErrorAt: "", recentErrors: [] },
    security: { ok: true, checks: { nodeEnvProduction: true } },
    dataQuality: {
      ok: false,
      status: "warning",
      issueCount: 0,
      checkedAt: "2026-06-06T00:00:00.000Z",
      totals: { users: 3, customers: 12, tasks: 18, activities: 24 },
      severityCounts: { critical: 0, warning: 0, healthy: 1, notChecked: 1 },
      checks: [
        {
          id: "accountLoginObservability",
          label: "账号登录可观测性",
          status: "not_checked",
          severity: "warning",
          count: 0,
          summary: "当前无法检查登录新鲜度。",
          recommendation: "交付时抽查登录记录。",
        },
      ],
    },
    audit: {
      ok: true,
      present: true,
      total: 8,
      malformedCount: 2,
      latestAt: "2026-06-06T00:00:00.000Z",
      recentFailureCount: 1,
      byResult: { success: 7, warning: 1 },
      topActions: [{ action: "ops.status.read", count: 3 }],
    },
    recommendations: [{ severity: "warning", message: "交付时抽查登录记录。" }],
  };
  return { ...status, ...overrides };
}

test("diagnostic summary includes audit distribution for owner reports", () => {
  const summary = buildDiagnosticSummary(makeStatus(), { includeAudit: true });

  expect(summary).toContain("Audit：共 8 条");
  expect(summary).toContain("异常行 2 条");
  expect(summary).toContain("Audit 结果分布：success:7, warning:1");
  expect(summary).toContain("ops.status.read: 3");
});

test("diagnostic summary uses operator-friendly status labels", () => {
  const summary = buildDiagnosticSummary(
    makeStatus({
      backup: {
        ...makeStatus().backup,
        ok: false,
        status: "no_success",
        lastSuccessAt: "",
      },
      release: {
        ...makeStatus().release,
        ok: false,
        present: true,
        status: "invalid",
        version: "",
        commit: "",
      },
    }),
    { includeAudit: true }
  );

  expect(opsStatusText("unavailable")).toBe("不可用");
  expect(summary).toContain("Backup：无成功备份");
  expect(summary).toContain("Release：损坏");
  expect(summary).not.toContain("Backup：no_success");
  expect(summary).not.toContain("Release：invalid");
});

test("diagnostic summary hides audit details for ops.view non-owner reports", () => {
  const summary = buildDiagnosticSummary(
    makeStatus({
      audit: {
        ok: true,
        present: false,
        hidden: true,
        total: 0,
        latestAt: "",
        recentFailureCount: 0,
        byResult: { warning: 9 },
        topActions: [{ action: "sensitive.audit.action", count: 9 }],
      },
    }),
    { includeAudit: false }
  );

  expect(summary).toContain("DataQuality");
  expect(summary).not.toContain("Audit：");
  expect(summary).not.toContain("Audit 结果分布");
  expect(summary).not.toContain("sensitive.audit.action");
});

test("diagnostic summary masks common secrets before copying", () => {
  const summary = buildDiagnosticSummary(
    makeStatus({
      database: {
        ok: false,
        readable: true,
        quickCheck: false,
        quickCheckResult:
          "failed for 203.0.113.88 and 2001:db8:85a3::8a2e:370:7334 at 09:41:08 phone 13812345678 apiKey=sk-front-secret123456 C:/secret/workspace.db",
        migrations: { appliedCount: 3, lastAppliedAt: "2026-06-06T00:00:00.000Z" },
      },
      dataQuality: {
        ...makeStatus().dataQuality,
        checks: [
          {
            id: "unsafe",
            label: "脱敏测试",
            status: "warning",
            severity: "warning",
            count: 1,
            summary: "token=raw-secret admin@example.com /opt/rehab-scrm/data/workspace.db",
            recommendation: "不要输出敏感内容。",
          },
        ],
      },
      recommendations: [
        {
          severity: "warning",
          message: "Authorization: Bearer raw-token-secret Cookie: token=session-secret",
        },
      ],
    }),
    { includeAudit: true }
  );

  expect(summary).not.toContain("203.0.113.88");
  expect(summary).not.toContain("2001:db8:85a3::8a2e:370:7334");
  expect(summary).toContain("09:41:08");
  expect(summary).not.toContain("13812345678");
  expect(summary).not.toContain("sk-front-secret123456");
  expect(summary).not.toContain("raw-secret");
  expect(summary).not.toContain("admin@example.com");
  expect(summary).not.toContain("C:/secret");
  expect(summary).not.toContain("/opt/rehab-scrm");
  expect(summary).not.toContain("raw-token-secret");
  expect(summary).toContain("138****5678");
  expect(summary).toContain("[secret]");
});

test("diagnostic masking keeps documented bind addresses readable", () => {
  const masked = maskDiagnosticText("bind 127.0.0.1 fallback 0.0.0.0 client 203.0.113.88");

  expect(masked).toContain("127.0.0.1");
  expect(masked).toContain("0.0.0.0");
  expect(masked).not.toContain("203.0.113.88");
  expect(masked).toContain("[ip]");
});

test("diagnostic masking hides encrypted values and API key headers", () => {
  const masked = maskDiagnosticText(
    [
      "X-API-Key: raw-header-secret",
      "OpenAI-API-Key: another-header-secret",
      "OPENAI_API_KEY=raw-env-secret",
      "SESSION_SECRET=raw-session-secret",
      "DATABASE_PASSWORD=raw-db-password",
      "apiKey=enc:bad:bad:bad",
      "stored enc:00112233445566778899aabb:00112233445566778899aabbccddeeff:001122",
      "loopback ::1",
    ].join("\n")
  );

  expect(masked).not.toContain("raw-header-secret");
  expect(masked).not.toContain("another-header-secret");
  expect(masked).not.toContain("raw-env-secret");
  expect(masked).not.toContain("raw-session-secret");
  expect(masked).not.toContain("raw-db-password");
  expect(masked).not.toContain("enc:bad:bad:bad");
  expect(masked).not.toContain("00112233445566778899aabb");
  expect(masked).toContain("X-API-Key: [secret]");
  expect(masked).toContain("OpenAI-API-Key: [secret]");
  expect(masked).toContain("OPENAI_API_KEY=[secret]");
  expect(masked).toContain("SESSION_SECRET=[secret]");
  expect(masked).toContain("DATABASE_PASSWORD=[secret]");
  expect(masked).toContain("apiKey=[secret]");
  expect(masked).toContain("::1");
});
