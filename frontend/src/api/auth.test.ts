import { beforeEach, expect, test, vi } from "vitest";
import { login } from "./auth";
import { request } from "./client";

vi.mock("./client", () => ({
  request: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(request).mockReset();
  vi.mocked(request).mockResolvedValue({
    user: {
      id: "user-1",
      account: "alice",
      name: "Alice",
      title: "Owner",
      role: "owner",
    },
  });
});

test("login sends rememberDevice when enabled", async () => {
  await login("alice", "secret", "clinic-a", true);

  expect(request).toHaveBeenCalledWith("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      account: "alice",
      password: "secret",
      workspaceCode: "clinic-a",
      rememberDevice: true,
    }),
  });
});

test("login defaults rememberDevice to false", async () => {
  await login("alice", "secret");

  expect(request).toHaveBeenCalledWith("/auth/login", {
    method: "POST",
    body: JSON.stringify({
      account: "alice",
      password: "secret",
      workspaceCode: undefined,
      rememberDevice: false,
    }),
  });
});
