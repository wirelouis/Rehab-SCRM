import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import { STORAGE_KEY, defaultRolePermissions, roleMeta, type Role, type Stage, type Status } from "@/lib/seeds";
import { addDays, today, now, daysUntil } from "@/composables/useDates";
import { deepClone, makeId } from "@/lib/utils";
import * as workspaceApi from "@/api/workspace";
import { NoBackendError } from "@/api/client";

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
  goal: string;
  tags: string[];
  operationsOwnerId: string;
  therapistId: string;
  packageValue: number;
  expectedRenewalValue: number;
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

export interface WorkspaceUser {
  id: string;
  account: string;
  password?: string;
  name: string;
  title: string;
  role: Role;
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
    users: [],
    customers: [],
    tasks: [],
    activities: [],
  };
}

const DEFAULT_REMOTE_PAGE_SIZE = 20;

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

function nextTaskSeed(task: Task, customer: Customer | undefined): Partial<Task> | null {
  if (!customer) return null;
  if (task.type === "回访排期") {
    return {
      customerId: customer.id,
      title: "完成回访复盘",
      type: "训练复盘",
      dueDate: addDays(today(), 3),
      priority: "medium",
      assignedRole: "therapist",
      note: "回访后整理本周训练复盘。",
    };
  }
  if (task.type === "续费沟通") {
    return {
      customerId: customer.id,
      title: "确认续费方案",
      type: "续费跟进",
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
  const remoteLists = ref({
    customers: { total: 0, page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, loading: false },
    tasks: { total: 0, page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, loading: false },
    users: { total: 0, page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, loading: false },
  });

  function load() {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      if (!cached) return;
      const parsed = JSON.parse(cached);
      data.value = { ...buildDefault(), ...parsed };
    } catch {
      /* ignore */
    }
  }

  function persist() {
    try {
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

  const customerById = (id: string) => data.value.customers.find((c) => c.id === id);
  const userById = (id: string) => data.value.users.find((u) => u.id === id);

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
  const renewalCustomers = computed(() => data.value.customers.filter((c) => c.status === "待续费"));

  const stageDistribution = computed(() => {
    const map: Record<string, number> = {};
    data.value.customers.forEach((c) => {
      map[c.stage] = (map[c.stage] || 0) + 1;
    });
    return map;
  });

  // --- actions
  function setSyncBase(apiBase: string, workspaceCode?: string) {
    data.value.sync.apiBase = apiBase;
    if (workspaceCode) data.value.sync.workspaceCode = workspaceCode;
  }

  function replaceAll(next: WorkspaceData) {
    data.value = { ...buildDefault(), ...next, sync: { ...data.value.sync, ...next.sync } };
  }

  function applyRemoteConfig(next: {
    meta?: WorkspaceData["meta"];
    workspaceCode?: string;
    ai?: WorkspaceData["ai"];
    permissions?: WorkspaceData["permissions"];
  }) {
    if (next.meta) data.value.meta = { ...data.value.meta, ...next.meta };
    if (next.workspaceCode) data.value.sync.workspaceCode = next.workspaceCode;
    if (next.ai) data.value.ai = { ...data.value.ai, ...next.ai };
    if (next.permissions) data.value.permissions = next.permissions;
  }

  async function addCustomer(customer: Omit<Customer, "id" | "followups" | "ai">) {
    // 如果后端已连接，直接调用 API
    if (data.value.sync.backendConnected) {
      try {
        const newCustomer = await workspaceApi.createCustomer(customer);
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
        return newCustomer;
      } catch (error) {
        console.error("Failed to create customer via API:", error);
        throw error;
      }
    }

    // 本地模式
    const next: Customer = {
      ...customer,
      id: makeId("customer"),
      followups: [],
      ai: { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" },
    };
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
    remoteLists.value.customers.loading = true;
    try {
      const result = await workspaceApi.listCustomers({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, ...params });
      data.value.customers = result.items;
      remoteLists.value.customers = {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        loading: false,
      };
      return true;
    } finally {
      remoteLists.value.customers.loading = false;
    }
  }

  async function loadTasksFromBackend(params: workspaceApi.TaskListParams = {}) {
    if (!data.value.sync.backendConnected) return false;
    remoteLists.value.tasks.loading = true;
    try {
      const result = await workspaceApi.listTasks({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, ...params });
      data.value.tasks = result.items;
      remoteLists.value.tasks = {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        loading: false,
      };
      return true;
    } finally {
      remoteLists.value.tasks.loading = false;
    }
  }

  async function addTask(task: Omit<Task, "id" | "createdAt" | "completedAt">) {
    if (data.value.sync.backendConnected) {
      const newTask = await workspaceApi.createTask(task);
      data.value.tasks.unshift(newTask);
      data.value.activities.unshift({
        id: makeId("activity"),
        date: today(),
        type: "新建任务",
        customerId: newTask.customerId,
        actor: "系统",
        content: `新建任务：${newTask.title}`,
      });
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

  async function loadUsersFromBackend(
    params: { page?: number; pageSize?: number; search?: string; role?: string } = {}
  ) {
    if (!data.value.sync.backendConnected) return false;
    const usersApi = await import("@/api/users");
    remoteLists.value.users.loading = true;
    try {
      const result = await usersApi.listUsers({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE, ...params });
      data.value.users = result.items;
      remoteLists.value.users = {
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
        loading: false,
      };
      return true;
    } finally {
      remoteLists.value.users.loading = false;
    }
  }

  async function addFollowup(customerId: string, followup: Omit<Followup, "id">, actorName: string) {
    const customer = customerById(customerId);
    if (!customer) return;

    // 如果后端已连接，调用 API
    if (data.value.sync.backendConnected) {
      try {
        const result = await workspaceApi.addFollowup(customerId, {
          date: followup.date,
          content: followup.summary || "新增跟进记录",
        });
        // 后端返回更新后的 customer，替换本地
        const index = data.value.customers.findIndex((c) => c.id === customerId);
        if (index !== -1) {
          data.value.customers[index] = result.customer;
        }
        data.value.activities.unshift({
          id: makeId("activity"),
          date: followup.date,
          type: followup.type || "跟进记录",
          customerId,
          actor: actorName,
          content: followup.summary || "新增跟进记录",
        });
        return;
      } catch (error) {
        console.error("Failed to add followup via API:", error);
        throw error;
      }
    }

    // 本地模式
    const entry: Followup = { ...followup, id: makeId("followup") };
    customer.followups.unshift(entry);
    customer.lastVisit = followup.date;
    data.value.activities.unshift({
      id: makeId("activity"),
      date: followup.date,
      type: followup.type || "跟进记录",
      customerId,
      actor: actorName,
      content: followup.summary || "新增跟进记录",
    });
  }

  async function completeTask(taskId: string, actorName: string) {
    const task = data.value.tasks.find((t) => t.id === taskId);
    if (!task) return;

    // 如果后端已连接，调用 API
    if (data.value.sync.backendConnected) {
      try {
        const updatedTask = await workspaceApi.completeTask(taskId, task.note);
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
        const seed = nextTaskSeed(updatedTask, customer);
        if (seed) {
          const newTask = await workspaceApi.createTask({
            customerId: seed.customerId ?? task.customerId,
            title: seed.title ?? "后续跟进",
            type: seed.type ?? "跟进",
            dueDate: seed.dueDate ?? addDays(today(), 1),
            priority: (seed.priority as Task["priority"]) ?? "medium",
            status: "open",
            assignedRole: seed.assignedRole ?? task.assignedRole,
            assignedUserId: seed.assignedUserId ?? task.assignedUserId,
            note: seed.note ?? "",
          });
          data.value.tasks.unshift(newTask);
        }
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
    const seed = nextTaskSeed(task, customer);
    if (seed) {
      data.value.tasks.unshift({
        id: makeId("task"),
        customerId: seed.customerId ?? task.customerId,
        title: seed.title ?? "后续跟进",
        type: seed.type ?? "跟进",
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
      const updatedTask = await workspaceApi.patchTask(taskId, { dueDate: nextDueDate });
      const index = data.value.tasks.findIndex((t) => t.id === taskId);
      if (index !== -1) data.value.tasks[index] = updatedTask;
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
  function addUser(input: { name: string; account: string; password: string; role: Role }): {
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
      title: roleMeta[role].label,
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
  function toggleRolePermission(role: Role, permissionId: string) {
    const list = data.value.permissions[role] || [];
    const index = list.indexOf(permissionId);
    if (index >= 0) list.splice(index, 1);
    else list.push(permissionId);
    data.value.permissions[role] = [...list];
    void savePermissionsToBackend();
  }

  function resetRolePermissions(role: Role) {
    data.value.permissions[role] = [...defaultRolePermissions[role]];
    void savePermissionsToBackend();
  }

  function roleHasPermission(role: Role, permissionId: string) {
    return (data.value.permissions[role] || []).includes(permissionId);
  }

  // --- AI
  function markAiChecked() {
    data.value.ai.lastCheckedAt = now();
    void saveAiToBackend();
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
    await workspaceApi.patchPermissions(data.value.permissions);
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
      data.value = { ...buildDefault(), ...parsed, sync: { ...keepSync, ...(parsed.sync || {}) } };
      return { ok: true };
    } catch {
      return { ok: false, error: "解析失败，请确认文件格式正确" };
    }
  }

  function resetToSeed() {
    const keepSync = { ...data.value.sync };
    data.value = { ...buildDefault(), sync: keepSync };
  }

  function clearLocal() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const keepSync = { ...data.value.sync, backendConnected: false, lastSyncedAt: "" };
    data.value = { ...buildDefault(), sync: keepSync };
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
      const [metaResult, ai, permissions, customerResult, taskResult, activityResult] = await Promise.all([
        workspaceApi.getMeta(),
        workspaceApi.getAi(),
        workspaceApi.getPermissions(),
        workspaceApi.listCustomers({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE }),
        workspaceApi.listTasks({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE }),
        workspaceApi.listActivities({ page: 1, pageSize: DEFAULT_REMOTE_PAGE_SIZE }),
      ]);
      applyRemoteConfig({ ...metaResult, ai, permissions });
      data.value.customers = customerResult.items;
      data.value.tasks = taskResult.items;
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
    remoteLists,
    customers,
    tasks,
    activities,
    users,
    sync,
    meta,
    permissions,
    customerById,
    userById,
    openTasks,
    overdueTasks,
    todayTasks,
    highRiskCustomers,
    renewalCustomers,
    stageDistribution,
    load,
    setSyncBase,
    replaceAll,
    loadCustomersFromBackend,
    loadTasksFromBackend,
    loadUsersFromBackend,
    addCustomer,
    addTask,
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
    exportSnapshot,
    importSnapshot,
    resetToSeed,
    clearLocal,
    syncIfRemote,
    pullFromBackend,
    pushToBackend,
  };
});
