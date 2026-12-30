<script setup lang="ts">
import * as authApi from "@/api/auth";
import { computed, ref } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useMediaQuery } from "@vueuse/core";
import { LayoutDashboard, Users, CheckSquare, BarChart3, UserCog, Settings, LogOut, Sun, X } from "lucide-vue-next";
import { useUIStore } from "@/stores/ui";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { type RouteName } from "@/lib/seeds";
import BrandLockup from "@/components/common/BrandLockup.vue";
import SidebarItem from "./SidebarItem.vue";

const ui = useUIStore();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const router = useRouter();
const route = useRoute();

const isDesktop = useMediaQuery("(min-width: 769px)");
// 折叠态内容只在桌面生效；移动端永远展示完整侧栏（off-canvas 滑出）
const collapsed = computed(() => ui.sidebarCollapsed && isDesktop.value);

const allItems: Record<RouteName, { name: RouteName; label: string; icon: any; to: string }> = {
  dashboard: { name: "dashboard", label: "工作台", icon: LayoutDashboard, to: "/dashboard" },
  customers: { name: "customers", label: "客户管理", icon: Users, to: "/customers" },
  detail: { name: "detail", label: "客户档案", icon: Users, to: "/customers" },
  tasks: { name: "tasks", label: "任务中心", icon: CheckSquare, to: "/tasks" },
  analytics: { name: "analytics", label: "经营分析", icon: BarChart3, to: "/analytics" },
  users: { name: "users", label: "用户管理", icon: UserCog, to: "/users" },
  settings: { name: "settings", label: "系统设置", icon: Settings, to: "/settings" },
};
const navigationOrder: RouteName[] = ["dashboard", "analytics", "customers", "tasks", "users", "settings"];
const routePermissions: Partial<Record<RouteName, string[]>> = {
  analytics: ["analytics.view"],
  customers: ["customers.view_all", "customer_pool.manage", "customer_detail.view"],
  tasks: ["tasks.view_all", "tasks.execute"],
  users: ["users.manage"],
  settings: ["settings.view", "ops.view", "sync.manage"],
};

function canSeeRoute(name: RouteName) {
  const role = auth.role;
  if (!role || name === "detail") return false;
  if (role === "owner" || name === "dashboard") return true;
  const required = routePermissions[name] || [];
  return required.length === 0 || required.some((permission) => workspace.roleHasPermission(role, permission));
}

const navItems = computed(() => {
  return navigationOrder.filter(canSeeRoute).map((name) => allItems[name]);
});

const currentName = computed(() => String(route.name || ""));

function isActive(name: string) {
  if (name === "customers") return currentName.value === "customers" || currentName.value === "customer-detail";
  return currentName.value === name;
}

const signingOut = ref(false);
async function logout() {
  if (signingOut.value) return;
  signingOut.value = true;
  try {
    const result = await authApi.logout();
    if (!result?.ok) throw new Error();
  } catch {
    signingOut.value = false;
    ui.flash("未能退出，请检查网络后重试。当前会话仍可能有效。", "danger");
    return;
  }
  auth.clear();
  workspace.clearLocal();
  ui.closeMobileSidebar();
  await router.replace({ name: "login" });
}
</script>

<template>
  <aside
    class="sidebar"
    :class="{ 'is-open': ui.mobileSidebarOpen, 'is-compact': collapsed }"
    aria-label="主导航"
    @keydown.esc="ui.closeMobileSidebar()"
  >
    <button
      class="text-left"
      :title="collapsed ? '展开侧边栏' : '收起侧边栏'"
      @click="isDesktop ? ui.toggleSidebar() : ui.closeMobileSidebar()"
    >
      <BrandLockup />
    </button>
    <button class="menu-toggle absolute right-2 top-3" aria-label="关闭侧边栏" @click="ui.closeMobileSidebar()">
      <X :size="16" />
    </button>
    <div v-if="!collapsed" class="org-mark">
      {{ workspace.meta.clinicName || "Rehab SCRM"
      }}<small v-if="workspace.meta.branchName" class="block text-xs mt-2 font-normal">{{
        workspace.meta.branchName
      }}</small>
    </div>
    <nav class="nav-list" aria-label="功能菜单">
      <SidebarItem
        v-for="item in navItems"
        :key="item.name"
        :to="item.to"
        :label="item.label"
        :icon="item.icon"
        :collapsed="collapsed"
        :active="isActive(item.name)"
      />
    </nav>

    <div class="sidebar-footer">
      <button
        class="sidebar-action"
        aria-label="切换主题"
        @click="ui.setThemeMode(ui.resolvedTheme === 'dark' ? 'light' : 'dark')"
      >
        <Sun /><span>切换主题</span>
      </button>
      <button class="sidebar-action" aria-label="退出登录" :disabled="signingOut" @click="logout">
        <LogOut /><span>{{ signingOut ? "退出中…" : "退出登录" }}</span>
      </button>
    </div>
  </aside>
</template>
