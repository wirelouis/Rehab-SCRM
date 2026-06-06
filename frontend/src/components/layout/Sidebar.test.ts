/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const source = readFileSync("src/components/layout/Sidebar.vue", "utf-8");

test("sidebar navigation is filtered by route permissions", () => {
  expect(source).toContain('users: ["users.manage"]');
  expect(source).toContain('settings: ["settings.view", "ops.view", "sync.manage"]');
  expect(source).toContain("navigationOrder.filter(canSeeRoute)");
  expect(source).not.toContain("roleMeta[role].nav.filter");
});
