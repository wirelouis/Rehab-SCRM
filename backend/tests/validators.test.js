const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateLogin,
  validateSync,
  validateCustomerPatch,
  validateTaskPatch,
  validateMetaPatch,
  validateAiPatch,
  validateOnboardingPatch,
  validateUserCreate,
  validatePasswordChange,
} = require("../lib/validators");

// ─── Login ───
test("validateLogin: rejects non-objects", () => {
  assert.equal(validateLogin(null), "请求体格式错误");
  assert.equal(validateLogin("string"), "请求体格式错误");
});

test("validateLogin: requires account and password", () => {
  assert.equal(validateLogin({}), "账号不能为空");
  assert.equal(validateLogin({ account: "  " }), "账号不能为空");
  assert.equal(validateLogin({ account: "alice" }), "密码不能为空");
  assert.equal(validateLogin({ account: "alice", password: "" }), "密码不能为空");
});

test("validateLogin: enforces length cap", () => {
  const long = "x".repeat(129);
  assert.equal(validateLogin({ account: long, password: "ok" }), "账号长度超限");
  assert.equal(validateLogin({ account: "ok", password: long }), "密码长度超限");
});

test("validateLogin: passes valid input", () => {
  assert.equal(validateLogin({ account: "alice", password: "secret" }), null);
  assert.equal(validateLogin({ account: "alice", password: "secret", workspaceCode: "ws-1" }), null);
  assert.equal(validateLogin({ account: "alice", password: "secret", rememberDevice: true }), null);
  assert.equal(validateLogin({ account: "alice", password: "secret", rememberDevice: false }), null);
});

test("validateLogin: rejects invalid remember device value", () => {
  assert.equal(validateLogin({ account: "alice", password: "secret", rememberDevice: "true" }), "记住此设备格式错误");
});

// ─── Customer PATCH ───
test("validateCustomerPatch: rejects unknown fields", () => {
  assert.match(validateCustomerPatch({ hackerField: "x" }), /未知字段/);
});

test("validateCustomerPatch: rejects invalid stage", () => {
  assert.match(validateCustomerPatch({ stage: "invalid" }), /stage/);
});

test("validateCustomerPatch: rejects invalid status", () => {
  assert.match(validateCustomerPatch({ status: "invalid" }), /status/);
});

test("validateCustomerPatch: rejects invalid riskLevel", () => {
  assert.match(validateCustomerPatch({ riskLevel: 0 }), /riskLevel/);
  assert.match(validateCustomerPatch({ riskLevel: 6 }), /riskLevel/);
  assert.match(validateCustomerPatch({ riskLevel: 2.5 }), /riskLevel/);
});

test("validateCustomerPatch: rejects invalid age", () => {
  assert.match(validateCustomerPatch({ age: -1 }), /age/);
  assert.match(validateCustomerPatch({ age: 200 }), /age/);
  assert.match(validateCustomerPatch({ age: "thirty" }), /age/);
});

test("validateCustomerPatch: rejects invalid packageValue", () => {
  assert.match(validateCustomerPatch({ packageValue: -100 }), /packageValue/);
});

test("validateCustomerPatch: passes valid patch", () => {
  assert.equal(validateCustomerPatch({ name: "张三", stage: "改善期", riskLevel: 3 }), null);
  assert.equal(validateCustomerPatch({ tags: ["肩颈", "白领"] }), null);
});

// ─── Task PATCH ───
test("validateTaskPatch: rejects unknown fields", () => {
  assert.match(validateTaskPatch({ foo: "bar" }), /未知字段/);
});

test("validateTaskPatch: rejects invalid priority", () => {
  assert.match(validateTaskPatch({ priority: "urgent" }), /priority/);
});

test("validateTaskPatch: rejects invalid status", () => {
  assert.match(validateTaskPatch({ status: "pending" }), /status/);
});

test("validateTaskPatch: rejects invalid assignedRole", () => {
  assert.match(validateTaskPatch({ assignedRole: "admin" }), /assignedRole/);
});

test("validateTaskPatch: rejects invalid dueDate", () => {
  assert.match(validateTaskPatch({ dueDate: "not-a-date" }), /dueDate/);
});

test("validateTaskPatch: passes valid patch", () => {
  assert.equal(validateTaskPatch({ status: "done", completedAt: "2026-05-30T10:00:00Z" }), null);
  assert.equal(validateTaskPatch({ priority: "high", dueDate: "2026-06-01" }), null);
});

// ─── Meta PATCH ───
test("validateMetaPatch: rejects unknown fields", () => {
  assert.match(validateMetaPatch({ unknown: "x" }), /未知字段/);
});

test("validateMetaPatch: passes valid patch", () => {
  assert.equal(validateMetaPatch({ clinicName: "新门店", branchName: "分店A" }), null);
});

// ─── AI config PATCH ───
test("validateAiPatch: rejects unknown fields", () => {
  assert.match(validateAiPatch({ secret: "x" }), /未知字段/);
});

test("validateAiPatch: rejects invalid baseUrl", () => {
  assert.match(validateAiPatch({ baseUrl: "ftp://bad" }), /baseUrl/);
});

test("validateAiPatch: rejects private/loopback baseUrl (SSRF)", () => {
  for (const url of [
    "http://127.0.0.1/v1",
    "http://localhost/v1",
    "http://192.168.1.1/v1",
    "http://10.0.0.1/v1",
    "http://169.254.169.254/latest",
  ]) {
    assert.match(validateAiPatch({ baseUrl: url }), /内网|回环/, `should reject ${url}`);
  }
});

test("validateAiPatch: rejects invalid temperature", () => {
  assert.match(validateAiPatch({ temperature: 5 }), /temperature/);
});

test("validateAiPatch: passes valid patch", () => {
  assert.equal(validateAiPatch({ enabled: true, baseUrl: "https://api.openai.com/v1", model: "gpt-4" }), null);
});

// ─── Onboarding ───
test("validateOnboardingPatch: rejects unknown fields", () => {
  assert.match(validateOnboardingPatch({ roleConfirmed: true }), /未知字段/);
});

test("validateOnboardingPatch: passes valid confirmation patch", () => {
  assert.equal(validateOnboardingPatch({ permissionsReviewedAt: "2026-06-05T08:00:00.000Z" }), null);
  assert.equal(validateOnboardingPatch({ completedAt: "" }), null);
});

// ─── Sync ───
test("validateSync: requires workspace object", () => {
  assert.equal(validateSync(null), "请求体格式错误");
  assert.equal(validateSync({}), "缺少 workspace 字段");
  assert.equal(validateSync({ workspace: null }), "缺少 workspace 字段");
});

test("validateSync: rejects invalid customer stage in sync", () => {
  const ws = { customers: [{ id: "c1", stage: "bogus" }] };
  assert.match(validateSync({ workspace: ws }), /stage/);
});

test("validateSync: rejects invalid task priority in sync", () => {
  const ws = { tasks: [{ id: "t1", priority: "urgent" }] };
  assert.match(validateSync({ workspace: ws }), /priority/);
});

test("validateSync: passes valid workspace", () => {
  const ws = {
    meta: { clinicName: "test" },
    customers: [{ id: "c1", stage: "改善期", status: "待跟进", riskLevel: 2 }],
    tasks: [{ id: "t1", priority: "high", status: "open", assignedRole: "operations" }],
    users: [{ id: "u1", account: "boss", role: "owner" }],
  };
  assert.equal(validateSync({ workspace: ws }), null);
});

// ─── User create ───
test("validateUserCreate: rejects missing fields", () => {
  assert.match(validateUserCreate({}), /name/);
  assert.match(validateUserCreate({ name: "x", account: "y" }), /password/);
});

test("validateUserCreate: rejects short password", () => {
  assert.match(validateUserCreate({ name: "x", account: "y", password: "1234567", role: "owner" }), /8/);
});

test("validateUserCreate: rejects invalid role", () => {
  assert.match(validateUserCreate({ name: "x", account: "y", password: "12345678", role: "admin" }), /role/);
});

test("validateUserCreate: passes valid input", () => {
  assert.equal(validateUserCreate({ name: "张三", account: "zhang", password: "abc12345", role: "therapist" }), null);
});

// ─── Password change ───
test("validatePasswordChange: rejects missing newPassword", () => {
  assert.match(validatePasswordChange({}), /newPassword/);
});

test("validatePasswordChange: rejects short password", () => {
  assert.match(validatePasswordChange({ newPassword: "1234567" }), /8/);
});

test("validatePasswordChange: passes valid input", () => {
  assert.equal(validatePasswordChange({ newPassword: "newpass123" }), null);
  assert.equal(validatePasswordChange({ newPassword: "newpass123", currentPassword: "old" }), null);
});
