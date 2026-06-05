export const STORAGE_KEY = "rehab_scrm_vue_workspace_v2_shell";

export type Role = "owner" | "operations" | "therapist";
export type ThemeMode = "light" | "dark" | "system";
export type RouteName = "dashboard" | "customers" | "detail" | "tasks" | "analytics" | "users" | "settings";

export const routeMeta: Record<RouteName, string> = {
  dashboard: "工作台",
  customers: "客户管理",
  detail: "客户档案",
  tasks: "任务中心",
  analytics: "经营分析",
  users: "用户管理",
  settings: "系统设置",
};

export const roleMeta: Record<Role, { label: string; tone: string; nav: RouteName[]; dashboardTitle: string }> = {
  owner: {
    label: "老板/管理员",
    tone: "amber",
    nav: ["dashboard", "analytics", "customers", "tasks", "users", "settings"],
    dashboardTitle: "经营驾驶舱",
  },
  operations: {
    label: "运营人员",
    tone: "cyan",
    nav: ["dashboard", "customers", "tasks", "users", "settings"],
    dashboardTitle: "运营工作台",
  },
  therapist: {
    label: "康复治疗师",
    tone: "violet",
    nav: ["dashboard", "customers", "tasks", "users", "settings"],
    dashboardTitle: "治疗工作台",
  },
};

export const roleDescriptions: Record<Role, { summary: string; scope: string; example: string }> = {
  owner: {
    summary: "负责系统设置、团队账号、权限配置和经营数据。",
    scope: "适合门店负责人或受托管理员。",
    example: "通常只有 1-2 个账号。",
  },
  operations: {
    summary: "负责客户跟进、回访提醒、续费沟通和任务执行。",
    scope: "适合前台、客服、运营或院长助理。",
    example: "可以处理客户池和日常跟进。",
  },
  therapist: {
    summary: "负责治疗计划、复诊安排、康复反馈和客户记录。",
    scope: "适合康复治疗师、评估师或训练师。",
    example: "通常只看与自己相关的客户和任务。",
  },
};

export const stageOptions = ["初诊建档", "适应期", "改善期", "巩固期", "续费沟通"] as const;
export const statusOptions = ["待跟进", "治疗中", "待续费", "高风险", "已预约"] as const;
export const renewalIntentOptions = ["未评估", "暂无意向", "观望中", "有意向", "高意向", "已续费", "已拒绝"] as const;
export const taskTypeOptions = [
  "客户跟进",
  "客户回访",
  "复诊/治疗提醒",
  "治疗记录复盘",
  "续费沟通",
  "风险处理",
] as const;

export type Stage = (typeof stageOptions)[number];
export type Status = (typeof statusOptions)[number];

export const permissionCatalog = [
  {
    id: "analytics",
    label: "经营分析",
    items: [{ id: "analytics.view", label: "查看经营分析" }],
  },
  {
    id: "customers",
    label: "客户",
    items: [
      { id: "customers.view_all", label: "查看全部客户" },
      { id: "customer_pool.manage", label: "管理客户池" },
      { id: "customer_detail.view", label: "查看客户档案" },
    ],
  },
  {
    id: "tasks",
    label: "任务",
    items: [
      { id: "tasks.view_all", label: "查看全部任务" },
      { id: "tasks.execute", label: "执行任务" },
    ],
  },
  {
    id: "therapy",
    label: "治疗",
    items: [
      { id: "therapy.schedule", label: "排程治疗" },
      { id: "followup.record", label: "记录跟进" },
      { id: "rehab.feedback", label: "康复反馈" },
      { id: "plan.manage", label: "管理方案" },
    ],
  },
  {
    id: "outreach",
    label: "外联",
    items: [
      { id: "outreach.manage", label: "外联管理" },
      { id: "risk.manage", label: "风险管理" },
    ],
  },
  {
    id: "system",
    label: "系统",
    items: [
      { id: "users.manage", label: "用户管理" },
      { id: "permissions.manage", label: "权限管理" },
      { id: "ai.manage", label: "AI 管理" },
      { id: "ai.generate", label: "AI 生成" },
      { id: "sync.manage", label: "同步管理" },
      { id: "ops.view", label: "查看运维状态" },
      { id: "settings.view", label: "查看设置" },
    ],
  },
];

export const defaultRolePermissions: Record<Role, string[]> = {
  owner: [
    "analytics.view",
    "customers.view_all",
    "tasks.view_all",
    "users.manage",
    "permissions.manage",
    "ai.manage",
    "sync.manage",
    "ops.view",
    "settings.view",
  ],
  operations: [
    "customer_pool.manage",
    "tasks.execute",
    "outreach.manage",
    "risk.manage",
    "ai.generate",
    "settings.view",
  ],
  therapist: [
    "therapy.schedule",
    "followup.record",
    "rehab.feedback",
    "plan.manage",
    "customer_detail.view",
    "tasks.execute",
    "settings.view",
  ],
};

export function priorityTone(priority: string): "danger" | "warn" | "info" | "slate" {
  if (priority === "critical") return "danger";
  if (priority === "high") return "warn";
  if (priority === "medium") return "info";
  return "slate";
}

export function statusTone(status: string): string {
  const map: Record<string, string> = {
    待跟进: "amber",
    治疗中: "cyan",
    待续费: "violet",
    高风险: "rose",
    已预约: "emerald",
  };
  return map[status] || "slate";
}

export function stageRate(stage: string): number {
  const map: Record<string, number> = {
    初诊建档: 18,
    适应期: 36,
    改善期: 58,
    巩固期: 78,
    续费沟通: 92,
  };
  return map[stage] ?? 24;
}

export function riskTone(level: number): "ok" | "info" | "warn" | "danger" {
  if (level <= 1) return "ok";
  if (level === 2) return "info";
  if (level === 3) return "warn";
  return "danger";
}

export function riskLabel(level: number): string {
  if (level <= 1) return "稳定";
  if (level === 2) return "关注";
  if (level === 3) return "中风险";
  return "高风险";
}
