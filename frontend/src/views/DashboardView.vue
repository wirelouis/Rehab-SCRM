<script setup lang="ts">
import { computed, ref } from "vue";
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

const roleMode = computed(() => auth.role || "operations");
const myCustomers = computed(() => {
  if (roleMode.value !== "therapist") return workspace.customers;
  return workspace.customers.filter((customer) => customer.therapistId === auth.user?.id || !customer.therapistId);
});
const therapistTreatmentCustomers = computed(() =>
  workspace.sync.backendConnected
    ? workspace.customerOverview.focus.therapistTreatments
    : myCustomers.value
        .filter((customer) => customer.nextTreatmentDate && customer.nextTreatmentDate >= today())
        .slice(0, 6)
);
const operationsFocusCustomers = computed(() =>
  workspace.sync.backendConnected
    ? workspace.customerOverview.focus.operations
    : [
        ...workspace.followupDueCustomers,
        ...workspace.staleFollowupCustomers,
        ...workspace.renewalCustomers,
        ...workspace.highRiskCustomers,
      ]
        .filter((customer, index, list) => list.findIndex((item) => item.id === customer.id) === index)
        .slice(0, 6)
);
const operationsFocusCount = computed(() =>
  workspace.sync.backendConnected
    ? workspace.customerOverview.focusCount
    : [
        ...workspace.followupDueCustomers,
        ...workspace.staleFollowupCustomers,
        ...workspace.renewalCustomers,
        ...workspace.highRiskCustomers,
      ].filter((customer, index, list) => list.findIndex((item) => item.id === customer.id) === index).length
);

const metricList = computed(() => {
  if (roleMode.value === "owner") {
    return [
      {
        label: "今日需处理",
        value: workspace.taskOverview.overdueOpenCount + workspace.taskOverview.todayOpenCount,
        hint: `逾期 ${workspace.taskOverview.overdueOpenCount} 项，今天到期 ${workspace.taskOverview.todayOpenCount} 项`,
        tone: "brand" as const,
      },
      {
        label: "需要关注客户",
        value: workspace.customerOverview.highRiskCount,
        hint: "高风险或需要负责人介入",
        tone: "warn" as const,
      },
      {
        label: "可能续费客户",
        value: workspace.customerOverview.renewalCount,
        hint: "处于续费窗口或已有意向",
        tone: "ok" as const,
      },
      {
        label: "逾期未处理任务",
        value: workspace.taskOverview.overdueOpenCount,
        hint: "已超过截止日期仍未完成",
        tone: "danger" as const,
      },
    ];
  }
  if (roleMode.value === "therapist") {
    return [
      {
        label: "今日治疗任务",
        value: workspace.taskOverview.todayOpenCount,
        hint: "今天需要处理或反馈",
        tone: "brand" as const,
      },
      { label: "我负责的客户", value: workspace.customerOverview.total, hint: "与自己相关的客户", tone: "ok" as const },
      {
        label: "复诊/治疗临近",
        value: workspace.customerOverview.treatmentDueCount,
        hint: "今日或明日复诊/治疗",
        tone: "warn" as const,
      },
      {
        label: "逾期未处理任务",
        value: workspace.taskOverview.overdueOpenCount,
        hint: "需要尽快反馈或补记录",
        tone: "danger" as const,
      },
    ];
  }
  return [
    {
      label: "今日需跟进",
      value: workspace.taskOverview.todayOpenCount,
      hint: "今天到期的客户动作",
      tone: "brand" as const,
    },
    {
      label: "需主动联系客户",
      value: operationsFocusCount.value,
      hint: "跟进临近、久未联系或风险升高",
      tone: "warn" as const,
    },
    {
      label: "可能续费客户",
      value: workspace.customerOverview.renewalCount,
      hint: "适合主动确认方案",
      tone: "violet" as const,
    },
    {
      label: "高风险需处理",
      value: workspace.customerOverview.highRiskCount,
      hint: "需要明确处理动作",
      tone: "danger" as const,
    },
  ];
});

const todayList = computed(() => {
  if (roleMode.value === "owner")
    return [...workspace.taskOverview.overdue, ...workspace.taskOverview.today].slice(0, 6);
  return workspace.taskOverview.today.slice(0, 6);
});
const upcomingList = computed(() => workspace.taskOverview.upcoming.slice(0, 6));
const overdueList = computed(() => workspace.taskOverview.overdue.slice(0, 6));
const activityList = computed(() => workspace.activities.slice(0, 8));
const highRiskList = computed(() => workspace.customerOverview.focus.highRisk.slice(0, 6));
const taskPanelTitle = computed(() => {
  if (roleMode.value === "owner") return "团队积压与今日任务";
  if (roleMode.value === "therapist") return "今日治疗与反馈任务";
  return "今日跟进任务";
});
const taskPanelDescription = computed(() => {
  if (roleMode.value === "owner")
    return `逾期 ${workspace.taskOverview.overdueOpenCount} 项，今日 ${workspace.taskOverview.todayOpenCount} 项`;
  if (roleMode.value === "therapist") return "优先处理自己负责客户的治疗反馈";
  return "优先完成到期跟进、回访和续费沟通";
});
const sidePanelTitle = computed(() => {
  if (roleMode.value === "owner") return "客户阶段分布";
  if (roleMode.value === "therapist") return "复诊/治疗安排";
  return "待跟进与续费客户";
});
const sidePanelDescription = computed(() => {
  if (roleMode.value === "owner") return "按阶段查看客户结构";
  if (roleMode.value === "therapist") return "自己负责客户的下一次治疗节奏";
  return "今天最值得主动推进的客户";
});
const sideCustomers = computed(() => {
  if (roleMode.value === "therapist") return therapistTreatmentCustomers.value;
  return operationsFocusCustomers.value;
});

function gotoTask(taskId: string) {
  const filter = overdueList.value.some((t) => t.id === taskId)
    ? "overdue"
    : upcomingList.value.some((t) => t.id === taskId)
      ? "all"
      : "today";
  router.push({ name: "tasks", query: { focus: taskId, filter } });
}
function gotoCustomer(id: string) {
  router.push({ name: "customer-detail", params: { id } });
}
const guide = ref<InstanceType<typeof FirstUseGuide>>();
const setup = computed(() => roleMode.value === "owner" && !workspace.onboarding.completedAt);
const empty = computed(
  () =>
    roleMode.value === "owner" &&
    !workspace.customerOverview.total &&
    !workspace.taskOverview.openCount &&
    !workspace.taskOverview.doneCount
);
</script>
<template>
  <div class="flex flex-col gap-7 min-w-0">
    <section class="workspace-header reveal" aria-label="工作台状态">
      <div>
        <h1 class="workspace-heading">{{ empty ? "工作台已就绪" : roleTitle }}</h1>
        <p class="workspace-sub">
          {{
            empty
              ? setup
                ? "当前空间暂无业务数据，完成以下初始配置即可投入使用。"
                : "当前空间暂无业务数据，可先建立客户档案或安排任务。"
              : greeting +
                "，" +
                auth.user?.name +
                " · " +
                new Date().toLocaleDateString("zh-CN", { month: "long", day: "numeric", weekday: "long" })
          }}
        </p>
      </div>
      <span v-if="setup" class="status-pill">待配置 · {{ guide?.completed ?? 0 }} / 6</span>
      <span v-else-if="workspace.sync.backendConnected" class="status-pill is-complete">已同步</span>
    </section>
    <section class="metrics-grid reveal reveal-d1" aria-label="核心待办概览">
      <MetricCard
        v-for="(m, i) in metricList"
        :key="m.label"
        :label="m.label"
        :value="m.value"
        :hint="empty ? undefined : m.hint"
        :tone="m.tone"
        :unit="i === 0 || m.label.includes('任务') ? '项' : '位'"
      />
    </section>
    <FirstUseGuide v-if="setup" ref="guide" />
    <section v-if="empty" class="empty-panels reveal reveal-d3" aria-label="空白业务视图">
      <div class="empty-panel">
        <div class="panel-head">
          <h3 class="panel-title">今日需处理 &amp; 逾期任务</h3>
          <span class="panel-count">0 项</span>
        </div>
        <div class="panel-empty-state">
          <span class="empty-label">暂无任务记录</span>
          <button type="button" class="text-link" @click="router.push('/tasks?action=new')">前往创建任务 →</button>
        </div>
      </div>

      <div class="empty-panel">
        <div class="panel-head">
          <h3 class="panel-title">关注客户 &amp; 续费提醒</h3>
          <span class="panel-count">0 位</span>
        </div>
        <div class="panel-empty-state">
          <span class="empty-label">暂无客户档案</span>
          <button type="button" class="text-link" @click="router.push('/customers?action=new')">前往客户建档 →</button>
        </div>
      </div>
    </section>
    <div v-else class="space-y-6 min-w-0">
      <div class="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card class="min-w-0 p-4 sm:p-6">
          <SectionHeader :title="taskPanelTitle" :description="taskPanelDescription">
            <template #actions>
              <Button variant="ghost" size="sm" @click="router.push('/tasks')">查看全部</Button>
            </template>
          </SectionHeader>

          <EmptyState
            v-if="todayList.length === 0"
            title="今天没有待办任务"
            description="可前往客户管理安排下次跟进。"
          />
          <ul v-else class="space-y-3">
            <li
              v-for="task in todayList"
              :key="task.id"
              class="group flex min-w-0 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 transition-all duration-fast hover:bg-muted/40 hover:shadow-sm hover:border-muted-foreground/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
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
                  {{ workspace.customerName(task.customerId) || "未知客户" }} · {{ task.note }}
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

        <Card class="min-w-0 p-4 sm:p-6">
          <SectionHeader :title="sidePanelTitle" :description="sidePanelDescription" />
          <StageProgress v-if="roleMode === 'owner'" :distribution="workspace.stageDistribution" />
          <EmptyState v-else-if="sideCustomers.length === 0" title="当前没有提醒客户" />
          <ul v-else class="space-y-3">
            <li
              v-for="c in sideCustomers"
              :key="c.id"
              class="cursor-pointer rounded-lg border border-border px-3 py-2.5 transition-all duration-fast hover:bg-muted/40"
              tabindex="0"
              role="button"
              @click="gotoCustomer(c.id)"
              @keydown.enter="gotoCustomer(c.id)"
              @keydown.space.prevent="gotoCustomer(c.id)"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-medium">{{ c.name }}</span>
                <Pill :tone="statusTone(c.status) as any">{{ c.status }}</Pill>
              </div>
              <p class="mt-1 text-xs text-muted-foreground">
                {{
                  roleMode === "therapist"
                    ? `复诊/治疗：${formatDate(c.nextTreatmentDate)}`
                    : c.nextFollowupDate
                      ? `跟进：${formatDate(c.nextFollowupDate)}`
                      : c.renewalIntent || c.riskReason || c.issue
                }}
              </p>
            </li>
          </ul>
        </Card>
      </div>

      <div class="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card class="min-w-0 p-4 sm:p-6">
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
                  {{ item.actor }} · {{ workspace.customerName(item.customerId) || "—" }} · {{ item.content }}
                </p>
              </div>
            </li>
          </ul>
        </Card>

        <Card class="min-w-0 p-4 sm:p-6">
          <SectionHeader title="高风险客户" description="需要重点关注" />
          <EmptyState v-if="highRiskList.length === 0" title="目前无高风险" />
          <ul v-else class="space-y-3">
            <li
              v-for="c in highRiskList"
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
  </div>
</template>
