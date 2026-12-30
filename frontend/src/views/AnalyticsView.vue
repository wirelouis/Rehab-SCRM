<script setup lang="ts">
import { computed } from "vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { permissionCatalog, roleMeta, stageOptions, stageRate, type Role } from "@/lib/seeds";
import { summaryMetrics, stageFunnel, recentTrend, taskCompletionByUser } from "@/lib/analytics";
import MetricCard from "@/components/common/MetricCard.vue";
import BarChart from "@/components/common/BarChart.vue";
import Sparkline from "@/components/common/Sparkline.vue";
import SectionHeader from "@/components/common/SectionHeader.vue";
import EmptyState from "@/components/common/EmptyState.vue";
import Card from "@/components/ui/Card.vue";
import Pill from "@/components/common/Pill.vue";

const workspace = useWorkspaceStore();

const metrics = computed(() =>
  workspace.sync.backendConnected ? workspace.customerOverview.metrics : summaryMetrics(workspace.customers)
);
const funnel = computed(() =>
  workspace.sync.backendConnected
    ? stageOptions.map((stage) => ({
        stage,
        count: workspace.customerOverview.stageDistribution[stage] || 0,
        rate: stageRate(stage),
      }))
    : stageFunnel(workspace.customers)
);
const trend = computed(() =>
  workspace.sync.backendConnected ? workspace.customerOverview.recentTrend : recentTrend(workspace.customers, 30)
);
const completion = computed(() =>
  workspace.sync.backendConnected
    ? workspace.taskOverview.completionByUser
    : taskCompletionByUser(workspace.tasks, workspace.users)
);

const funnelLabels = computed(() => funnel.value.map((f) => f.stage));
const funnelValues = computed(() => funnel.value.map((f) => f.count));

const trendLabels = computed(() => trend.value.map((t) => t.label));
const trendValues = computed(() => trend.value.map((t) => t.value));
const trendTotal = computed(() => trendValues.value.reduce((a, b) => a + b, 0));

const completionLabels = computed(() => completion.value.map((c) => c.name));
const completionValues = computed(() => completion.value.map((c) => c.rate));

function permLabelsForRole(role: Role): string[] {
  const enabled = new Set(workspace.permissions[role] || []);
  const labels: string[] = [];
  permissionCatalog.forEach((group) => {
    group.items.forEach((item) => {
      if (enabled.has(item.id)) labels.push(item.label);
    });
  });
  return labels;
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="workspace-heading">经营分析</h1>
      <p class="workspace-sub">门店客户结构、阶段推进与团队执行概览</p>
    </div>

    <div class="metrics-grid">
      <MetricCard label="经营客户规模" :value="metrics.count" unit="位" tone="brand" hint="当前纳入分析的客户数" />
      <MetricCard
        label="有续费意向"
        :value="workspace.customerOverview.interestedCount ?? 0"
        unit="位"
        tone="ok"
        hint="意向为有意向或高意向的客户数"
      />
      <MetricCard
        label="风险客户比例"
        :value="metrics.count ? metrics.highRiskPct + '%' : '—'"
        :tone="metrics.count ? 'danger' : 'slate'"
        hint="风险等级较高的客户占比"
      />
      <MetricCard
        label="续费意向待评估"
        :value="workspace.customerOverview.unassessedCount ?? 0"
        unit="位"
        tone="warn"
        hint="尚未记录续费意向的客户数"
      />
    </div>

    <div class="grid gap-6 lg:grid-cols-2">
      <Card class="p-6">
        <SectionHeader title="客户阶段结构" description="各阶段客户数量分布" />
        <EmptyState v-if="metrics.count === 0" title="暂无客户数据" />
        <BarChart v-else :values="funnelValues" :labels="funnelLabels" unit=" 人" :height="240" />
      </Card>

      <Card class="p-6">
        <SectionHeader title="最近联系日期分布" :description="`近 30 天内建档或跟进 · ${trendTotal} 人`" />
        <EmptyState v-if="trendTotal === 0" title="近 30 天暂无建档或跟进记录" />
        <Sparkline v-else :values="trendValues" :labels="trendLabels" :height="240" />
      </Card>
    </div>

    <Card class="p-6">
      <SectionHeader title="任务完成率（按负责人）" description="已完成 / 全部分配任务" />
      <EmptyState v-if="completion.length === 0" title="还没有可统计的任务" />
      <BarChart
        v-else
        :values="completionValues"
        :labels="completionLabels"
        :horizontal="true"
        :max="100"
        unit="%"
        :height="Math.max(140, completion.length * 48)"
      />
    </Card>

    <Card class="p-6">
      <SectionHeader title="人员与权限" description="各成员当前启用的权限项" />
      <EmptyState v-if="workspace.teamMembers.length === 0" title="还没有成员" />
      <div v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="user in workspace.teamMembers"
          :key="user.id"
          class="rounded-xl border border-border bg-muted/30 p-4"
        >
          <div class="flex items-center justify-between gap-2">
            <div>
              <div class="text-sm font-medium">{{ user.name }}</div>
              <div class="text-xs text-muted-foreground">
                {{ user.title === roleMeta[user.role]?.label ? "" : user.title }}
              </div>
            </div>
            <Pill :tone="(roleMeta[user.role]?.tone as any) || 'slate'">{{ roleMeta[user.role]?.label }}</Pill>
          </div>
          <div class="mt-3 flex flex-wrap gap-1">
            <span
              v-for="label in permLabelsForRole(user.role)"
              :key="label"
              class="rounded-md bg-card px-1.5 py-0.5 text-[11px] text-muted-foreground"
              >{{ label }}</span
            >
          </div>
        </div>
      </div>
    </Card>
  </div>
</template>
