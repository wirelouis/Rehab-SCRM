import { computed } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

export function usePermissions() {
  const auth = useAuthStore();
  const workspace = useWorkspaceStore();

  const myPermissions = computed<string[]>(() => {
    if (!auth.role) return [];
    const list = workspace.permissions[auth.role];
    return Array.isArray(list) ? list : [];
  });

  const isOwner = computed(() => auth.role === "owner");
  function can(permissionId: string) {
    return isOwner.value || myPermissions.value.includes(permissionId);
  }

  // 用户管理：owner 可管全部账号；其他角色需显式拥有 users.manage
  const canManageUsers = computed(() => can("users.manage"));
  // 权限矩阵：owner 始终可编辑；其他角色需显式拥有 permissions.manage
  const canManagePermissions = computed(() => can("permissions.manage") || isOwner.value);
  // AI 配置编辑
  const canManageAi = computed(() => can("ai.manage"));
  // AI 内容生成
  const canGenerateAi = computed(() => can("ai.generate") || can("ai.manage"));
  // 后端同步管理
  const canManageSync = computed(() => can("sync.manage") || isOwner.value);

  return {
    myPermissions,
    can,
    isOwner,
    canManageUsers,
    canManagePermissions,
    canManageAi,
    canGenerateAi,
    canManageSync,
  };
}
