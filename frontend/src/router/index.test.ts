/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const source = readFileSync("src/router/index.ts", "utf-8");

test("protected routes use permission metadata instead of owner-only role gates", () => {
  expect(source).toContain('meta: { title: "用户管理", permission: "users.manage" }');
  expect(source).not.toContain('meta: { title: "用户管理", role: "owner" }');
  expect(
    source.match(/permissionAny: \["customers\.view_all", "customer_pool\.manage", "customer_detail\.view"]/g)
  ).toHaveLength(2);
  expect(source).toContain('meta: { title: "任务中心", permissionAny: ["tasks.view_all", "tasks.execute"] }');
  expect(source).toContain('meta: { title: "系统设置", permissionAny: ["settings.view", "ops.view", "sync.manage"] }');
});
