import { request } from "./client";
import type { PaginatedResponse } from "./workspace";

export interface User {
  id: string;
  account: string;
  name: string;
  title: string;
  role: "owner" | "operations" | "therapist";
}

export interface CreateUserRequest {
  account: string;
  password: string;
  name: string;
  title: string;
  role: "owner" | "operations" | "therapist";
}

export interface ChangePasswordRequest {
  newPassword: string;
}

export function listUsers(params: { page?: number; pageSize?: number; search?: string; role?: string } = {}) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "" && value !== "all") q.set(key, String(value));
  }
  const suffix = q.toString() ? `?${q.toString()}` : "";
  return request<PaginatedResponse<User>>(`/users${suffix}`);
}

export function createUser(data: CreateUserRequest) {
  return request<{ ok: true; user: User }>("/users", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function deleteUser(id: string) {
  return request<{ ok: true }>(`/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function changePassword(id: string, newPassword: string) {
  return request<{ ok: true }>(`/users/${encodeURIComponent(id)}/change-password`, {
    method: "POST",
    body: JSON.stringify({ newPassword }),
  });
}
