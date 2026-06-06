/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const source = readFileSync("src/views/SettingsView.vue", "utf-8");

test("ops.view-only users only see the operations section", () => {
  expect(source).toContain("buildSettingsAccess");
  expect(source).toContain("const canViewSettings = computed");
  expect(source).toContain("const canViewOps = computed");
  expect(source).toContain('if (!canViewSettings.value && canManageSync.value) return "门店信息"');
  expect(source).toContain('<Card v-if="canViewSettings" id="settings-permissions"');
  expect(source).toContain('<Card v-if="canViewSettings" id="settings-ai"');
  expect(source).toContain('<Card v-if="canViewOps" id="settings-ops"');
});

test("legacy full-sync controls are owner-only in settings", () => {
  expect(source).toContain("const canViewBackupControls = computed");
  expect(source).toContain('<div v-if="canViewBackupControls" class="space-y-1.5">');
  expect(source).toContain('<div v-if="canViewBackupControls" class="mt-4 grid grid-cols-3 gap-3 text-xs">');
  expect(source).toContain('v-if="canViewBackupControls"');
});

test("operations status renders backend state enums as operator-friendly labels", () => {
  expect(source).toContain("opsStatusText as statusText");
  expect(source).toContain("{{ statusText(opsStatus.backup.status) }}");
});

test("audit details and copied diagnostics stay owner scoped", () => {
  expect(source).toContain("const canViewAudit = computed");
  expect(source).toContain("buildDiagnosticSummary(opsStatus.value, { includeAudit: canViewAudit.value })");
  expect(source).toContain('<div v-if="canViewAudit" class="rounded-lg border border-border bg-background p-3">');
  expect(source).toContain("if (canViewAudit.value) await refreshAuditEntries()");
  expect(source).toContain("else recentAudit.value = []");
  expect(source).toContain("if (!canViewAudit.value) return");
});

test("danger-zone data import/export remains explicitly gated", () => {
  expect(source).toContain("const canViewDangerZone = computed");
  expect(source).toContain('<Card v-if="canViewDangerZone" class="border-[hsl(var(--danger))]/30 p-6">');
});
