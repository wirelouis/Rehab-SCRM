const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  VALID_ROLE_IDS,
  VALID_PERMISSION_IDS,
  DEFAULT_ROLE_PERMISSIONS,
  cloneDefaultRolePermissions,
} = require("../lib/permissions");

function frontendSeedsSource() {
  return fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "lib", "seeds.ts"), "utf-8");
}

test("backend permission catalog stays aligned with frontend seeds", () => {
  const source = frontendSeedsSource();
  const frontendPermissionIds = [
    ...new Set([...source.matchAll(/id:\s*"([a-z_.]+)"/g)].map((match) => match[1]).filter((id) => id.includes("."))),
  ].sort();
  assert.deepEqual(frontendPermissionIds, [...VALID_PERMISSION_IDS].sort());

  const defaultsStart = source.indexOf("export const defaultRolePermissions");
  assert.notEqual(defaultsStart, -1);
  const defaultsBlock = source.slice(defaultsStart);
  for (const role of VALID_ROLE_IDS) {
    const match = defaultsBlock.match(new RegExp(`${role}:\\s*\\[([\\s\\S]*?)\\]`));
    assert.ok(match, `missing frontend default permissions for ${role}`);
    const permissions = [...match[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
    assert.deepEqual(permissions, DEFAULT_ROLE_PERMISSIONS[role], `${role} default permissions drifted`);
  }
});

test("default role permission clones are independent", () => {
  const first = cloneDefaultRolePermissions();
  const second = cloneDefaultRolePermissions();
  first.owner.push("test.permission");

  assert.equal(second.owner.includes("test.permission"), false);
  assert.equal(DEFAULT_ROLE_PERMISSIONS.owner.includes("test.permission"), false);
});
