import { describe, it, expect } from "vitest";
import { summaryMetrics, stageFunnel, taskCompletionByUser } from "@/lib/analytics";
import type { Customer, Task, WorkspaceUser } from "@/stores/workspace";

const mockCustomers: Customer[] = [
  { id: "c1", name: "A", stage: "初诊建档", status: "待跟进", riskLevel: 2, intentScore: 80 } as Customer,
  { id: "c2", name: "B", stage: "改善期", status: "待续费", riskLevel: 4, intentScore: 60 } as Customer,
  { id: "c3", name: "C", stage: "初诊建档", status: "待跟进", riskLevel: 5, intentScore: 40 } as Customer,
];

describe("analytics", () => {
  it("summaryMetrics calculates correctly", () => {
    const m = summaryMetrics(mockCustomers);
    expect(m.count).toBe(3);
    expect(m.avgIntent).toBe(60);
    expect(m.highRiskPct).toBe(67);
  });

  it("stageFunnel groups by stage", () => {
    const funnel = stageFunnel(mockCustomers);
    const first = funnel.find((f) => f.stage === "初诊建档");
    expect(first?.count).toBe(2);
  });

  it("taskCompletionByUser aggregates", () => {
    const tasks: Task[] = [
      { id: "t1", assignedUserId: "u1", status: "done" } as Task,
      { id: "t2", assignedUserId: "u1", status: "open" } as Task,
      { id: "t3", assignedUserId: "u2", status: "done" } as Task,
    ];
    const users: WorkspaceUser[] = [
      { id: "u1", name: "User1" } as WorkspaceUser,
      { id: "u2", name: "User2" } as WorkspaceUser,
    ];
    const result = taskCompletionByUser(tasks, users);
    expect(result.find((r) => r.userId === "u1")?.rate).toBe(50);
    expect(result.find((r) => r.userId === "u2")?.rate).toBe(100);
  });
});
