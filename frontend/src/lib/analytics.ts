import { stageOptions, stageRate } from "@/lib/seeds";
import { addDays, today } from "@/composables/useDates";
import type { Customer, Task, WorkspaceUser } from "@/stores/workspace";

/** 顶部 4 个汇总指标 */
export function summaryMetrics(customers: Customer[]) {
  const count = customers.length;
  const avgIntent = count
    ? Math.round(customers.reduce((sum, c) => sum + (c.intentScore || 0), 0) / count)
    : 0;
  const highRiskPct = count
    ? Math.round((customers.filter((c) => c.riskLevel >= 4).length / count) * 100)
    : 0;
  const avgStage = count
    ? Math.round(customers.reduce((sum, c) => sum + stageRate(c.stage), 0) / count)
    : 0;
  return { count, avgIntent, highRiskPct, avgStage };
}

/** 阶段漏斗：每个阶段的客户数 + 推进率 */
export function stageFunnel(customers: Customer[]) {
  return stageOptions.map((stage) => ({
    stage,
    count: customers.filter((c) => c.stage === stage).length,
    rate: stageRate(stage),
  }));
}

/**
 * 近 N 天「新增/活跃」客户趋势。
 * 以 customer.lastVisit 落在日期上做计数（legacy 无独立 createdAt，沿用 lastVisit 近似）。
 */
export function recentTrend(customers: Customer[], days = 30) {
  const buckets: { date: string; label: string; value: number }[] = [];
  const start = addDays(today(), -(days - 1));
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    buckets.push({ date, label: date.slice(5), value: 0 });
  }
  const index = new Map(buckets.map((b, i) => [b.date, i]));
  customers.forEach((c) => {
    const i = index.get(c.lastVisit);
    if (i !== undefined) buckets[i].value += 1;
  });
  return buckets;
}

/** 按负责人聚合任务完成率 */
export function taskCompletionByUser(tasks: Task[], users: WorkspaceUser[]) {
  return users
    .map((user) => {
      const mine = tasks.filter((t) => t.assignedUserId === user.id);
      const done = mine.filter((t) => t.status === "done").length;
      const total = mine.length;
      return {
        userId: user.id,
        name: user.name,
        done,
        total,
        rate: total ? Math.round((done / total) * 100) : 0,
      };
    })
    .filter((row) => row.total > 0)
    .sort((a, b) => b.rate - a.rate);
}
