export interface SettingsAccessInput {
  isOwner: boolean;
  hasSettingsView: boolean;
  hasOpsView: boolean;
  hasSyncManage: boolean;
}

export interface SettingsAccess {
  canEnterSettings: boolean;
  canViewSettings: boolean;
  canViewOps: boolean;
  canManageSync: boolean;
  canViewBackupControls: boolean;
  canViewAudit: boolean;
  canViewDangerZone: boolean;
}

export function buildSettingsAccess(input: SettingsAccessInput): SettingsAccess {
  const canViewSettings = input.isOwner || input.hasSettingsView;
  const canViewOps = input.isOwner || input.hasOpsView;
  const canManageSync = input.isOwner || input.hasSyncManage;

  return {
    canEnterSettings: canViewSettings || canViewOps || canManageSync,
    canViewSettings,
    canViewOps,
    canManageSync,
    canViewBackupControls: input.isOwner,
    canViewAudit: input.isOwner,
    canViewDangerZone: input.isOwner,
  };
}
