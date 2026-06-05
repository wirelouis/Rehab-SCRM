import { describe, it, expect, beforeEach, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { useWorkspaceStore, type Customer, type Task } from "@/stores/workspace";
import { today, addDays } from "@/composables/useDates";
import * as workspaceApi from "@/api/workspace";

vi.mock("@/api/workspace", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/workspace")>();
  return {
    ...actual,
    patchAi: vi.fn(async () => ({ ok: true })),
  };
});

function seedCustomer(over: Partial<Customer> = {}): Omit<Customer, "id" | "followups" | "ai"> {
  return {
    name: "测试客户",
    gender: "女",
    age: 42,
    phone: "13800000000",
    source: "线下",
    stage: "初诊建档",
    status: "待跟进",
    riskLevel: 3,
    issue: "腰椎",
    assessment: "",
    goal: "缓解",
    contraindications: "",
    nextFollowupDate: "",
    nextTreatmentDate: "",
    tags: [],
    operationsOwnerId: "",
    therapistId: "",
    packageValue: 0,
    expectedRenewalValue: 0,
    renewalIntent: "未评估",
    riskReason: "",
    lastVisit: today(),
    adherence: "中",
    intentScore: 60,
    summary: "",
    memberMessage: "",
    teamPlan: "",
    ...over,
  };
}

describe("workspace store", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    vi.mocked(workspaceApi.patchAi).mockClear();
  });

  it("starts with empty collections and default permissions", () => {
    const store = useWorkspaceStore();
    expect(store.customers).toHaveLength(0);
    expect(store.tasks).toHaveLength(0);
    expect(store.permissions.owner).toContain("analytics.view");
  });

  it("addCustomer appends and logs activity", async () => {
    const store = useWorkspaceStore();
    const c = await store.addCustomer(seedCustomer());
    expect(store.customers).toHaveLength(1);
    expect(c.id).toMatch(/^customer-/);
    expect(c.followups).toEqual([]);
    expect(store.activities[0]?.type).toBe("新建客户");
  });

  it("addFollowup updates lastVisit and prepends followup", async () => {
    const store = useWorkspaceStore();
    const c = await store.addCustomer(seedCustomer({ lastVisit: "2024-01-01" }));
    await store.addFollowup(
      c.id,
      {
        date: "2024-06-01",
        type: "回访",
        summary: "状态良好",
        progress: "",
        attention: "",
        feeling: "",
        plan: "",
      },
      "Alice"
    );
    const fresh = store.customerById(c.id);
    expect(fresh?.followups).toHaveLength(1);
    expect(fresh?.lastVisit).toBe("2024-06-01");
  });

  it("completeTask marks done and only creates follow-up when requested", async () => {
    const store = useWorkspaceStore();
    const c = await store.addCustomer(seedCustomer());
    const task: Task = {
      id: "task-1",
      customerId: c.id,
      title: "首次回访",
      type: "客户回访",
      dueDate: today(),
      priority: "high",
      status: "open",
      assignedRole: "therapist",
      assignedUserId: "",
      note: "",
      createdAt: today(),
      completedAt: "",
    };
    store.data.tasks.push(task);
    await store.completeTask("task-1", "Alice");
    const done = store.tasks.find((t) => t.id === "task-1");
    expect(done?.status).toBe("done");
    expect(store.tasks.find((t) => t.type === "治疗记录复盘")).toBeUndefined();

    const nextTask: Task = {
      ...task,
      id: "task-2",
      status: "open",
      completedAt: "",
    };
    store.data.tasks.push(nextTask);
    await store.completeTask("task-2", "Alice", { createNext: true });
    const seedTask = store.tasks.find((t) => t.type === "治疗记录复盘");
    expect(seedTask).toBeDefined();
    expect(seedTask?.status).toBe("open");
  });

  it("snoozeTask advances due date by N days", () => {
    const store = useWorkspaceStore();
    const task: Task = {
      id: "task-2",
      customerId: "c1",
      title: "回访",
      type: "客户回访",
      dueDate: today(),
      priority: "medium",
      status: "open",
      assignedRole: "operations",
      assignedUserId: "",
      note: "",
      createdAt: today(),
      completedAt: "",
    };
    store.data.tasks.push(task);
    store.snoozeTask("task-2", 3, "Alice");
    expect(store.tasks.find((t) => t.id === "task-2")?.dueDate).toBe(addDays(today(), 3));
  });

  it("addUser validates and rejects duplicates", () => {
    const store = useWorkspaceStore();
    const ok = store.addUser({ name: "Eve", account: "eve", password: "secret123", role: "operations" });
    expect(ok.ok).toBe(true);
    expect(store.users).toHaveLength(1);

    const dup = store.addUser({ name: "Eve2", account: "eve", password: "secret123", role: "operations" });
    expect(dup.ok).toBe(false);
    expect(dup.error).toMatch(/已存在/);

    const short = store.addUser({ name: "X", account: "x", password: "123", role: "owner" });
    expect(short.ok).toBe(false);
    expect(short.error).toMatch(/至少 8 位/);

    const blank = store.addUser({ name: "", account: "z", password: "secret123", role: "owner" });
    expect(blank.ok).toBe(false);
  });

  it("removeUser blocks self-deletion", () => {
    const store = useWorkspaceStore();
    const created = store.addUser({ name: "Eve", account: "eve", password: "secret123", role: "operations" });
    const id = created.user!.id;
    expect(store.removeUser(id, id).ok).toBe(false);
    expect(store.removeUser(id, "other").ok).toBe(true);
    expect(store.users).toHaveLength(0);
  });

  it("updateUserPassword enforces length and currentPassword check", () => {
    const store = useWorkspaceStore();
    const { user } = store.addUser({ name: "Eve", account: "eve", password: "secret123", role: "owner" });
    expect(store.updateUserPassword(user!.id, "short").ok).toBe(false);
    expect(store.updateUserPassword(user!.id, "newsecret", { requireCurrent: true, currentPassword: "wrong" }).ok).toBe(
      false
    );
    expect(
      store.updateUserPassword(user!.id, "newsecret", { requireCurrent: true, currentPassword: "secret123" }).ok
    ).toBe(true);
  });

  it("toggleRolePermission adds and removes", () => {
    const store = useWorkspaceStore();
    expect(store.roleHasPermission("owner", "analytics.view")).toBe(true);
    store.toggleRolePermission("owner", "analytics.view");
    expect(store.roleHasPermission("owner", "analytics.view")).toBe(false);
    store.toggleRolePermission("owner", "analytics.view");
    expect(store.roleHasPermission("owner", "analytics.view")).toBe(true);
  });

  it("resetRolePermissions restores defaults", () => {
    const store = useWorkspaceStore();
    store.toggleRolePermission("owner", "analytics.view");
    store.resetRolePermissions("owner");
    expect(store.roleHasPermission("owner", "analytics.view")).toBe(true);
  });

  it("exportSnapshot / importSnapshot round-trip", () => {
    const store = useWorkspaceStore();
    store.addCustomer(seedCustomer({ name: "Snapshot 客户" }));
    const json = store.exportSnapshot();
    store.resetToSeed();
    expect(store.customers).toHaveLength(0);
    const result = store.importSnapshot(json);
    expect(result.ok).toBe(true);
    expect(store.customers[0]?.name).toBe("Snapshot 客户");
  });

  it("importSnapshot rejects garbage", () => {
    const store = useWorkspaceStore();
    const result = store.importSnapshot("not json");
    expect(result.ok).toBe(false);
  });

  it("derived getters reflect data", () => {
    const store = useWorkspaceStore();
    store.addCustomer(seedCustomer({ riskLevel: 5, status: "待续费" }));
    store.addCustomer(seedCustomer({ riskLevel: 2 }));
    expect(store.highRiskCustomers).toHaveLength(1);
    expect(store.renewalCustomers).toHaveLength(1);
    expect(store.stageDistribution["初诊建档"]).toBe(2);
  });

  it("openTasks excludes done and sorts by due date", () => {
    const store = useWorkspaceStore();
    const mkTask = (id: string, due: string, status: Task["status"] = "open"): Task => ({
      id,
      customerId: "c",
      title: id,
      type: "x",
      dueDate: due,
      priority: "medium",
      status,
      assignedRole: "operations",
      assignedUserId: "",
      note: "",
      createdAt: today(),
      completedAt: "",
    });
    store.data.tasks.push(
      mkTask("late", addDays(today(), 5)),
      mkTask("early", addDays(today(), 1)),
      mkTask("done", today(), "done")
    );
    expect(store.openTasks.map((t) => t.id)).toEqual(["early", "late"]);
  });

  it("persist() strips password and apiKey from localStorage", async () => {
    const store = useWorkspaceStore();
    store.addUser({ name: "Eve", account: "eve", password: "secret123", role: "owner" });
    store.data.ai.apiKey = "sk-very-secret-key";
    // 触发深度 watcher
    await new Promise((r) => setTimeout(r, 0));
    const raw = localStorage.getItem("rehab_scrm_vue_workspace_v2_shell");
    expect(raw).toBeTruthy();
    expect(raw!).not.toContain("secret123");
    expect(raw!).not.toContain("sk-very-secret-key");
    const parsed = JSON.parse(raw!);
    expect(parsed.users[0].password).toBeUndefined();
    expect(parsed.ai.apiKey).toBe("");
  });

  it("saveAiToBackend strips masked key but sends newly typed plain key", async () => {
    const store = useWorkspaceStore();
    store.data.sync.backendConnected = true;
    store.data.ai = {
      enabled: true,
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      apiKey: "******abcd",
      temperature: 0.4,
      lastCheckedAt: "",
    };

    await store.saveAiToBackend();
    let payload = vi.mocked(workspaceApi.patchAi).mock.calls.at(-1)?.[0];
    expect(payload).not.toHaveProperty("apiKey");

    store.data.ai.apiKey = "sk-new-secret";
    await store.saveAiToBackend();
    payload = vi.mocked(workspaceApi.patchAi).mock.calls.at(-1)?.[0];
    expect(payload?.apiKey).toBe("sk-new-secret");
  });

  it("clearLocal() wipes localStorage and resets workspace", () => {
    const store = useWorkspaceStore();
    store.addCustomer(seedCustomer({ name: "应被清除" }));
    store.clearLocal();
    expect(localStorage.getItem("rehab_scrm_vue_workspace_v2_shell")).toBeNull();
    expect(store.customers).toHaveLength(0);
  });
});
