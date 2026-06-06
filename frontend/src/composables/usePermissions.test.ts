import { beforeEach, expect, test } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { usePermissions } from "./usePermissions";

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
});

test("owner can use protected frontend capabilities even if the permission matrix drifts", () => {
  const auth = useAuthStore();
  const workspace = useWorkspaceStore();
  workspace.data.permissions.owner = [];
  auth.setSession({ id: "owner-1", account: "owner", name: "Owner", title: "", role: "owner" });

  const permissions = usePermissions();

  expect(permissions.can("ai.manage")).toBe(true);
  expect(permissions.canManageAi.value).toBe(true);
  expect(permissions.canGenerateAi.value).toBe(true);
});

test("non-owner permissions still come from the role matrix", () => {
  const auth = useAuthStore();
  const workspace = useWorkspaceStore();
  workspace.data.permissions.operations = ["ops.view", "users.manage"];
  auth.setSession({ id: "ops-1", account: "ops", name: "Ops", title: "", role: "operations" });

  const permissions = usePermissions();

  expect(permissions.can("ops.view")).toBe(true);
  expect(permissions.canManageUsers.value).toBe(true);
  expect(permissions.can("ai.manage")).toBe(false);
  expect(permissions.canManageAi.value).toBe(false);
});

test("permissions.manage no longer implies frontend user management", () => {
  const auth = useAuthStore();
  const workspace = useWorkspaceStore();
  workspace.data.permissions.operations = ["permissions.manage"];
  auth.setSession({ id: "ops-2", account: "ops2", name: "Ops 2", title: "", role: "operations" });

  const permissions = usePermissions();

  expect(permissions.canManagePermissions.value).toBe(true);
  expect(permissions.canManageUsers.value).toBe(false);
});
