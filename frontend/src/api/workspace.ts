import { request } from "./client";
import type { WorkspaceData, Customer, Task, Followup, Activity } from "@/stores/workspace";

interface WorkspaceEnvelope {
  workspace: WorkspaceData;
  summary?: unknown;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface WorkspaceOverview {
  directory?: {
    members: Pick<import("@/stores/workspace").WorkspaceUser, "id" | "name" | "role" | "title">[];
    customers: Pick<Customer, "id" | "name">[];
  };
  customers: {
    total: number;
    highRiskCount: number;
    renewalCount: number;
    interestedCount?: number;
    unassessedCount?: number;
    focusCount: number;
    followupDueCount: number;
    treatmentDueCount: number;
    staleFollowupCount: number;
    metrics: {
      count: number;
      avgIntent: number;
      highRiskPct: number;
      avgStage: number;
    };
    stageDistribution: Record<string, number>;
    recentTrend: { date: string; label: string; value: number }[];
    focus: {
      highRisk: Customer[];
      renewal: Customer[];
      followupDue: Customer[];
      treatmentDue: Customer[];
      staleFollowup: Customer[];
      operations: Customer[];
      therapistTreatments: Customer[];
    };
  };
  tasks: {
    openCount: number;
    doneCount: number;
    todayOpenCount: number;
    weekOpenCount: number;
    overdueOpenCount: number;
    today: Task[];
    overdue: Task[];
    upcoming: Task[];
    completionByUser: {
      userId: string;
      name: string;
      done: number;
      total: number;
      rate: number;
    }[];
  };
}

export interface OpsStatus {
  ok: boolean;
  checkedAt: string;
  readiness: {
    ok: boolean;
    checks: Record<"database" | "initialized" | "encryptionKey", boolean>;
  };
  database: {
    ok: boolean;
    readable: boolean;
    quickCheck: boolean;
    quickCheckResult: string;
    migrations: { appliedCount: number; lastAppliedAt: string };
  };
  backup: {
    ok: boolean;
    status: string;
    statusFilePresent: boolean;
    lastAttemptAt: string;
    lastSuccessAt: string;
    lastFailureAt: string;
    ageHours: number | null;
    maxAgeHours: number;
    archiveFile: string;
    sqliteBackupUsed: boolean;
    error: string;
  };
  release: {
    ok: boolean;
    present: boolean;
    status?: string;
    version: string;
    deployedAt: string;
    commit: string;
    error?: string;
  };
  storage: {
    ok: boolean;
    status: string;
    freeMiB: number | null;
    totalMiB: number | null;
    usedPct: number | null;
  };
  logs: {
    ok: boolean;
    logDirPresent: boolean;
    errorCount: number;
    latestErrorAt: string;
    recentErrors: { timestamp: string; summary: string }[];
  };
  security: {
    ok: boolean;
    checks: Record<string, boolean>;
  };
  dataQuality: {
    ok: boolean;
    status: "healthy" | "warning" | "critical" | "not_checked";
    issueCount: number;
    checkedAt: string;
    totals: { users: number | null; customers: number | null; tasks: number | null; activities?: number | null };
    severityCounts: { critical: number; warning: number; healthy: number; notChecked: number };
    checks: {
      id: string;
      label: string;
      status: "healthy" | "warning" | "critical" | "not_checked";
      severity: "info" | "warning" | "critical";
      count: number;
      summary: string;
      recommendation: string;
      meta?: Record<string, unknown>;
    }[];
  };
  audit: {
    ok: boolean;
    present: boolean;
    hidden?: boolean;
    total: number;
    malformedCount?: number;
    latestAt: string;
    recentFailureCount: number;
    byResult: Record<string, number>;
    topActions: { action: string; count: number }[];
  };
  recommendations: { severity: "info" | "warning" | "critical"; message: string }[];
}

export interface AuditEntry {
  timestamp: string;
  userId: string;
  action: string;
  result: string;
}

// ─── LEGACY: Full workspace sync ───
export async function getWorkspace(): Promise<WorkspaceData> {
  const result = await request<WorkspaceEnvelope>("/workspace");
  return result.workspace;
}

export function syncWorkspace(data: WorkspaceData) {
  return request<{ ok: true; syncedAt: string; workspace: WorkspaceData }>("/workspace/sync", {
    method: "POST",
    body: JSON.stringify({ workspace: data }),
  });
}

export function patchMeta(meta: Partial<WorkspaceData["meta"]>) {
  return request<{ ok: true; meta: Partial<WorkspaceData["meta"]> }>("/workspace/meta", {
    method: "PATCH",
    body: JSON.stringify(meta),
  });
}

export async function getMeta() {
  return request<{ meta: WorkspaceData["meta"]; workspaceCode: string }>("/workspace/meta");
}

export async function getAi() {
  const result = await request<{ ai: WorkspaceData["ai"] }>("/workspace/ai");
  return result.ai;
}

export async function getPermissions() {
  const result = await request<{ permissions: WorkspaceData["permissions"] }>("/workspace/permissions");
  return result.permissions;
}

export async function getOnboarding() {
  const result = await request<{ onboarding: WorkspaceData["onboarding"] }>("/workspace/onboarding");
  return result.onboarding;
}

export function getOverview() {
  return request<WorkspaceOverview>("/workspace/overview");
}

export function patchAi(ai: Partial<WorkspaceData["ai"]>) {
  return request<{ ok: true; ai: Partial<WorkspaceData["ai"]> }>("/workspace/ai", {
    method: "PATCH",
    body: JSON.stringify(ai),
  });
}

export function patchPermissions(permissions: WorkspaceData["permissions"]) {
  return request<{ ok: true; permissions: WorkspaceData["permissions"]; onboarding?: WorkspaceData["onboarding"] }>(
    "/workspace/permissions",
    {
      method: "PATCH",
      body: JSON.stringify({ permissions }),
    }
  );
}

export function patchOnboarding(onboarding: Partial<WorkspaceData["onboarding"]>) {
  return request<{ ok: true; onboarding: WorkspaceData["onboarding"] }>("/workspace/onboarding", {
    method: "PATCH",
    body: JSON.stringify(onboarding),
  });
}

// ─── Granular APIs ───

// Customers
export interface CustomerListParams {
  page?: number;
  pageSize?: number;
  search?: string;
  stage?: string;
  status?: string;
  therapistId?: string;
  operationsOwnerId?: string;
  renewalIntent?: string;
  riskLevel?: string | number;
}

function query(params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== "all") q.set(key, String(value));
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

export function listCustomers(params: CustomerListParams = {}) {
  return request<PaginatedResponse<Customer>>(
    `/customers${query({
      page: params.page,
      pageSize: params.pageSize,
      search: params.search,
      stage: params.stage,
      status: params.status,
      therapistId: params.therapistId,
      operationsOwnerId: params.operationsOwnerId,
      renewalIntent: params.renewalIntent,
      riskLevel: params.riskLevel,
    })}`
  );
}

export async function createCustomer(customer: Omit<Customer, "id" | "followups" | "ai">): Promise<Customer> {
  const result = await request<{ ok: true; customer: Customer }>("/customers", {
    method: "POST",
    body: JSON.stringify(customer),
  });
  return result.customer;
}

export async function getCustomer(id: string): Promise<Customer> {
  const result = await request<{ customer: Customer }>(`/customers/${id}`);
  return result.customer;
}

export async function patchCustomer(customerId: string, patch: Partial<Customer>): Promise<Customer> {
  const result = await request<{ ok: true; customer: Customer }>(`/customers/${customerId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return result.customer;
}

export async function addFollowup(
  customerId: string,
  followup: Omit<Followup, "id">
): Promise<{ customer: Customer; followup: Followup }> {
  const result = await request<{ ok: true; customer: Customer; followup: Followup }>(
    `/customers/${customerId}/followups`,
    {
      method: "POST",
      body: JSON.stringify(followup),
    }
  );
  return result;
}

// Tasks
export interface TaskListParams {
  focus?: string;
  page?: number;
  pageSize?: number;
  filter?: string;
  search?: string;
  status?: string;
  customerId?: string;
  type?: string;
  assignedRole?: string;
  assignedUserId?: string;
  priority?: string;
}

export function listTasks(params: TaskListParams = {}) {
  return request<PaginatedResponse<Task>>(
    `/tasks${query({
      page: params.page,
      pageSize: params.pageSize,
      filter: params.filter,
      focus: params.focus,
      search: params.search,
      status: params.status,
      customerId: params.customerId,
      type: params.type,
      assignedRole: params.assignedRole,
      assignedUserId: params.assignedUserId,
      priority: params.priority,
    })}`
  );
}

export function countTasks(params: Omit<TaskListParams, "page" | "pageSize" | "filter" | "status"> = {}) {
  return request<Record<"today" | "week" | "overdue" | "all" | "done", number>>(
    `/tasks/counts${query({
      search: params.search,
      customerId: params.customerId,
      type: params.type,
      assignedRole: params.assignedRole,
      assignedUserId: params.assignedUserId,
      priority: params.priority,
    })}`
  );
}

export async function createTask(task: Omit<Task, "id" | "createdAt" | "completedAt">): Promise<Task> {
  const result = await request<{ ok: true; task: Task }>("/tasks", {
    method: "POST",
    body: JSON.stringify(task),
  });
  return result.task;
}

export async function patchTask(taskId: string, patch: Partial<Task>): Promise<Task> {
  const result = await request<{ ok: true; task: Task }>(`/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
  return result.task;
}

export async function completeTask(taskId: string, note?: string): Promise<Task> {
  const result = await request<{ ok: true; task: Task }>(`/tasks/${taskId}/complete`, {
    method: "POST",
    body: JSON.stringify({ note: note || "" }),
  });
  return result.task;
}

export function listActivities(params: { page?: number; pageSize?: number } = {}) {
  return request<PaginatedResponse<Activity>>(`/activities${query({ page: params.page, pageSize: params.pageSize })}`);
}

export function getOpsStatus() {
  return request<OpsStatus>("/ops/status");
}

export function listAudit(
  params: {
    page?: number;
    pageSize?: number;
    action?: string;
    userId?: string;
    result?: string;
    from?: string;
    to?: string;
  } = {}
) {
  return request<PaginatedResponse<AuditEntry>>(
    `/audit${query({
      page: params.page,
      pageSize: params.pageSize,
      action: params.action,
      userId: params.userId,
      result: params.result,
      from: params.from,
      to: params.to,
    })}`
  );
}
