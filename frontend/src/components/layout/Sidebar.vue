<script setup lang="ts">
import { computed } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useMediaQuery } from "@vueuse/core";
import {
  LayoutDashboard,
  Users,
  CheckSquare,
  BarChart3,
  UserCog,
  Settings,
  LogOut,
  ChevronsLeft,
  ChevronsRight,
  X,
} from "lucide-vue-next";
import { useUIStore } from "@/stores/ui";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { roleMeta, type RouteName } from "@/lib/seeds";
import { cn } from "@/lib/utils";
import SidebarItem from "./SidebarItem.vue";

const ui = useUIStore();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const router = useRouter();
const route = useRoute();

const isDesktop = useMediaQuery("(min-width: 1024px)");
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

function logout() {
  auth.clear();
  workspace.clearLocal();
  router.push({ name: "login" });
}
</script>

<template>
  <aside
    :class="
      cn(
        'flex h-screen flex-col border-r border-border bg-card',
        'fixed inset-y-0 left-0 z-50 w-64 transition-transform duration-200',
        ui.mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full',
        'lg:sticky lg:top-0 lg:z-auto lg:translate-x-0 lg:transition-[width]',
        ui.sidebarCollapsed ? 'lg:w-16' : 'lg:w-64'
      )
    "
    role="navigation"
    aria-label="主导航"
  >
    <div class="flex h-16 items-center justify-between border-b border-border px-4">
      <Transition
        enter-active-class="transition-opacity duration-150"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-150"
        leave-to-class="opacity-0"
        mode="out-in"
      >
        <div v-if="!collapsed" class="flex min-w-0 items-center gap-3">
          <div
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-foreground font-bold text-base"
            aria-hidden="true"
          >
            R
          </div>
          <div class="min-w-0">
            <div class="truncate text-sm font-medium text-foreground leading-snug">
              {{ workspace.meta.clinicName.slice(0, 6) || "Rehab" }}
            </div>
            <div class="truncate text-[11px] text-muted-foreground leading-relaxed">
              {{ workspace.meta.branchName }}
            </div>
          </div>
        </div>
        <div
          v-else
          class="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-brand-foreground font-bold text-base"
          aria-hidden="true"
        >
          R
        </div>
      </Transition>

      <!-- 桌面：折叠开关 -->
      <button
        v-if="!collapsed"
        type="button"
        class="hidden rounded-lg p-2 text-muted-foreground transition-colors duration-200 hover:bg-muted hover:text-foreground lg:block"
        :aria-label="'收起侧边栏'"
        @click="ui.toggleSidebar()"
      >
        <ChevronsLeft class="h-4 w-4" aria-hidden="true" />
      </button>
      <!-- 移动：关闭 -->
      <button
        type="button"
        class="rounded-lg p-2 text-muted-foreground transition-colors duration-200 hover:bg-muted hover:text-foreground lg:hidden"
        aria-label="关闭侧边栏"
        @click="ui.closeMobileSidebar()"
      >
        <X class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>

    <button
      v-if="collapsed"
      type="button"
      class="mx-auto my-3 hidden rounded-lg p-2 text-muted-foreground transition-colors duration-200 hover:bg-muted hover:text-foreground lg:block"
      aria-label="展开侧边栏"
      @click="ui.toggleSidebar()"
    >
      <ChevronsRight class="h-4 w-4" aria-hidden="true" />
    </button>

    <nav class="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="功能导航">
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

    <div class="border-t border-border p-4">
      <Transition
        enter-active-class="transition-opacity duration-150"
        enter-from-class="opacity-0"
        leave-active-class="transition-opacity duration-150"
        leave-to-class="opacity-0"
        mode="out-in"
      >
        <div v-if="!collapsed" class="space-y-3">
          <div class="rounded-xl bg-muted/40 p-4 transition-colors duration-200 hover:bg-muted/60">
            <div class="text-sm font-medium text-foreground">{{ auth.user?.name }}</div>
            <div class="mt-1 text-xs text-muted-foreground leading-relaxed">
              {{ auth.user?.title }} · {{ auth.role ? roleMeta[auth.role].label : "" }}
            </div>
          </div>
          <button
            type="button"
            class="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-medium text-muted-foreground transition-colors duration-200 hover:bg-destructive/10 hover:text-destructive"
            @click="logout"
          >
            <LogOut class="h-3.5 w-3.5" aria-hidden="true" />
            退出登录
          </button>
        </div>
        <button
          v-else
          type="button"
          class="mx-auto flex h-9 w-9 items-center justify-center rounded-xl text-muted-foreground transition-colors duration-200 hover:bg-destructive/10 hover:text-destructive"
          aria-label="退出登录"
          @click="logout"
        >
          <LogOut class="h-4 w-4" aria-hidden="true" />
        </button>
      </Transition>
    </div>
  </aside>
</template>
