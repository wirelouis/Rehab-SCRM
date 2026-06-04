<script setup lang="ts">
import { computed, ref, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { CheckCircle2, ExternalLink, CalendarClock, ChevronLeft, ChevronRight, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { priorityTone } from "@/lib/seeds";
import { formatDate, dueLabel, daysUntil } from "@/composables/useDates";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Checkbox from "@/components/ui/Checkbox.vue";
import Pill from "@/components/common/Pill.vue";
import EmptyState from "@/components/common/EmptyState.vue";
import { cn } from "@/lib/utils";

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();

type FilterKey = "today" | "week" | "overdue" | "all" | "done";

const filter = ref<FilterKey>("today");
const focusId = ref<string>("");
const isPulsing = ref(false);
const page = ref(1);
const pageSize = 20;

onMounted(() => {
  void loadRemoteTasks();
  const f = route.query.focus;
  if (typeof f === "string") {
    focusId.value = f;
    isPulsing.value = true;
    setTimeout(() => {
      isPulsing.value = false;
    }, 2000);
  }
});

async function loadRemoteTasks() {
  if (!workspace.sync.backendConnected) return;
  try {
    await workspace.loadTasksFromBackend({
      page: page.value,
      pageSize,
      filter: filter.value === "all" ? "open" : filter.value,
    });
  } catch {
    ui.flash("任务列表加载失败", "danger");
  }
}

const filters: { key: FilterKey; label: string; getCount: () => number }[] = [
  { key: "today", label: "今日", getCount: () => workspace.todayTasks.length },
  {
    key: "week",
    label: "本周",
    getCount: () =>
      workspace.openTasks.filter((t) => {
        const d = daysUntil(t.dueDate);
        return d >= 0 && d <= 7;
      }).length,
  },
  { key: "overdue", label: "逾期", getCount: () => workspace.overdueTasks.length },
  { key: "all", label: "全部待办", getCount: () => workspace.openTasks.length },
  {
    key: "done",
    label: "已完成",
    getCount: () => workspace.tasks.filter((t) => t.status === "done").length,
  },
];

const localFilteredTasks = computed(() => {
  switch (filter.value) {
    case "today":
      return workspace.todayTasks;
    case "week":
      return workspace.openTasks.filter((t) => {
        const d = daysUntil(t.dueDate);
        return d >= 0 && d <= 7;
      });
    case "overdue":
      return workspace.overdueTasks;
    case "all":
      return workspace.openTasks;
    case "done":
      return workspace.tasks.filter((t) => t.status === "done");
    default:
      return workspace.openTasks;
  }
});
const totalTasks = computed(() =>
  workspace.sync.backendConnected ? workspace.remoteLists.tasks.total : localFilteredTasks.value.length
);
const totalPages = computed(() => Math.max(1, Math.ceil(totalTasks.value / pageSize)));
const visibleTasks = computed(() => {
  if (workspace.sync.backendConnected) return workspace.tasks;
  const start = (page.value - 1) * pageSize;
  return localFilteredTasks.value.slice(start, start + pageSize);
});
const pageStart = computed(() => (totalTasks.value === 0 ? 0 : (page.value - 1) * pageSize + 1));
const pageEnd = computed(() => Math.min(page.value * pageSize, totalTasks.value));

// --- 多选 / 批量操作
const selected = ref<string[]>([]);
const selectableIds = computed(() => visibleTasks.value.filter((t) => t.status === "open").map((t) => t.id));
const allSelected = computed(
  () => selectableIds.value.length > 0 && selected.value.length === selectableIds.value.length
);

watch(filter, () => {
  page.value = 1;
  selected.value = [];
  void loadRemoteTasks();
});
watch(page, () => {
  selected.value = [];
  void loadRemoteTasks();
});

function isSelected(id: string) {
  return selected.value.includes(id);
}
function toggleOne(id: string) {
  selected.value = isSelected(id) ? selected.value.filter((x) => x !== id) : [...selected.value, id];
}
function toggleAll() {
  selected.value = allSelected.value ? [] : [...selectableIds.value];
}
function clearSelection() {
  selected.value = [];
}

async function bulkComplete() {
  const ids = [...selected.value];
  if (!ids.length) return;
  try {
    await workspace.completeTasks(ids, auth.user?.name || "未知");
    await loadRemoteTasks();
    ui.flash(`已完成 ${ids.length} 项任务`, "success");
    clearSelection();
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务完成失败，请重试", "danger");
  }
}
function bulkSnooze(days: number) {
  const ids = [...selected.value];
  if (!ids.length) return;
  workspace.snoozeTasks(ids, days, auth.user?.name || "未知");
  ui.flash(`已顺延 ${ids.length} 项任务 ${days} 天`, "success");
  clearSelection();
}

function isOverdue(due: string) {
  return daysUntil(due) < 0;
}

function priorityLabel(p: string) {
  return { critical: "紧急", high: "高优先", medium: "常规", low: "低优先" }[p] || p;
}

function filterCount(f: { key: FilterKey; getCount: () => number }) {
  if (workspace.sync.backendConnected && f.key === filter.value) return workspace.remoteLists.tasks.total;
  return f.getCount();
}

function previousPage() {
  page.value = Math.max(1, page.value - 1);
}

function nextPage() {
  page.value = Math.min(totalPages.value, page.value + 1);
}

async function complete(taskId: string) {
  try {
    await workspace.completeTask(taskId, auth.user?.name || "未知");
    await loadRemoteTasks();
    ui.flash("任务已完成", "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务完成失败，请重试", "danger");
  }
}
function snooze(taskId: string, days: number) {
  workspace.snoozeTask(taskId, days, auth.user?.name || "未知");
  ui.flash(`任务已顺延 ${days} 天`, "success");
}

function gotoCustomer(id: string) {
  router.push({ name: "customer-detail", params: { id } });
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-light tracking-tight">任务中心</h1>
      <p class="mt-1 text-xs text-muted-foreground">按优先级和截止时间组织今日动作</p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        v-for="f in filters"
        :key="f.key"
        type="button"
        :class="
          cn(
            'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all duration-150 active:scale-95',
            filter === f.key
              ? 'border-brand bg-brand-soft text-brand'
              : 'border-border bg-card text-muted-foreground hover:bg-muted'
          )
        "
        @click="filter = f.key"
      >
        {{ f.label }}
        <span class="rounded-full bg-muted px-1.5 py-0.5 text-[10px]">{{ filterCount(f) }}</span>
      </button>

      <label
        v-if="filter !== 'done' && selectableIds.length > 0"
        class="ml-auto flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
      >
        <Checkbox :model-value="allSelected" @update:model-value="toggleAll" />
        全选当前
      </label>
    </div>

    <!-- 批量操作条 -->
    <Transition
      enter-active-class="transition duration-150"
      leave-active-class="transition duration-150"
      enter-from-class="-translate-y-1 opacity-0"
      leave-to-class="-translate-y-1 opacity-0"
    >
      <div
        v-if="selected.length > 0"
        class="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-brand/30 bg-brand-soft px-4 py-2.5"
      >
        <span class="text-sm font-medium text-brand">已选 {{ selected.length }} 项</span>
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <Button size="sm" variant="brand" @click="bulkComplete">
            <CheckCircle2 class="h-3.5 w-3.5" /> 批量完成
          </Button>
          <Button size="sm" variant="outline" @click="bulkSnooze(1)">
            <CalendarClock class="h-3.5 w-3.5" /> 顺延 1 天
          </Button>
          <Button size="sm" variant="outline" @click="bulkSnooze(7)">顺延 7 天</Button>
          <Button size="sm" variant="ghost" @click="clearSelection"> <X class="h-3.5 w-3.5" /> 取消 </Button>
        </div>
      </div>
    </Transition>

    <EmptyState
      v-if="visibleTasks.length === 0"
      :title="filter === 'done' ? '还没有完成的任务' : '当前筛选下没有任务'"
    />

    <TransitionGroup v-else name="task-list" tag="div" class="grid gap-4 md:grid-cols-2" appear>
      <Card
        v-for="task in visibleTasks"
        :key="task.id"
        :class="
          cn(
            'p-5 transition-all duration-normal',
            task.id === focusId && 'ring-2 ring-brand ring-offset-2 ring-offset-background',
            task.id === focusId && isPulsing && 'animate-pulse',
            isSelected(task.id) && 'ring-2 ring-brand/40'
          )
        "
      >
        <div class="flex items-start justify-between gap-3">
          <div class="flex min-w-0 items-start gap-3">
            <Checkbox
              v-if="task.status === 'open'"
              class="mt-1"
              :model-value="isSelected(task.id)"
              @update:model-value="toggleOne(task.id)"
            />
            <div class="min-w-0 space-y-1.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <Pill :tone="priorityTone(task.priority)">{{ priorityLabel(task.priority) }}</Pill>
                <Pill tone="slate">{{ task.type }}</Pill>
                <Pill v-if="isOverdue(task.dueDate) && task.status === 'open'" tone="danger">已逾期</Pill>
              </div>
              <h3 class="text-base font-medium leading-snug">{{ task.title }}</h3>
              <button
                type="button"
                class="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-brand"
                @click="gotoCustomer(task.customerId)"
              >
                {{ workspace.customerById(task.customerId)?.name || "未知客户" }}
                <ExternalLink class="h-3 w-3" />
              </button>
            </div>
          </div>
          <div class="shrink-0 text-right">
            <div
              class="text-xs font-medium"
              :class="
                isOverdue(task.dueDate) && task.status === 'open' ? 'text-[hsl(var(--danger))]' : 'text-foreground'
              "
            >
              {{ dueLabel(task.dueDate) }}
            </div>
            <div class="mt-0.5 text-[11px] text-muted-foreground">{{ formatDate(task.dueDate) }}</div>
          </div>
        </div>

        <p v-if="task.note" class="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground">
          {{ task.note }}
        </p>

        <div v-if="task.status === 'open'" class="mt-4 flex items-center justify-end gap-2">
          <Button size="sm" variant="ghost" @click="snooze(task.id, 1)">
            <CalendarClock class="h-3.5 w-3.5" /> 顺延
          </Button>
          <Button size="sm" variant="brand" @click="complete(task.id)">
            <CheckCircle2 class="h-3.5 w-3.5" /> 标记完成
          </Button>
        </div>
        <div v-else class="mt-4 text-[11px] text-muted-foreground">
          完成于 {{ formatDate(task.completedAt.slice(0, 10)) }}
        </div>
      </Card>
    </TransitionGroup>

    <Card
      v-if="totalTasks > 0"
      class="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs text-muted-foreground"
    >
      <span>第 {{ pageStart }}-{{ pageEnd }} 条，共 {{ totalTasks }} 条</span>
      <div class="flex items-center gap-2">
        <Button size="sm" variant="outline" :disabled="page <= 1" @click="previousPage">
          <ChevronLeft class="h-3.5 w-3.5" /> 上一页
        </Button>
        <span class="min-w-16 text-center">第 {{ page }} / {{ totalPages }} 页</span>
        <Button size="sm" variant="outline" :disabled="page >= totalPages" @click="nextPage">
          下一页 <ChevronRight class="h-3.5 w-3.5" />
        </Button>
      </div>
    </Card>
  </div>
</template>

<style scoped>
.task-list-move,
.task-list-enter-active,
.task-list-leave-active {
  transition: all 0.3s ease;
}

.task-list-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.task-list-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

.task-list-leave-active {
  position: absolute;
}
</style>
