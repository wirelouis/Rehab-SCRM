import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export class NoBackendError extends Error {
  constructor() {
    super("Backend is not configured");
    this.name = "NoBackendError";
  }
}

function trimSlash(base: string) {
  return base.replace(/\/+$/, "");
}

export async function request<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const workspace = useWorkspaceStore();
  const auth = useAuthStore();

  const fallback = (import.meta.env.VITE_API_BASE || "").trim();
  const base = trimSlash(workspace.sync.apiBase || fallback);
  if (!base) throw new NoBackendError();

  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (auth.token) {
    headers.set("Authorization", "Bearer " + auth.token);
  }

  const response = await fetch(base + path, { ...init, headers });
  const text = await response.text();
  const payload = text ? safeJson(text) : null;

  if (!response.ok) {
    const message =
      (payload && typeof payload === "object" && (payload as any).message) || response.statusText || "请求失败";
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

function safeJson(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
