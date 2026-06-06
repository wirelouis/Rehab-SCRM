import { createRouter, createWebHashHistory } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { useWorkspaceStore } from "@/stores/workspace";
import type { Role } from "@/lib/seeds";

declare module "vue-router" {
  interface RouteMeta {
    public?: boolean;
    role?: Role;
    permission?: string;
    permissionAny?: string[];
    title?: string;
  }
}

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/login",
      component: () => import("@/layouts/AuthLayout.vue"),
      children: [
        {
          path: "",
          name: "login",
          meta: { public: true, title: "登录" },
          component: () => import("@/views/LoginView.vue"),
        },
      ],
    },
    {
      path: "/",
      component: () => import("@/layouts/AppLayout.vue"),
      children: [
        { path: "", redirect: "/dashboard" },
        {
          path: "dashboard",
          name: "dashboard",
          meta: { title: "工作台" },
          component: () => import("@/views/DashboardView.vue"),
        },
        {
          path: "customers",
          name: "customers",
          meta: {
            title: "客户管理",
            permissionAny: ["customers.view_all", "customer_pool.manage", "customer_detail.view"],
          },
          component: () => import("@/views/CustomersView.vue"),
        },
        {
          path: "customers/:id",
          name: "customer-detail",
          meta: {
            title: "客户档案",
            permissionAny: ["customers.view_all", "customer_pool.manage", "customer_detail.view"],
          },
          component: () => import("@/views/CustomerDetailView.vue"),
        },
        {
          path: "tasks",
          name: "tasks",
          meta: { title: "任务中心", permissionAny: ["tasks.view_all", "tasks.execute"] },
          component: () => import("@/views/TasksView.vue"),
        },
        {
          path: "analytics",
          name: "analytics",
          meta: { title: "经营分析", permission: "analytics.view" },
          component: () => import("@/views/AnalyticsView.vue"),
        },
        {
          path: "users",
          name: "users",
          meta: { title: "用户管理", permission: "users.manage" },
          component: () => import("@/views/UsersView.vue"),
        },
        {
          path: "settings",
          name: "settings",
          meta: { title: "系统设置", permissionAny: ["settings.view", "ops.view", "sync.manage"] },
          component: () => import("@/views/SettingsView.vue"),
        },
      ],
    },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  const ui = useUIStore();
  const workspace = useWorkspaceStore();
  if (auth.status === "idle" || auth.isChecking) {
    await auth.ensureSession();
  }
  if (!auth.isAuthenticated && !to.meta.public) {
    return { name: "login", query: { redirect: to.fullPath } };
  }
  if (auth.isAuthenticated && to.meta.public) {
    return { name: "dashboard" };
  }
  if (to.meta.role && auth.role !== to.meta.role) {
    ui.flash("当前角色无权限访问该页面", "danger");
    return { name: "dashboard" };
  }
  if (to.meta.permission && auth.role) {
    if (auth.role !== "owner" && !workspace.roleHasPermission(auth.role, to.meta.permission)) {
      ui.flash("当前角色无权限访问该页面", "danger");
      return { name: "dashboard" };
    }
  }
  if (to.meta.permissionAny && auth.role) {
    const allowed = to.meta.permissionAny.some((permission) => workspace.roleHasPermission(auth.role!, permission));
    if (auth.role !== "owner" && !allowed) {
      ui.flash("当前角色无权限访问该页面", "danger");
      return { name: "dashboard" };
    }
  }
  return true;
});
