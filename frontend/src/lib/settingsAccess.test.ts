import { describe, expect, test } from "vitest";
import { buildSettingsAccess, type SettingsAccessInput } from "./settingsAccess";

function access(input: Partial<SettingsAccessInput>) {
  return buildSettingsAccess({
    isOwner: false,
    hasSettingsView: false,
    hasOpsView: false,
    hasSyncManage: false,
    ...input,
  });
}

describe("buildSettingsAccess", () => {
  test("owner can see all settings surfaces regardless of permission matrix drift", () => {
    expect(access({ isOwner: true })).toMatchObject({
      canEnterSettings: true,
      canViewSettings: true,
      canViewOps: true,
      canManageSync: true,
      canViewBackupControls: true,
      canViewAudit: true,
      canViewDangerZone: true,
    });
  });

  test("ops.view user can enter only the operations surface", () => {
    expect(access({ hasOpsView: true })).toMatchObject({
      canEnterSettings: true,
      canViewSettings: false,
      canViewOps: true,
      canManageSync: false,
      canViewBackupControls: false,
      canViewAudit: false,
      canViewDangerZone: false,
    });
  });

  test("sync.manage user can enter only the safe clinic information surface", () => {
    expect(access({ hasSyncManage: true })).toMatchObject({
      canEnterSettings: true,
      canViewSettings: false,
      canViewOps: false,
      canManageSync: true,
      canViewBackupControls: false,
      canViewAudit: false,
      canViewDangerZone: false,
    });
  });

  test("settings.view alone does not imply operations, audit, backup, or danger-zone access", () => {
    expect(access({ hasSettingsView: true })).toMatchObject({
      canEnterSettings: true,
      canViewSettings: true,
      canViewOps: false,
      canManageSync: false,
      canViewBackupControls: false,
      canViewAudit: false,
      canViewDangerZone: false,
    });
  });

  test("user with no settings-related permission cannot enter settings", () => {
    expect(access({}).canEnterSettings).toBe(false);
  });
});
