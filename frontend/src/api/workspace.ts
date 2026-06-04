import { request } from "./client";
import type { WorkspaceData, Customer, Task, Followup } from "@/stores/workspace";

interface WorkspaceEnvelope {
  workspace: WorkspaceData;
  summary?: unknown;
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

// ─── Granular APIs ───

// Customers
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

export async function addFollowup(
  customerId: string,
  followup: { date: string; content: string }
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
export async function createTask(task: Omit<Task, "id" | "createdAt" | "completedAt">): Promise<Task> {
  const result = await request<{ ok: true; task: Task }>("/tasks", {
    method: "POST",
    body: JSON.stringify(task),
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
