import { beforeEach, expect, test, vi } from "vitest";
import { listAudit } from "./workspace";
import { request } from "./client";

vi.mock("./client", () => ({
  request: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(request).mockReset();
  vi.mocked(request).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
});

test("listAudit sends filter query parameters", async () => {
  await listAudit({
    page: 2,
    pageSize: 10,
    action: "login",
    userId: "user-1",
    result: "fail",
    from: "2026-06-01T00:00:00.000Z",
    to: "2026-06-02T00:00:00.000Z",
  });

  const path = vi.mocked(request).mock.calls[0][0] as string;
  const url = new URL(path, "http://localhost");
  expect(url.pathname).toBe("/audit");
  expect(url.searchParams.get("page")).toBe("2");
  expect(url.searchParams.get("pageSize")).toBe("10");
  expect(url.searchParams.get("action")).toBe("login");
  expect(url.searchParams.get("userId")).toBe("user-1");
  expect(url.searchParams.get("result")).toBe("fail");
  expect(url.searchParams.get("from")).toBe("2026-06-01T00:00:00.000Z");
  expect(url.searchParams.get("to")).toBe("2026-06-02T00:00:00.000Z");
});

test("listAudit omits empty filters", async () => {
  await listAudit({ page: 1, action: "", result: "all" });

  const path = vi.mocked(request).mock.calls[0][0] as string;
  const url = new URL(path, "http://localhost");
  expect(url.pathname).toBe("/audit");
  expect(url.searchParams.get("page")).toBe("1");
  expect(url.searchParams.has("action")).toBe(false);
  expect(url.searchParams.has("result")).toBe(false);
});
