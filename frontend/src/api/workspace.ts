import { request } from "./client";
import type { WorkspaceData } from "@/stores/workspace";

interface WorkspaceEnvelope {
  workspace: WorkspaceData;
  summary?: unknown;
}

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
