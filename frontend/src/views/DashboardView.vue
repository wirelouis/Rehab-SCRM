<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { roleMeta, statusTone, priorityTone, riskTone, riskLabel } from "@/lib/seeds";
import { formatDate, dueLabel, today } from "@/composables/useDates";
import MetricCard from "@/components/common/MetricCard.vue";
import StageProgress from "@/components/common/StageProgress.vue";
import Pill from "@/components/common/Pill.vue";
import SectionHeader from "@/components/common/SectionHeader.vue";
import EmptyState from "@/components/common/EmptyState.vue";
import FirstUseGuide from "@/components/common/FirstUseGuide.vue";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";

const workspace = useWorkspaceStore();
const auth = useAuthStore();
const router = useRouter();

const greeting = computed(() => {
  const hour = new Date().getHours();
  if (hour < 6) return "深夜好";
  if (hour < 12) return "上午好";
  if (hour < 18) return "下午好";
  return "晚上好";
});

const roleTitle = computed(() => (auth.role ? roleMeta[auth.role].dashboardTitle : "工作台"));

const metricList = computed(() => [
  {
    label: "今日跟进",
    value: workspace.todayTasks.length,
    hint: "需在今天完成的任务",
    tone: "brand" as const,
  },
  {
    label: "高风险客户",
    value: workspace.highRiskCustomers.length,
    hint: "风险等级 4 及以上",
    tone: "danger" as const,
  },
  {
    label: "待续费",
    value: workspace.renewalCustomers.length,
    hint: "处于续费窗口的客户",
    tone: "warn" as const,
  },
  {
    label: "客户总数",
    value: workspace.customers.length,
    hint: "活跃在册客户",
    tone: "ok" as const,
  },
]);

const todayList = computed(() => workspace.todayTasks.slice(0, 6));
const upcomingList = computed(() => workspace.openTasks.filter((t) => t.dueDate > today()).slice(0, 6));
const overdueList = computed(() => workspace.overdueTasks.slice(0, 6));
const activityList = computed(() => workspace.activities.slice(0, 8));

function gotoTask(taskId: string) {
  router.push({ name: "tasks", query: { focus: taskId } });
}
function gotoCustomer(id: string) {
  router.push({ name: "customer-detail", params: { id } });
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p class="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          {{ greeting }}，{{ auth.user?.name || "" }}
        </p>
        <h1 class="mt-3 text-2xl font-light tracking-tight">{{ roleTitle }}</h1>
      </div>
      <div class="text-xs text-muted-foreground">
        {{
          new Date().toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" })
        }}
      </div>
    </div>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard
        v-for="m in metricList"
        :key="m.label"
        :label="m.label"
        :value="m.value"
        :hint="m.hint"
        :tone="m.tone"
      />
    </div>

    <FirstUseGuide />

    <div class="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
      <Card class="p-12">
        <SectionHeader title="今日任务" :description="`共 ${workspace.todayTasks.length} 项待处理`">
          <template #actions>
            <Button variant="ghost" size="sm" @click="router.push('/tasks')">查看全部</Button>
          </template>
        </SectionHeader>

        <EmptyState
          v-if="todayList.length === 0"
          title="今天没有待办任务"
          description="可以去客户列表里翻翻有没有需要主动联系的人。"
        />
        <ul v-else class="space-y-3">
          <li
            v-for="task in todayList"
            :key="task.id"
            class="group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-all duration-fast hover:bg-muted/40 hover:shadow-sm hover:border-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            tabindex="0"
            role="button"
            @click="gotoTask(task.id)"
            @keydown.enter="gotoTask(task.id)"
            @keydown.space.prevent="gotoTask(task.id)"
          >
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <Pill :tone="priorityTone(task.priority)">{{ task.type }}</Pill>
                <span class="truncate text-sm font-medium">{{ task.title }}</span>
              </div>
              <p class="mt-1 truncate text-xs text-muted-foreground">
                {{ workspace.customerById(task.customerId)?.name || "未知客户" }} · {{ task.note }}
              </p>
            </div>
            <span class="shrink-0 text-xs text-muted-foreground">{{ dueLabel(task.dueDate) }}</span>
          </li>
        </ul>

        <div v-if="overdueList.length || upcomingList.length" class="mt-6 grid gap-4 sm:grid-cols-2">
          <div v-if="overdueList.length">
            <p class="mb-2 text-xs font-medium uppercase tracking-wide text-[hsl(var(--danger))]">已逾期</p>
            <ul class="space-y-1.5">
              <li
                v-for="task in overdueList"
                :key="task.id"
                class="flex cursor-pointer items-center justify-between rounded-lg border border-[hsl(var(--danger))]/20 bg-[hsl(var(--danger))]/8 px-3 py-2 text-xs transition-all duration-fast hover:bg-[hsl(var(--danger))]/14 hover:shadow-sm hover:border-[hsl(var(--danger))]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                tabindex="0"
                role="button"
                @click="gotoTask(task.id)"
                @keydown.enter="gotoTask(task.id)"
                @keydown.space.prevent="gotoTask(task.id)"
              >
                <span class="truncate">{{ task.title }}</span>
                <span class="shrink-0 text-[hsl(var(--danger))]">{{ dueLabel(task.dueDate) }}</span>
              </li>
            </ul>
          </div>
          <div v-if="upcomingList.length">
            <p class="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">即将到期</p>
            <ul class="space-y-1.5">
              <li
                v-for="task in upcomingList"
                :key="task.id"
                class="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs transition-all duration-fast hover:bg-muted hover:shadow-sm hover:border-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                tabindex="0"
                role="button"
                @click="gotoTask(task.id)"
                @keydown.enter="gotoTask(task.id)"
                @keydown.space.prevent="gotoTask(task.id)"
              >
                <span class="truncate">{{ task.title }}</span>
                <span class="shrink-0 text-muted-foreground">{{ formatDate(task.dueDate) }}</span>
              </li>
            </ul>
          </div>
        </div>
      </Card>

      <Card class="p-12">
        <SectionHeader title="客户阶段分布" description="按阶段查看客户结构" />
        <StageProgress :distribution="workspace.stageDistribution" />
      </Card>
    </div>

    <div class="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
      <Card class="p-12">
        <SectionHeader title="近期动态" description="团队最新的操作流" />
        <EmptyState
          v-if="activityList.length === 0"
          title="还没有动态"
          description="完成任务、新增跟进、新建客户后这里会自动更新。"
        />
        <ul v-else class="space-y-3">
          <li
            v-for="(item, index) in activityList"
            :key="item.id"
            class="flex cursor-pointer items-start gap-3 rounded-lg border border-border px-3 py-2 transition-all duration-fast hover:bg-muted/40 hover:shadow-sm hover:border-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            tabindex="0"
            role="button"
            @click="item.customerId && gotoCustomer(item.customerId)"
            @keydown.enter="item.customerId && gotoCustomer(item.customerId)"
            @keydown.space.prevent="item.customerId && gotoCustomer(item.customerId)"
          >
            <div class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" :class="index < 3 && 'animate-pulse'" />
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline justify-between gap-2">
                <span class="truncate text-sm font-medium">{{ item.type }}</span>
                <span class="shrink-0 text-[11px] text-muted-foreground">{{ formatDate(item.date) }}</span>
              </div>
              <p class="mt-0.5 truncate text-xs text-muted-foreground">
                {{ item.actor }} · {{ workspace.customerById(item.customerId)?.name || "—" }} · {{ item.content }}
              </p>
            </div>
          </li>
        </ul>
      </Card>

      <Card class="p-12">
        <SectionHeader title="高风险客户" description="需要重点关注" />
        <EmptyState v-if="workspace.highRiskCustomers.length === 0" title="目前无高风险" />
        <ul v-else class="space-y-3">
          <li
            v-for="c in workspace.highRiskCustomers.slice(0, 6)"
            :key="c.id"
            class="cursor-pointer rounded-lg border border-border bg-card px-3 py-2.5 transition-all duration-fast hover:bg-muted/40 hover:shadow-sm hover:border-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            tabindex="0"
            role="button"
            @click="gotoCustomer(c.id)"
            @keydown.enter="gotoCustomer(c.id)"
            @keydown.space.prevent="gotoCustomer(c.id)"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-sm">{{ c.name }}</span>
              <Pill :tone="riskTone(c.riskLevel)">{{ riskLabel(c.riskLevel) }}</Pill>
            </div>
            <p class="mt-1 line-clamp-1 text-xs text-muted-foreground">{{ c.issue }}</p>
            <div class="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
              <Pill :tone="statusTone(c.status) as any">{{ c.status }}</Pill>
              <span>· {{ c.stage }}</span>
            </div>
          </li>
        </ul>
      </Card>
    </div>
  </div>
</template>
