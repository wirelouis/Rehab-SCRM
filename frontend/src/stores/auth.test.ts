import { describe, it, expect, beforeEach } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { useAuthStore } from "@/stores/auth";

describe("auth store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
  });

  it("is unauthenticated by default", () => {
    const store = useAuthStore();
    expect(store.isAuthenticated).toBe(false);
    expect(store.role).toBeNull();
  });

  it("sets session and exposes role", () => {
    const store = useAuthStore();
    store.setSession({ id: "u1", account: "a", name: "Alice", title: "Owner", role: "owner" }, "token-abc");
    expect(store.isAuthenticated).toBe(true);
    expect(store.role).toBe("owner");
    expect(store.user?.name).toBe("Alice");
  });

  it("clear() removes session", () => {
    const store = useAuthStore();
    store.setSession({ id: "u1", account: "a", name: "Alice", title: "Owner", role: "owner" }, "token-abc");
    store.clear();
    expect(store.isAuthenticated).toBe(false);
    expect(store.token).toBe("");
  });

  it("hydrate() restores session from localStorage", () => {
    localStorage.setItem(
      "rehab_scrm_auth_v1",
      JSON.stringify({
        user: { id: "u2", account: "b", name: "Bob", title: "Ops", role: "operations" },
        token: "tok-xyz",
      })
    );
    const store = useAuthStore();
    store.hydrate();
    expect(store.isAuthenticated).toBe(true);
    expect(store.role).toBe("operations");
  });

  it("hydrate() ignores malformed cache", () => {
    localStorage.setItem("rehab_scrm_auth_v1", "{not-json");
    const store = useAuthStore();
    expect(() => store.hydrate()).not.toThrow();
    expect(store.isAuthenticated).toBe(false);
  });
});
