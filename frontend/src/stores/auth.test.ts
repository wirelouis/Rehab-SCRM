import { describe, it, expect, beforeEach, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { useAuthStore } from "@/stores/auth";
import * as authApi from "@/api/auth";

vi.mock("@/api/auth", () => ({
  session: vi.fn(),
}));

describe("auth store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.mocked(authApi.session).mockReset();
  });

  it("is unauthenticated by default", () => {
    const store = useAuthStore();
    expect(store.isAuthenticated).toBe(false);
    expect(store.role).toBeNull();
  });

  it("sets session and exposes role", () => {
    const store = useAuthStore();
    store.setSession({ id: "u1", account: "a", name: "Alice", title: "Owner", role: "owner" });
    expect(store.isAuthenticated).toBe(true);
    expect(store.role).toBe("owner");
    expect(store.user?.name).toBe("Alice");
  });

  it("clear() removes session", () => {
    const store = useAuthStore();
    store.setSession({ id: "u1", account: "a", name: "Alice", title: "Owner", role: "owner" });
    store.clear();
    expect(store.isAuthenticated).toBe(false);
    expect(store.status).toBe("anonymous");
  });

  it("hydrate() restores cached user without trusting it as authenticated", () => {
    localStorage.setItem(
      "rehab_scrm_auth_v1",
      JSON.stringify({
        user: { id: "u2", account: "b", name: "Bob", title: "Ops", role: "operations" },
      })
    );
    const store = useAuthStore();
    store.hydrate();
    expect(store.isAuthenticated).toBe(false);
    expect(store.role).toBe("operations");
  });

  it("hydrate() ignores malformed cache", () => {
    localStorage.setItem("rehab_scrm_auth_v1", "{not-json");
    const store = useAuthStore();
    expect(() => store.hydrate()).not.toThrow();
    expect(store.isAuthenticated).toBe(false);
  });

  it("verifySession() authenticates from HttpOnly cookie session", async () => {
    vi.mocked(authApi.session).mockResolvedValue({
      user: { id: "u3", account: "c", name: "Cara", title: "Therapist", role: "therapist" },
    });
    const store = useAuthStore();
    await expect(store.verifySession()).resolves.toBe(true);
    expect(store.isAuthenticated).toBe(true);
    expect(store.user?.name).toBe("Cara");
  });

  it("verifySession() clears stale cached user when cookie session is invalid", async () => {
    vi.mocked(authApi.session).mockRejectedValue(new Error("unauthorized"));
    const store = useAuthStore();
    store.hydrate();
    await expect(store.verifySession()).resolves.toBe(false);
    expect(store.user).toBeNull();
    expect(store.status).toBe("anonymous");
  });
});
