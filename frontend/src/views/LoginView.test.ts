/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const source = readFileSync("src/views/LoginView.vue", "utf-8");

test("login connection fields are hidden outside dev or explicit debug mode", () => {
  expect(source).toContain('import.meta.env.DEV || import.meta.env.VITE_SHOW_LOGIN_CONNECTION === "true"');
  expect(source).toContain('<div v-if="showConnectionFields" class="grid grid-cols-2 gap-4">');
});

test("production login backend errors do not point users to hidden connection fields", () => {
  expect(source).toContain("showConnectionFields");
  expect(source).toContain("后端服务不可用，请联系管理员检查 /api 反向代理。");
});

test("login view offers remember-device without storing passwords", () => {
  expect(source).toContain("记住此设备 30 天");
  expect(source).toContain('import Checkbox from "@/components/ui/Checkbox.vue"');
  expect(source).toContain('const REMEMBER_DEVICE_KEY = "rehab_scrm_remember_device_v1"');
  expect(source).toContain("rememberDevice: loadRememberPreference()");
  expect(source).toContain("saveRememberPreference(form.rememberDevice)");
  expect(source).toContain("authApi.login(form.account, form.password, form.workspaceCode, form.rememberDevice)");
  expect(source).toContain('localStorage.setItem(REMEMBER_DEVICE_KEY, "1")');
  expect(source).not.toMatch(/localStorage\.setItem\([^)]*password/i);
  expect(source).not.toMatch(/sessionStorage\.setItem\([^)]*password/i);
});

test("login view keeps browser password manager hints", () => {
  expect(source).toContain('autocomplete="username"');
  expect(source).toContain('autocomplete="current-password"');
});
