import { request } from "./client";

export interface LoginResponse {
  user: {
    id: string;
    account: string;
    name: string;
    title: string;
    role: "owner" | "operations" | "therapist";
  };
}

export function login(account: string, password: string, workspaceCode?: string, rememberDevice = false) {
  return request<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ account, password, workspaceCode, rememberDevice }),
  });
}

export function session() {
  return request<LoginResponse>("/auth/session");
}

export function logout() {
  return request<{ ok: true }>("/auth/logout", { method: "POST" });
}

export function health() {
  return request<{ ok: true }>("/health");
}
