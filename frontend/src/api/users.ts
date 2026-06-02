import { request } from "./client";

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
