import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import {
  STORAGE_KEY,
  defaultRolePermissions,
  roleMeta,
  stageOptions,
  stageRate,
  taskTypeOptions,
  type Role,
  type Stage,
  type Status,
} from "@/lib/seeds";
import { addDays, today, now, daysUntil } from "@/composables/useDates";
import { deepClone, makeId } from "@/lib/utils";
import * as workspaceApi from "@/api/workspace";
import type { PaginatedResponse, WorkspaceOverview } from "@/api/workspace";
import { ApiError, NoBackendError } from "@/api/client";

export interface Followup {
  id: string;
  date: string;
  type: string;
  summary: string;
  progress: string;
  attention: string;
  feeling: string;
  plan: string;
}

export interface Customer {
  id: string;
  name: string;
  gender: string;
  age: number;
  phone: string;
  source: string;
  stage: Stage;
  status: Status;
  riskLevel: number;
  issue: string;
  assessment: string;
  goal: string;
  contraindications: string;
  nextFollowupDate: string;
  nextTreatmentDate: string;
  tags: string[];
  operationsOwnerId: string;
  therapistId: string;
  packageValue: number;
  expectedRenewalValue: number;
  renewalIntent: string;
  riskReason: string;
  lastVisit: string;
  adherence: string;
  intentScore: number;
  summary: string;
  memberMessage: string;
  teamPlan: string;
  ai?: { insight: string; memberMessage: string; teamPlan: string; updatedAt: string };
  followups: Followup[];
}

export interface Task {
  id: string;
  customerId: string;
  title: string;
  type: string;
  dueDate: string;
  priority: "critical" | "high" | "medium" | "low";
  status: "open" | "done";
  assignedRole: Role;
  assignedUserId: string;
  note: string;
  createdAt: string;
  completedAt: string;
  nextStep?: string;
  reason?: string;
}

export interface Activity {
  id: string;
  date: string;
  type: string;
  customerId: string;
  actor: string;
  content: string;
}

export interface CustomerReminder {
  key: string;
  tone: "ok" | "info" | "warn" | "danger";
  label: string;
  detail: string;
}

export interface WorkspaceUser {
  id: string;
  account: string;
  password?: string;
  name: string;
  title: string;
  role: Role;
}

export interface OnboardingState {
  permissionsReviewedAt: string;
  permissionsChangedAt: string;
  completedAt: string;
  updatedAt: string;
}

export interface WorkspaceData {
  meta: {
    clinicName: string;
    branchName: string;
    servicePhone: string;
    address: string;
    lastSavedAt: string;
  };
  sync: {
    mode: "local" | "remote";
    apiBase: string;
    workspaceCode: string;
    backendConnected: boolean;
    lastSyncedAt: string;
  };
  ai: {
    enabled: boolean;
    baseUrl: string;
    model: string;
    apiKey: string;
    temperature: number;
    lastCheckedAt: string;
  };
  permissions: Record<Role, string[]>;
  onboarding: OnboardingState;
  users: WorkspaceUser[];
  customers: Customer[];
  tasks: Task[];
  activities: Activity[];
}

function buildDefault(): WorkspaceData {
  return {
    meta: {
      clinicName: "",
      branchName: "",
      servicePhone: "",
      address: "",
      lastSavedAt: "",
    },
    sync: {
      mode: "local",
      apiBase: (import.meta.env.VITE_API_BASE || "/api").trim(),
      workspaceCode: "",
      backendConnected: false,
      lastSyncedAt: "",
    },
    ai: {
      enabled: false,
      baseUrl: "https://api.openai.com/v1",
      model: "",
      apiKey: "",
      temperature: 0.4,
      lastCheckedAt: "",
    },
    permissions: {
      owner: [...defaultRolePermissions.owner],
      operations: [...defaultRolePermissions.operations],
      therapist: [...defaultRolePermissions.therapist],
    },
    onboarding: {
      permissionsReviewedAt: "",
      permissionsChangedAt: "",
      completedAt: "",
      updatedAt: "",
    },
    users: [],
    customers: [],
    tasks: [],
    activities: [],
  };
}

function normalizeWorkspace(input?: Partial<WorkspaceData> | null): WorkspaceData {
  const defaults = buildDefault();
  const next = { ...defaults, ...(input || {}) } as WorkspaceData;
  next.meta = { ...defaults.meta, ...(input?.meta || {}) };
  next.sync = { ...defaults.sync, ...(input?.sync || {}) };
  next.ai = { ...defaults.ai, ...(input?.ai || {}) };
  next.permissions = { ...defaults.permissions, ...(input?.permissions || {}) };
  next.onboarding = { ...defaults.onboarding, ...(input?.onboarding || {}) };
  next.users = Array.isArray(input?.users) ? input.users : [];
  next.customers = Array.isArray(input?.customers) ? input.customers.map(normalizeCustomer) : [];
  next.tasks = Array.isArray(input?.tasks) ? input.tasks.map(normalizeTask) : [];
  next.activities = Array.isArray(input?.activities) ? input.activities : [];
  return next;
}

function normalizeFollowup(input: Partial<Followup> & { content?: string } = {}): Followup {
  return {
    id: input.id || makeId("followup"),
    date: input.date || today(),
    type: input.type || "跟进记录",
    summary: input.summary || input.content || "",
    progress: input.progress || "",
    attention: input.attention || "",
    feeling: input.feeling || "",
    plan: input.plan || "",
  };
}

function normalizeTaskType(type?: string) {
  const value = (type || "").trim();
  if ((taskTypeOptions as readonly string[]).includes(value)) return value;
  const legacyMap: Record<string, string> = {
    跟进: "客户跟进",
    回访: "客户回访",
    回访跟进: "客户回访",
    回访排期: "客户回访",
    复诊提醒: "复诊/治疗提醒",
    治疗复盘: "治疗记录复盘",
    训练复盘: "治疗记录复盘",
    续费跟进: "续费沟通",
  };
  return legacyMap[value] || "客户跟进";
}

function normalizeCustomer(input: Partial<Customer> = {}): Customer {
  return {
    id: input.id || makeId("customer"),
    name: input.name || "",
    gender: input.gender || "",
    age: Number(input.age) || 0,
    phone: input.phone || "",
    source: input.source || "",
    stage: input.stage || "初诊建档",
    status: input.status || "待跟进",
    riskLevel: Number(input.riskLevel) || 1,
    issue: input.issue || "",
    assessment: input.assessment || "",
    goal: input.goal || "",
    contraindications: input.contraindications || "",
    nextFollowupDate: input.nextFollowupDate || "",
    nextTreatmentDate: input.nextTreatmentDate || "",
    tags: Array.isArray(input.tags) ? input.tags : [],
    operationsOwnerId: input.operationsOwnerId || "",
    therapistId: input.therapistId || "",
    packageValue: Number(input.packageValue) || 0,
    expectedRenewalValue: Number(input.expectedRenewalValue) || 0,
    renewalIntent: input.renewalIntent || "",
    riskReason: input.riskReason || "",
    lastVisit: input.lastVisit || "",
    adherence: input.adherence || "",
    intentScore: Number(input.intentScore) || 0,
    summary: input.summary || "",
    memberMessage: input.memberMessage || "",
    teamPlan: input.teamPlan || "",
    ai: input.ai || { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
    followups: Array.isArray(input.followups) ? input.followups.map(normalizeFollowup) : [],
  };
}

function normalizeTask(input: Partial<Task> = {}): Task {
  return {
    id: input.id || makeId("task"),
    customerId: input.customerId || "",
    title: input.title || "",
    type: normalizeTaskType(input.type),
    dueDate: input.dueDate || today(),
    priority: input.priority || "medium",
    status: input.status || "open",
    assignedRole: input.assignedRole || "operations",
    assignedUserId: input.assignedUserId || "",
    note: input.note || "",
    createdAt: input.createdAt || now(),
    completedAt: input.completedAt || "",
    nextStep: input.nextStep || "",
    reason: input.reason || "",
  };
}

function normalizeOverview(input?: WorkspaceOverview | null): WorkspaceOverview | null {
  if (!input?.customers || !input?.tasks) return null;
  const focus = input.customers.focus || {};
  return {
    directory: input.directory,
    customers: {
      interestedCount: input.customers.interestedCount,
      unassessedCount: input.customers.unassessedCount,
      total: Number(input.customers.total) || 0,
      highRiskCount: Number(input.customers.highRiskCount) || 0,
      renewalCount: Number(input.customers.renewalCount) || 0,
      focusCount: Number(input.customers.focusCount) || 0,
      followupDueCount: Number(input.customers.followupDueCount) || 0,
      treatmentDueCount: Number(input.customers.treatmentDueCount) || 0,
      staleFollowupCount: Number(input.customers.staleFollowupCount) || 0,
      metrics: {
        count: Number(input.customers.metrics?.count) || 0,
        avgIntent: Number(input.customers.metrics?.avgIntent) || 0,
        highRiskPct: Number(input.customers.metrics?.highRiskPct) || 0,
        avgStage: Number(input.customers.metrics?.avgStage) || 0,
      },
      stageDistribution: { ...(input.customers.stageDistribution || {}) },
      recentTrend: Array.isArray(input.customers.recentTrend) ? input.customers.recentTrend : [],
      focus: {
        highRisk: Array.isArray(focus.highRisk) ? focus.highRisk.map(normalizeCustomer) : [],
        renewal: Array.isArray(focus.renewal) ? focus.renewal.map(normalizeCustomer) : [],
        followupDue: Array.isArray(focus.followupDue) ? focus.followupDue.map(normalizeCustomer) : [],
        treatmentDue: Array.isArray(focus.treatmentDue) ? focus.treatmentDue.map(normalizeCustomer) : [],
        staleFollowup: Array.isArray(focus.staleFollowup) ? focus.staleFollowup.map(normalizeCustomer) : [],
        operations: Array.isArray(focus.operations) ? focus.operations.map(normalizeCustomer) : [],
        therapistTreatments: Array.isArray(focus.therapistTreatments)
          ? focus.therapistTreatments.map(normalizeCustomer)
          : [],
      },
    },
    tasks: {
      openCount: Number(input.tasks.openCount) || 0,
      doneCount: Number(input.tasks.doneCount) || 0,
      todayOpenCount: Number(input.tasks.todayOpenCount) || 0,
      weekOpenCount: Number(input.tasks.weekOpenCount) || 0,
      overdueOpenCount: Number(input.tasks.overdueOpenCount) || 0,
      today: Array.isArray(input.tasks.today) ? input.tasks.today.map(normalizeTask) : [],
      overdue: Array.isArray(input.tasks.overdue) ? input.tasks.overdue.map(normalizeTask) : [],
      upcoming: Array.isArray(input.tasks.upcoming) ? input.tasks.upcoming.map(normalizeTask) : [],
      completionByUser: Array.isArray(input.tasks.completionByUser) ? input.tasks.completionByUser : [],
    },
  };
}

const DEFAULT_REMOTE_PAGE_SIZE = 20;

function emptyPage<T>(pageSize = DEFAULT_REMOTE_PAGE_SIZE): PaginatedResponse<T> {
  return { items: [], total: 0, page: 1, pageSize };
}

async function optionalForbiddenPage<T>(
  loader: () => Promise<PaginatedResponse<T>>,
  pageSize = DEFAULT_REMOTE_PAGE_SIZE
) {
  try {
    return await loader();
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return emptyPage<T>(pageSize);
    throw error;
  }
}

function priorityRank(priority: Task["priority"]): number {
  const map = { critical: 0, high: 1, medium: 2, low: 3 };
  return map[priority] ?? 4;
}

function compareTasks(left: Task, right: Task): number {
  const dl = new Date(left.dueDate + "T00:00:00").getTime();
  const dr = new Date(right.dueDate + "T00:00:00").getTime();
  if (dl !== dr) return dl - dr;
  return priorityRank(left.priority) - priorityRank(right.priority);
}

function uniqueCustomers(items: Customer[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function nextTaskSeed(task: Task, customer: Customer | undefined): Partial<Task> | null {
  if (!customer) return null;
  if (task.type === "客户回访") {
    return {
      customerId: customer.id,
      title: "整理本次回访后的治疗记录",
      type: "治疗记录复盘",
      dueDate: addDays(today(), 3),
      priority: "medium",
      assignedRole: "therapist",
      note: "回访后整理客户反馈、训练完成情况和下一次治疗重点。",
    };
  }
  if (task.type === "续费沟通") {
    return {
      customerId: customer.id,
      title: "确认续费方案",
      type: "续费沟通",
      dueDate: addDays(today(), 2),
      priority: "high",
      assignedRole: "operations",
      note: "确认续费方案并安排签约。",
    };
  }
  return null;
}

export const useWorkspaceStore = defineStore("workspace", () => {
  const data = ref<WorkspaceData>(buildDefault());
  const overview = ref<WorkspaceOverview | null>(null);
  const remoteLists = ref({
    customers: { total: 0, page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, loading: false },
    tasks: { total: 0, page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, loading: false },
    users: { total: 0, page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, loading: false },
  });
  let customerLoadSeq = 0;
  let taskLoadSeq = 0;
  let userLoadSeq = 0;
  let overviewSeq = 0;

  function load() {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (!cached) return;
      const parsed = JSON.parse(cached);
      data.value = normalizeWorkspace(parsed);
    } catch {
      /* ignore */
    }
  }

  function persist() {
    try {
      if (data.value.sync.backendConnected) {
        // A remote session must never restore a previous user's working set.
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ sync: { apiBase: data.value.sync.apiBase } }));
        return;
      }
      const snapshot = JSON.parse(JSON.stringify(data.value));
      // Strip sensitive fields before writing to localStorage
      if (snapshot.users) {
        snapshot.users = snapshot.users.map((u: any) => {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { password: _pw, ...safe } = u;
          return safe;
        });
      }
      if (snapshot.ai && snapshot.ai.apiKey) {
        snapshot.ai.apiKey = "";
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      /* ignore */
    }
  }

  watch(data, persist, { deep: true });

  // --- getters
  const customers = computed(() => data.value.customers);
  const tasks = computed(() => data.value.tasks);
  const activities = computed(() => data.value.activities);
  const users = computed(() => data.value.users);
  const sync = computed(() => data.value.sync);
  const meta = computed(() => data.value.meta);
  const permissions = computed(() => data.value.permissions);
  const onboarding = computed(() => data.value.onboarding);

  const customerById = (id: string) => data.value.customers.find((c) => c.id === id);
  const teamMembers = computed(() => overview.value?.directory?.members ?? users.value);
  const userById = (id: string) => teamMembers.value.find((u) => u.id === id);
  const customerDirectory = computed(() => {
    const names = new Map((overview.value?.directory?.customers ?? []).map((c) => [c.id, c.name]));
    for (const c of customers.value) names.set(c.id, c.name);
    return names;
  });
  const customerName = (id: string) => customerDirectory.value.get(id);

  const openTasks = computed(() =>
    data.value.tasks
      .filter((t) => t.status === "open")
      .slice()
      .sort(compareTasks)
  );
  const overdueTasks = computed(() =>
    openTasks.value.filter(
      (t) => new Date(t.dueDate + "T00:00:00").getTime() < new Date(today() + "T00:00:00").getTime()
    )
  );
  const todayTasks = computed(() => openTasks.value.filter((t) => t.dueDate === today()));
  const highRiskCustomers = computed(() => data.value.customers.filter((c) => c.riskLevel >= 4));
  const renewalCustomers = computed(() =>
    data.value.customers.filter(
      (c) => c.status === "待续费" || ["有意向", "高意向", "观望中"].includes(c.renewalIntent)
    )
  );
  const followupDueCustomers = computed(() =>
    data.value.customers.filter((c) => c.nextFollowupDate && daysUntil(c.nextFollowupDate) <= 1)
  );
  const treatmentDueCustomers = computed(() =>
    data.value.customers.filter((c) => c.nextTreatmentDate && daysUntil(c.nextTreatmentDate) <= 1)
  );
  const staleFollowupCustomers = computed(() =>
    data.value.customers.filter((c) => {
      const lastTouch = c.followups[0]?.date || c.lastVisit;
      if (!lastTouch) return false;
      return Math.abs(Math.min(0, daysUntil(lastTouch))) >= 14;
    })
  );

  const stageDistribution = computed(() => {
    const map: Record<string, number> = {};
    data.value.customers.forEach((c) => {
      map[c.stage] = (map[c.stage] || 0) + 1;
    });
    return map;
  });

  const customerOverview = computed<WorkspaceOverview["customers"]>(() => {
    if (data.value.sync.backendConnected && overview.value?.customers) return overview.value.customers;

    const total = data.value.customers.length;
    const fullStageDistribution = Object.fromEntries(
      stageOptions.map((stage) => [stage, stageDistribution.value[stage] || 0])
    );
    const trendStart = addDays(today(), -29);
    const recentTrend = Array.from({ length: 30 }, (_, index) => {
      const date = addDays(trendStart, index);
      return {
        date,
        label: date.slice(5),
        value: data.value.customers.filter((customer) => customer.lastVisit === date).length,
      };
    });
    const focusCustomers = uniqueCustomers([
      ...followupDueCustomers.value,
      ...staleFollowupCustomers.value,
      ...renewalCustomers.value,
      ...highRiskCustomers.value,
    ]);
    const therapistTreatments = data.value.customers
      .filter((customer) => customer.nextTreatmentDate && customer.nextTreatmentDate >= today())
      .slice(0, 6);
    const highRiskCount = highRiskCustomers.value.length;

    return {
      total,
      highRiskCount,
      renewalCount: renewalCustomers.value.length,
      interestedCount: customers.value.filter((c) => ["有意向", "高意向"].includes(c.renewalIntent)).length,
      unassessedCount: customers.value.filter((c) => !c.renewalIntent || c.renewalIntent === "未评估").length,
      focusCount: focusCustomers.length,
      followupDueCount: followupDueCustomers.value.length,
      treatmentDueCount: treatmentDueCustomers.value.length,
      staleFollowupCount: staleFollowupCustomers.value.length,
      metrics: {
        count: total,
        avgIntent: total
          ? Math.round(data.value.customers.reduce((sum, customer) => sum + (customer.intentScore || 0), 0) / total)
          : 0,
        highRiskPct: total ? Math.round((highRiskCount / total) * 100) : 0,
        avgStage: total
          ? Math.round(
              Object.entries(fullStageDistribution).reduce((sum, [stage, count]) => sum + stageRate(stage) * count, 0) /
                total
            )
          : 0,
      },
      stageDistribution: fullStageDistribution,
      recentTrend,
      focus: {
        highRisk: highRiskCustomers.value.slice(0, 6),
        renewal: renewalCustomers.value.slice(0, 6),
        followupDue: followupDueCustomers.value.slice(0, 6),
        treatmentDue: treatmentDueCustomers.value.slice(0, 6),
        staleFollowup: staleFollowupCustomers.value.slice(0, 6),
        operations: focusCustomers.slice(0, 6),
        therapistTreatments,
      },
    };
  });

  const taskOverview = computed<WorkspaceOverview["tasks"]>(() => {
    if (data.value.sync.backendConnected && overview.value?.tasks) return overview.value.tasks;

    const weekOpenCount = openTasks.value.filter((task) => {
      const dueInDays = daysUntil(task.dueDate);
      return dueInDays >= 0 && dueInDays < 7;
    }).length;
    const completionByUser = data.value.users
      .map((user) => {
        const mine = data.value.tasks.filter((task) => task.assignedUserId === user.id);
        const done = mine.filter((task) => task.status === "done").length;
        return {
          userId: user.id,
          name: user.name,
          done,
          total: mine.length,
          rate: mine.length ? Math.round((done / mine.length) * 100) : 0,
        };
      })
      .filter((row) => row.total > 0)
      .sort((left, right) => right.rate - left.rate);

    return {
      openCount: openTasks.value.length,
      doneCount: data.value.tasks.filter((task) => task.status === "done").length,
      todayOpenCount: todayTasks.value.length,
      weekOpenCount,
      overdueOpenCount: overdueTasks.value.length,
      today: todayTasks.value.slice(0, 6),
      overdue: overdueTasks.value.slice(0, 6),
      upcoming: openTasks.value.filter((task) => task.dueDate > today()).slice(0, 6),
      completionByUser,
    };
  });

  function customerReminders(customer: Customer): CustomerReminder[] {
    const list: CustomerReminder[] = [];
    if (customer.lastVisit) {
      const daysFromVisit = Math.abs(Math.min(0, daysUntil(customer.lastVisit)));
      if (daysFromVisit >= 14) {
        list.push({
          key: "long-no-followup",
          tone: daysFromVisit >= 21 ? "danger" : "warn",
          label: `${daysFromVisit} 天未跟进`,
          detail: "建议确认客户训练反馈和到店意愿",
        });
      }
    }
    if (customer.nextFollowupDate) {
      const diff = daysUntil(customer.nextFollowupDate);
      if (diff < 0)
        list.push({ key: "followup-overdue", tone: "danger", label: "跟进已逾期", detail: customer.nextFollowupDate });
      else if (diff <= 1)
        list.push({ key: "followup-due", tone: "warn", label: "跟进临近", detail: customer.nextFollowupDate });
    }
    if (customer.nextTreatmentDate) {
      const diff = daysUntil(customer.nextTreatmentDate);
      if (diff < 0)
        list.push({
          key: "treatment-overdue",
          tone: "danger",
          label: "复诊/治疗已逾期",
          detail: customer.nextTreatmentDate,
        });
      else if (diff <= 1)
        list.push({ key: "treatment-due", tone: "info", label: "复诊/治疗临近", detail: customer.nextTreatmentDate });
    }
    const overdueCount = data.value.tasks.filter(
      (task) => task.customerId === customer.id && task.status === "open" && daysUntil(task.dueDate) < 0
    ).length;
    if (overdueCount > 0) {
      list.push({
        key: "task-overdue",
        tone: "danger",
        label: `${overdueCount} 个任务逾期`,
        detail: "请优先处理客户相关待办",
      });
    }
    if (customer.riskLevel >= 4 || customer.status === "高风险") {
      list.push({
        key: "high-risk",
        tone: "danger",
        label: "高风险客户",
        detail: customer.riskReason || "需要明确风险原因和处理动作",
      });
    }
    if (customer.status === "待续费" || ["有意向", "高意向"].includes(customer.renewalIntent)) {
      list.push({ key: "renewal", tone: "warn", label: "续费窗口", detail: customer.renewalIntent || "待续费" });
    }
    return list;
  }

  // --- actions
  function setSyncBase(apiBase: string, workspaceCode?: string) {
    data.value.sync.apiBase = apiBase;
    if (workspaceCode) data.value.sync.workspaceCode = workspaceCode;
  }

  function replaceAll(next: WorkspaceData) {
    data.value = normalizeWorkspace({ ...next, sync: { ...data.value.sync, ...next.sync } });
  }

  function applyRemoteConfig(next: {
    meta?: WorkspaceData["meta"];
    workspaceCode?: string;
    ai?: WorkspaceData["ai"];
    permissions?: WorkspaceData["permissions"];
    onboarding?: WorkspaceData["onboarding"];
  }) {
    if (next.meta) data.value.meta = { ...data.value.meta, ...next.meta };
    if (next.workspaceCode) data.value.sync.workspaceCode = next.workspaceCode;
    if (next.ai) data.value.ai = { ...data.value.ai, ...next.ai };
    if (next.permissions) data.value.permissions = next.permissions;
    if (next.onboarding) data.value.onboarding = { ...data.value.onboarding, ...next.onboarding };
  }

  async function fetchOverviewFromBackend() {
    const seq = ++overviewSeq;
    const result = await workspaceApi.getOverview();
    if (seq !== overviewSeq) return false;
    overview.value = normalizeOverview(result);
    return Boolean(overview.value);
  }

  async function loadOverviewFromBackend() {
    if (!data.value.sync.backendConnected) return false;
    return fetchOverviewFromBackend();
  }

  async function loadCustomerFromBackend(customerId: string) {
    const existing = customerById(customerId);
    if (existing || !data.value.sync.backendConnected) return existing;
    const loaded = normalizeCustomer(await workspaceApi.getCustomer(customerId));
    const index = data.value.customers.findIndex((customer) => customer.id === customerId);
    if (index === -1) data.value.customers.unshift(loaded);
    else data.value.customers[index] = loaded;
    return loaded;
  }

  async function addCustomer(customer: Omit<Customer, "id" | "followups" | "ai">) {
    // 如果后端已连接，直接调用 API
    if (data.value.sync.backendConnected) {
      try {
        const newCustomer = normalizeCustomer(await workspaceApi.createCustomer(customer));
        // 后端返回完整对象，直接添加到本地
        data.value.customers.unshift(newCustomer);
        data.value.activities.unshift({
          id: makeId("activity"),
          date: today(),
          type: "新建客户",
          customerId: newCustomer.id,
          actor: "系统",
          content: `新建客户：${newCustomer.name}`,
        });
        void loadOverviewFromBackend();
        return newCustomer;
      } catch (error) {
        console.error("Failed to create customer via API:", error);
        throw error;
      }
    }

    // 本地模式
    const next: Customer = normalizeCustomer({
      ...customer,
      id: makeId("customer"),
      followups: [],
      ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
    });
    data.value.customers.unshift(next);
    data.value.activities.unshift({
      id: makeId("activity"),
      date: today(),
      type: "新建客户",
      customerId: next.id,
      actor: "系统",
      content: `新建客户：${next.name}`,
    });
    return next;
  }

  async function loadCustomersFromBackend(params: workspaceApi.CustomerListParams = {}) {
    if (!data.value.sync.backendConnected) return false;
    const seq = ++customerLoadSeq;
    remoteLists.value.customers.loading = true;
    try {
      const result = await workspaceApi.listCustomers({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, ...params });
      if (seq !== customerLoadSeq) return false;
      data.value.customers = result.items.map(normalizeCustomer);
      remoteLists.value.customers = {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        loading: false,
      };
      return true;
    } finally {
      if (seq === customerLoadSeq) remoteLists.value.customers.loading = false;
    }
  }

  async function loadTasksFromBackend(params: workspaceApi.TaskListParams = {}) {
    if (!data.value.sync.backendConnected) return false;
    const seq = ++taskLoadSeq;
    remoteLists.value.tasks.loading = true;
    try {
      const result = await workspaceApi.listTasks({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, ...params });
      if (seq !== taskLoadSeq) return false;
      data.value.tasks = result.items.map(normalizeTask);
      remoteLists.value.tasks = {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        loading: false,
      };
      return true;
    } finally {
      if (seq === taskLoadSeq) remoteLists.value.tasks.loading = false;
    }
  }

  async function addTask(task: Omit<Task, "id" | "createdAt" | "completedAt">) {
    if (data.value.sync.backendConnected) {
      const newTask = normalizeTask(await workspaceApi.createTask(task));
      data.value.tasks.unshift(newTask);
      data.value.activities.unshift({
        id: makeId("activity"),
        date: today(),
        type: "新建任务",
        customerId: newTask.customerId,
        actor: "系统",
        content: `新建任务：${newTask.title}`,
      });
      void loadOverviewFromBackend();
      return newTask;
    }

    const next: Task = {
      ...task,
      id: makeId("task"),
      createdAt: now(),
      completedAt: "",
    };
    data.value.tasks.unshift(next);
    data.value.activities.unshift({
      id: makeId("activity"),
      date: today(),
      type: "新建任务",
      customerId: next.customerId,
      actor: "系统",
      content: `新建任务：${next.title}`,
    });
    return next;
  }

  async function patchTask(taskId: string, patch: Partial<Task>) {
    if (data.value.sync.backendConnected) {
      const updatedTask = normalizeTask(await workspaceApi.patchTask(taskId, patch));
      const index = data.value.tasks.findIndex((task) => task.id === taskId);
      if (index !== -1) data.value.tasks[index] = updatedTask;
      else data.value.tasks.unshift(updatedTask);
      void loadOverviewFromBackend();
      return updatedTask;
    }

    const index = data.value.tasks.findIndex((task) => task.id === taskId);
    if (index < 0) throw new Error("任务不存在");
    const updatedTask = normalizeTask({ ...data.value.tasks[index], ...patch, id: taskId });
    data.value.tasks[index] = updatedTask;
    return updatedTask;
  }

  async function loadUsersFromBackend(
    params: { page?: number; pageSize?: number; search?: string; role?: string } = {}
  ) {
    if (!data.value.sync.backendConnected) return false;
    const usersApi = await import("@/api/users");
    const seq = ++userLoadSeq;
    remoteLists.value.users.loading = true;
    try {
      const result = await usersApi.listUsers({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, ...params });
      if (seq !== userLoadSeq) return false;
      data.value.users = result.items;
      remoteLists.value.users = {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        loading: false,
      };
      return true;
    } finally {
      if (seq === userLoadSeq) remoteLists.value.users.loading = false;
    }
  }

  async function addFollowup(customerId: string, followup: Omit<Followup, "id">, actorName: string) {
    const customer = customerById(customerId);
    if (!customer) return;

    // 如果后端已连接，调用 API
    if (data.value.sync.backendConnected) {
      try {
        const result = await workspaceApi.addFollowup(customerId, followup);
        // 后端返回更新后的 customer，替换本地
        const index = data.value.customers.findIndex((c) => c.id === customerId);
        if (index !== -1) {
          data.value.customers[index] = normalizeCustomer(result.customer);
        }
        data.value.activities.unshift({
          id: makeId("activity"),
          date: followup.date,
          type: followup.type || "跟进记录",
          customerId,
          actor: actorName,
          content: followup.summary || "新增跟进记录",
        });
        void loadOverviewFromBackend();
        return;
      } catch (error) {
        console.error("Failed to add followup via API:", error);
        throw error;
      }
    }

    // 本地模式
    const entry: Followup = { ...followup, id: makeId("followup") };
    customer.followups.unshift(entry);
    if (!customer.lastVisit || customer.lastVisit < followup.date) customer.lastVisit = followup.date;
    data.value.activities.unshift({
      id: makeId("activity"),
      date: followup.date,
      type: followup.type || "跟进记录",
      customerId,
      actor: actorName,
      content: followup.summary || "新增跟进记录",
    });
  }

  async function patchCustomer(customerId: string, patch: Partial<Customer>, actorName = "系统") {
    const customer = customerById(customerId);
    if (!customer) return undefined;
    if (data.value.sync.backendConnected) {
      const updated = normalizeCustomer(await workspaceApi.patchCustomer(customerId, patch));
      const index = data.value.customers.findIndex((c) => c.id === customerId);
      if (index !== -1) data.value.customers[index] = updated;
      else data.value.customers.unshift(updated);
      void loadOverviewFromBackend();
      return updated;
    }
    if (
      patch.renewalIntent !== undefined &&
      patch.renewalIntent !== customer.renewalIntent &&
      patch.intentScore === undefined
    )
      customer.intentScore = 0;
    Object.assign(customer, patch);
    data.value.activities.unshift({
      id: makeId("activity"),
      date: today(),
      type: "客户资料更新",
      customerId,
      actor: actorName,
      content: "更新了客户资料",
    });
    return customer;
  }

  async function completeTask(taskId: string, actorName: string, opts: { createNext?: boolean } = {}) {
    const task = data.value.tasks.find((t) => t.id === taskId);
    if (!task) return;

    // 如果后端已连接，调用 API
    if (data.value.sync.backendConnected) {
      try {
        const updatedTask = normalizeTask(await workspaceApi.completeTask(taskId, task.note));
        // 用后端返回的任务替换本地任务
        const index = data.value.tasks.findIndex((t) => t.id === taskId);
        if (index !== -1) {
          data.value.tasks[index] = updatedTask;
        }
        const customer = customerById(task.customerId);
        data.value.activities.unshift({
          id: makeId("activity"),
          date: today(),
          type: "任务完成",
          customerId: task.customerId,
          actor: actorName,
          content: `完成任务：${task.title}`,
        });
        const seed = opts.createNext ? nextTaskSeed(updatedTask, customer) : null;
        if (seed) {
          const newTask = normalizeTask(
            await workspaceApi.createTask({
              customerId: seed.customerId ?? task.customerId,
              title: seed.title ?? "后续跟进",
              type: seed.type ?? "客户跟进",
              dueDate: seed.dueDate ?? addDays(today(), 1),
              priority: (seed.priority as Task["priority"]) ?? "medium",
              status: "open",
              assignedRole: seed.assignedRole ?? task.assignedRole,
              assignedUserId: seed.assignedUserId ?? task.assignedUserId,
              note: seed.note ?? "",
            })
          );
          data.value.tasks.unshift(newTask);
        }
        void loadOverviewFromBackend();
        return;
      } catch (error) {
        console.error("Failed to complete task via API:", error);
        throw error;
      }
    }

    // 本地模式
    task.status = "done";
    task.completedAt = now();
    const customer = customerById(task.customerId);
    data.value.activities.unshift({
      id: makeId("activity"),
      date: today(),
      type: "任务完成",
      customerId: task.customerId,
      actor: actorName,
      content: `完成任务：${task.title}`,
    });
    const seed = opts.createNext ? nextTaskSeed(task, customer) : null;
    if (seed) {
      data.value.tasks.unshift({
        id: makeId("task"),
        customerId: seed.customerId ?? task.customerId,
        title: seed.title ?? "后续跟进",
        type: seed.type ?? "客户跟进",
        dueDate: seed.dueDate ?? addDays(today(), 1),
        priority: (seed.priority as Task["priority"]) ?? "medium",
        status: "open",
        assignedRole: seed.assignedRole ?? task.assignedRole,
        assignedUserId: seed.assignedUserId ?? task.assignedUserId,
        note: seed.note ?? "",
        createdAt: now(),
        completedAt: "",
      });
    }
  }

  async function snoozeTask(taskId: string, amount: number, actorName: string) {
    const task = data.value.tasks.find((t) => t.id === taskId);
    if (!task || task.status === "done") return;
    const base = daysUntil(task.dueDate) < 0 ? today() : task.dueDate;
    const nextDueDate = addDays(base, amount || 1);
    if (data.value.sync.backendConnected) {
      const updatedTask = normalizeTask(await workspaceApi.patchTask(taskId, { dueDate: nextDueDate }));
      const index = data.value.tasks.findIndex((t) => t.id === taskId);
      if (index !== -1) data.value.tasks[index] = updatedTask;
      void loadOverviewFromBackend();
    } else {
      task.dueDate = nextDueDate;
    }
    data.value.activities.unshift({
      id: makeId("activity"),
      date: today(),
      type: "任务顺延",
      customerId: task.customerId,
      actor: actorName,
      content: `已将「${task.title}」顺延到 ${nextDueDate}`,
    });
  }

  async function completeTasks(taskIds: string[], actorName: string) {
    await Promise.all(taskIds.map((id) => completeTask(id, actorName)));
  }

  async function snoozeTasks(taskIds: string[], amount: number, actorName: string) {
    await Promise.all(taskIds.map((id) => snoozeTask(id, amount, actorName)));
  }

  // --- 用户管理
  function addUser(input: { name: string; account: string; password: string; role: Role; title?: string }): {
    ok: boolean;
    error?: string;
    user?: WorkspaceUser;
  } {
    const name = input.name.trim();
    const account = input.account.trim();
    const password = input.password.trim();
    if (!name || !account || !password) return { ok: false, error: "请完整填写姓名、账号和密码" };
    if (password.length < 8) return { ok: false, error: "密码长度至少 8 位" };
    if (data.value.users.some((u) => u.account === account)) {
      return { ok: false, error: "该账号已存在，请更换后再试" };
    }
    const role: Role = roleMeta[input.role] ? input.role : "operations";
    const user: WorkspaceUser = {
      id: makeId("user"),
      account,
      password,
      name,
      title: input.title?.trim() || "",
      role,
    };
    data.value.users.unshift(user);
    void syncIfRemote();
    return { ok: true, user };
  }

  function removeUser(userId: string, currentUserId: string): { ok: boolean; error?: string } {
    if (userId === currentUserId) return { ok: false, error: "不能删除当前登录账号" };
    const index = data.value.users.findIndex((u) => u.id === userId);
    if (index < 0) return { ok: false, error: "未找到该用户" };
    data.value.users.splice(index, 1);
    void syncIfRemote();
    return { ok: true };
  }

  function updateUserPassword(
    userId: string,
    nextPassword: string,
    opts: { requireCurrent?: boolean; currentPassword?: string } = {}
  ): { ok: boolean; error?: string } {
    const target = data.value.users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: "未找到目标账号" };
    const next = nextPassword.trim();
    if (!next) return { ok: false, error: "请填写新密码" };
    if (next.length < 8) return { ok: false, error: "密码长度至少 8 位" };
    if (opts.requireCurrent && String(opts.currentPassword || "") !== String(target.password || "")) {
      return { ok: false, error: "当前密码不正确" };
    }
    target.password = next;
    void syncIfRemote();
    return { ok: true };
  }

  // --- 权限编辑
  function clearPermissionReview() {
    const timestamp = now();
    data.value.onboarding.permissionsReviewedAt = "";
    data.value.onboarding.completedAt = "";
    data.value.onboarding.permissionsChangedAt = timestamp;
    data.value.onboarding.updatedAt = timestamp;
  }

  function toggleRolePermission(role: Role, permissionId: string) {
    const prevList = [...(data.value.permissions[role] || [])];
    const prevOnboarding = { ...data.value.onboarding };
    const nextList = [...prevList];
    const index = nextList.indexOf(permissionId);
    if (index >= 0) nextList.splice(index, 1);
    else nextList.push(permissionId);
    data.value.permissions[role] = nextList;
    clearPermissionReview();
    return savePermissionsToBackend().catch((err) => {
      data.value.permissions[role] = prevList;
      data.value.onboarding = prevOnboarding;
      throw err;
    });
  }

  function resetRolePermissions(role: Role) {
    const prevList = [...(data.value.permissions[role] || [])];
    const prevOnboarding = { ...data.value.onboarding };
    data.value.permissions[role] = [...defaultRolePermissions[role]];
    clearPermissionReview();
    return savePermissionsToBackend().catch((err) => {
      data.value.permissions[role] = prevList;
      data.value.onboarding = prevOnboarding;
      throw err;
    });
  }

  function roleHasPermission(role: Role, permissionId: string) {
    return (data.value.permissions[role] || []).includes(permissionId);
  }

  // --- AI
  function markAiChecked() {
    data.value.ai.lastCheckedAt = now();
    void saveAiToBackend().catch(() => {
      /* ignore background timestamp sync failure */
    });
  }

  async function saveMetaToBackend() {
    if (!data.value.sync.backendConnected) return false;
    await workspaceApi.patchMeta(data.value.meta);
    data.value.sync.lastSyncedAt = now();
    return true;
  }

  function aiPayload() {
    const payload: Partial<WorkspaceData["ai"]> = { ...data.value.ai };
    if (payload.apiKey && /^\*+/.test(payload.apiKey)) {
      delete payload.apiKey;
    }
    return payload;
  }

  async function saveAiToBackend() {
    if (!data.value.sync.backendConnected) return false;
    await workspaceApi.patchAi(aiPayload());
    data.value.sync.lastSyncedAt = now();
    return true;
  }

  async function savePermissionsToBackend() {
    if (!data.value.sync.backendConnected) return false;
    const result = await workspaceApi.patchPermissions(data.value.permissions);
    if (result.onboarding) data.value.onboarding = { ...data.value.onboarding, ...result.onboarding };
    data.value.sync.lastSyncedAt = now();
    return true;
  }

  async function confirmPermissionsReviewed() {
    const timestamp = now();
    if (!data.value.sync.backendConnected) {
      data.value.onboarding.permissionsReviewedAt = timestamp;
      data.value.onboarding.updatedAt = timestamp;
      data.value.onboarding.completedAt = "";
      return false;
    }
    const result = await workspaceApi.patchOnboarding({ permissionsReviewedAt: timestamp, completedAt: "" });
    data.value.onboarding = { ...data.value.onboarding, ...result.onboarding };
    data.value.sync.lastSyncedAt = now();
    return true;
  }

  async function markOnboardingCompleted() {
    const timestamp = now();
    if (!data.value.sync.backendConnected) {
      data.value.onboarding.completedAt = timestamp;
      data.value.onboarding.updatedAt = timestamp;
      return false;
    }
    const result = await workspaceApi.patchOnboarding({ completedAt: timestamp });
    data.value.onboarding = { ...data.value.onboarding, ...result.onboarding };
    data.value.sync.lastSyncedAt = now();
    return true;
  }

  // --- 数据管理
  function exportSnapshot(): string {
    const copy = JSON.parse(JSON.stringify(data.value));
    if (copy.users) {
      copy.users = copy.users.map((u: WorkspaceUser & { password?: string }) => {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { password: _pw, ...safe } = u;
        return safe;
      });
    }
    if (copy.ai && copy.ai.apiKey) {
      copy.ai.apiKey = "";
    }
    return JSON.stringify(copy, null, 2);
  }

  function importSnapshot(json: string): { ok: boolean; error?: string } {
    try {
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== "object") return { ok: false, error: "文件内容不是有效的 JSON 对象" };
      // 保留当前 sync 连接配置，避免导入后断连
      const keepSync = { ...data.value.sync };
      overview.value = null;
      data.value = normalizeWorkspace({ ...parsed, sync: { ...keepSync, ...(parsed.sync || {}) } });
      return { ok: true };
    } catch {
      return { ok: false, error: "解析失败，请确认文件格式正确" };
    }
  }

  function resetToSeed() {
    const keepSync = { ...data.value.sync };
    overview.value = null;
    data.value = normalizeWorkspace({ sync: keepSync });
  }

  function clearLocal() {
    customerLoadSeq++;
    taskLoadSeq++;
    userLoadSeq++;
    overviewSeq++;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const keepSync = { ...data.value.sync, backendConnected: false, lastSyncedAt: "" };
    overview.value = null;
    data.value = normalizeWorkspace({ sync: keepSync });
  }

  // --- 同步辅助：仅在已连后端时静默推送
  async function syncIfRemote() {
    if (!data.value.sync.backendConnected) return;
    try {
      await pushToBackend();
    } catch {
      /* 静默失败，用户可在设置页手动重试 */
    }
  }

  async function pullFromBackend() {
    try {
      const [metaResult, ai, permissions, onboarding, overviewResult, customerResult, taskResult, activityResult] =
        await Promise.all([
          workspaceApi.getMeta(),
          workspaceApi.getAi(),
          workspaceApi.getPermissions(),
          workspaceApi.getOnboarding(),
          workspaceApi.getOverview(),
          optionalForbiddenPage(() => workspaceApi.listCustomers({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE })),
          optionalForbiddenPage(() => workspaceApi.listTasks({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE })),
          workspaceApi.listActivities({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE }),
        ]);
      applyRemoteConfig({ ...metaResult, ai, permissions, onboarding });
      overview.value = normalizeOverview(overviewResult);
      data.value.customers = customerResult.items.map(normalizeCustomer);
      data.value.tasks = taskResult.items.map(normalizeTask);
      data.value.activities = activityResult.items;
      remoteLists.value.customers = {
        total: customerResult.total,
        page: customerResult.page,
        pageSize: customerResult.pageSize,
        loading: false,
      };
      remoteLists.value.tasks = {
        total: taskResult.total,
        page: taskResult.page,
        pageSize: taskResult.pageSize,
        loading: false,
      };
      data.value.sync.backendConnected = true;
      data.value.sync.lastSyncedAt = now();
      return true;
    } catch (error) {
      if (error instanceof NoBackendError) return false;
      throw error;
    }
  }

  async function pushToBackend() {
    try {
      const payload = deepClone(data.value);
      // 用户管理现在通过专用 API，不再通过 sync 推送
      // 但为了类型兼容，仍然包含 users（后端会忽略它）
      await workspaceApi.syncWorkspace(payload);
      data.value.sync.lastSyncedAt = now();
      data.value.sync.backendConnected = true;
      return true;
    } catch (error) {
      if (error instanceof NoBackendError) return false;
      throw error;
    }
  }

  return {
    data,
    overview,
    remoteLists,
    customers,
    tasks,
    activities,
    users,
    sync,
    meta,
    permissions,
    onboarding,
    customerById,
    userById,
    teamMembers,
    customerDirectory,
    customerName,
    openTasks,
    overdueTasks,
    todayTasks,
    highRiskCustomers,
    renewalCustomers,
    followupDueCustomers,
    treatmentDueCustomers,
    staleFollowupCustomers,
    stageDistribution,
    customerOverview,
    taskOverview,
    customerReminders,
    load,
    setSyncBase,
    replaceAll,
    loadOverviewFromBackend,
    loadCustomerFromBackend,
    loadCustomersFromBackend,
    loadTasksFromBackend,
    loadUsersFromBackend,
    addCustomer,
    patchCustomer,
    addTask,
    patchTask,
    addFollowup,
    completeTask,
    snoozeTask,
    completeTasks,
    snoozeTasks,
    addUser,
    removeUser,
    updateUserPassword,
    toggleRolePermission,
    resetRolePermissions,
    roleHasPermission,
    markAiChecked,
    saveMetaToBackend,
    saveAiToBackend,
    savePermissionsToBackend,
    confirmPermissionsReviewed,
    markOnboardingCompleted,
    exportSnapshot,
    importSnapshot,
    resetToSeed,
    clearLocal,
    syncIfRemote,
    pullFromBackend,
    pushToBackend,
  };
});
