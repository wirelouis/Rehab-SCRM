const test = require("node:test");
const assert = require("node:assert/strict");
const { validateLogin, validateSync, validatePatch } = require("../lib/validators");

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
});

test("validateSync: requires workspace object", () => {
  assert.equal(validateSync(null), "请求体格式错误");
  assert.equal(validateSync({}), "缺少 workspace 字段");
  assert.equal(validateSync({ workspace: null }), "缺少 workspace 字段");
  assert.equal(validateSync({ workspace: { meta: {} } }), null);
});

test("validatePatch: rejects empty/non-object", () => {
  assert.equal(validatePatch(null), "请求体格式错误");
  assert.equal(validatePatch({}), "没有要更新的字段");
  assert.equal(validatePatch({ name: "x" }), null);
});
