<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useDebounceFn } from "@vueuse/core";
import {
  CheckCircle2,
  ExternalLink,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  X,
  Search,
} from "lucide-vue-next";
import { useWorkspaceStore, type Task } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { priorityTone, roleMeta, taskTypeOptions, type Role } from "@/lib/seeds";
import { formatDate, dueLabel, daysUntil, today } from "@/composables/useDates";
import * as workspaceApi from "@/api/workspace";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Checkbox from "@/components/ui/Checkbox.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Pill from "@/components/common/Pill.vue";
import EmptyState from "@/components/common/EmptyState.vue";
import Select from "@/components/ui/Select.vue";
import Sheet from "@/components/ui/Sheet.vue";
import Textarea from "@/components/ui/Textarea.vue";
import { cn } from "@/lib/utils";

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();

type FilterKey = "today" | "week" | "overdue" | "all" | "done";

const initialFilter = route.query.filter;
const filter = ref<FilterKey>(
  initialFilter === "week" || initialFilter === "overdue" || initialFilter === "all" || initialFilter === "done"
    ? initialFilter
    : "today"
);
const search = ref("");
const customerFilter = ref("all");
const typeFilter = ref("all");
const assignedUserFilter = ref("all");
const focusId = ref<string>("");
const isPulsing = ref(false);
const page = ref(1);
const pageSize = 20;
const drawerOpen = ref(false);
const creating = ref(false);
const editingTaskId = ref("");
const refreshSeq = ref(0);
const remoteRefreshing = ref(false);
const lastRefreshedAt = ref("");
let suppressNextPageRefresh = false;
const remoteTaskCounts = ref<Record<FilterKey, number>>({
  today: 0,
  week: 0,
  overdue: 0,
  all: 0,
  done: 0,
});

const taskForm = reactive({
  customerId: "",
  title: "",
  type: "客户跟进",
  dueDate: today(),
  priority: "medium" as Task["priority"],
  assignedRole: "operations" as Role,
  assignedUserId: "",
  note: "",
});

onMounted(async () => {
  const target = typeof route.query.focus === "string" ? route.query.focus : "";
  await refreshRemoteTasks(target);
  if (target) {
    if (workspace.sync.backendConnected && page.value !== workspace.remoteLists.tasks.page) {
      suppressNextPageRefresh = true;
      page.value = workspace.remoteLists.tasks.page;
    }
    focusId.value = target;
    await nextTick();
    const row = document.querySelector<HTMLElement>("[data-focused-task]");
    if (row) {
      row.scrollIntoView({ block: "center" });
      isPulsing.value = true;
      setTimeout(() => {
        isPulsing.value = false;
      }, 2000);
    } else ui.flash("任务已变更或不在当前范围内", "danger");
  }
  if (route.query.action === "new") openNewTask();
});

function taskQueryFor(nextFilter: FilterKey): workspaceApi.TaskListParams {
  return {
    page: page.value,
    pageSize,
    filter: nextFilter === "all" ? "open" : nextFilter,
    search: search.value.trim(),
    customerId: customerFilter.value,
    type: typeFilter.value,
    assignedUserId: assignedUserFilter.value,
  };
}

function taskCountQuery(): Omit<workspaceApi.TaskListParams, "page" | "pageSize" | "filter" | "status"> {
  return {
    search: search.value.trim(),
    customerId: customerFilter.value,
    type: typeFilter.value,
    assignedUserId: assignedUserFilter.value,
  };
}

async function loadRemoteTasks(focus?: string) {
  if (!workspace.sync.backendConnected) return;
  await workspace.loadTasksFromBackend({ ...taskQueryFor(filter.value), focus });
}

async function fetchRemoteTaskCounts() {
  return workspaceApi.countTasks(taskCountQuery());
}

async function refreshRemoteTasks(focus?: string) {
  if (!workspace.sync.backendConnected) return;
  const seq = ++refreshSeq.value;
  remoteRefreshing.value = true;
  try {
    const [, counts] = await Promise.all([loadRemoteTasks(focus), fetchRemoteTaskCounts()]);
    if (seq !== refreshSeq.value) return;
    remoteTaskCounts.value = counts;
    if (!focus && page.value > totalPages.value) page.value = totalPages.value;
    lastRefreshedAt.value = new Date().toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    if (seq === refreshSeq.value) ui.flash("任务列表刷新失败", "danger");
  } finally {
    if (seq === refreshSeq.value) remoteRefreshing.value = false;
  }
}

const debouncedRefreshRemoteTasks = useDebounceFn(refreshRemoteTasks, 300);

const filters: { key: FilterKey; label: string; getCount: () => number }[] = [
  { key: "today", label: "今日待处理", getCount: () => workspace.todayTasks.length },
  {
    key: "week",
    label: "未来 7 天（含今天）",
    getCount: () =>
      workspace.openTasks.filter((t) => {
        const d = daysUntil(t.dueDate);
        return d >= 0 && d < 7;
      }).length,
  },
  { key: "overdue", label: "已逾期", getCount: () => workspace.overdueTasks.length },
  { key: "all", label: "全部待处理", getCount: () => workspace.openTasks.length },
  {
    key: "done",
    label: "已完成",
    getCount: () => workspace.tasks.filter((t) => t.status === "done").length,
  },
];

function tasksForActiveFilter(list: Task[]) {
  switch (filter.value) {
    case "today":
      return list.filter((task) => task.status === "open" && task.dueDate === today());
    case "week":
      return list.filter((task) => {
        const d = daysUntil(task.dueDate);
        return task.status === "open" && d >= 0 && d < 7;
      });
    case "overdue":
      return list.filter((task) => task.status === "open" && daysUntil(task.dueDate) < 0);
    case "all":
      return list.filter((task) => task.status === "open");
    case "done":
      return list.filter((task) => task.status === "done");
    default:
      return list.filter((task) => task.status === "open");
  }
}

function taskMatchesSecondaryFilters(task: Task, keyword: string) {
  if (customerFilter.value !== "all" && task.customerId !== customerFilter.value) return false;
  if (typeFilter.value !== "all" && task.type !== typeFilter.value) return false;
  if (assignedUserFilter.value !== "all" && task.assignedUserId !== assignedUserFilter.value) return false;
  if (!keyword) return true;
  return (
    task.title.toLowerCase().includes(keyword) ||
    task.type.toLowerCase().includes(keyword) ||
    task.note.toLowerCase().includes(keyword) ||
    (workspace.customerName(task.customerId) || "").toLowerCase().includes(keyword)
  );
}

const activeFilteredTasks = computed(() => {
  const q = search.value.trim().toLowerCase();
  return tasksForActiveFilter(workspace.tasks).filter((task) => taskMatchesSecondaryFilters(task, q));
});
const totalTasks = computed(() =>
  workspace.sync.backendConnected ? workspace.remoteLists.tasks.total : activeFilteredTasks.value.length
);
const totalPages = computed(() => Math.max(1, Math.ceil(totalTasks.value / pageSize)));
const visibleTasks = computed(() => {
  if (workspace.sync.backendConnected) return workspace.tasks;
  const start = (page.value - 1) * pageSize;
  return activeFilteredTasks.value.slice(start, start + pageSize);
});
const isTaskRefreshing = computed(() => workspace.sync.backendConnected && remoteRefreshing.value);
const taskRefreshLabel = computed(() => {
  if (!workspace.sync.backendConnected) return "";
  if (isTaskRefreshing.value) return "正在更新...";
  return lastRefreshedAt.value ? `已更新 ${lastRefreshedAt.value}` : "等待更新";
});
const customerOptions = computed(() => Array.from(workspace.customerDirectory, ([value, label]) => ({ value, label })));
const customerFilterOptions = computed(() => [{ value: "all", label: "全部客户" }, ...customerOptions.value]);
const userOptions = computed(() => [
  { value: "", label: "不指定具体负责人" },
  ...workspace.teamMembers.map((user) => ({ value: user.id, label: `${user.name}（${roleMeta[user.role].label}）` })),
]);
const assignedUserFilterOptions = computed(() => [
  { value: "all", label: "全部负责人" },
  ...workspace.teamMembers.map((user) => ({ value: user.id, label: `${user.name}（${roleMeta[user.role].label}）` })),
]);
const roleOptions = computed(() => [
  { value: "operations", label: "运营处理（客户联系/续费）" },
  { value: "therapist", label: "治疗师处理（治疗记录/复诊）" },
  { value: "owner", label: "管理员处理（特殊事项）" },
]);
const priorityOptions = [
  { value: "critical", label: "紧急" },
  { value: "high", label: "高优先" },
  { value: "medium", label: "常规" },
  { value: "low", label: "低优先" },
];
const typeOptions = computed(() => taskTypeOptions.map((type) => ({ value: type, label: type })));
const typeFilterOptions = computed(() => [{ value: "all", label: "全部类型" }, ...typeOptions.value]);
const pageStart = computed(() => (totalTasks.value === 0 ? 0 : (page.value - 1) * pageSize + 1));
const pageEnd = computed(() => Math.min(page.value * pageSize, totalTasks.value));
const isEditingTask = computed(() => Boolean(editingTaskId.value));
const taskSheetTitle = computed(() => (isEditingTask.value ? "编辑任务" : "新建任务"));
const taskSheetDescription = computed(() =>
  isEditingTask.value ? "调整任务内容、截止日期或负责人" : "为客户安排具体动作，并指定由哪个岗位或成员处理"
);

// --- 多选 / 批量操作
const selected = ref<string[]>([]);
const selectableIds = computed(() => visibleTasks.value.filter((t) => t.status === "open").map((t) => t.id));
const allSelected = computed(
  () => selectableIds.value.length > 0 && selected.value.length === selectableIds.value.length
);

function resetPageForRemoteRefresh() {
  if (page.value === 1) return false;
  suppressNextPageRefresh = true;
  page.value = 1;
  return true;
}

watch([filter, customerFilter, typeFilter, assignedUserFilter], () => {
  selected.value = [];
  resetPageForRemoteRefresh();
  void refreshRemoteTasks();
});
watch(search, () => {
  selected.value = [];
  resetPageForRemoteRefresh();
  void debouncedRefreshRemoteTasks();
});
watch(page, () => {
  selected.value = [];
  if (suppressNextPageRefresh) {
    suppressNextPageRefresh = false;
    return;
  }
  void refreshRemoteTasks();
});
watch(drawerOpen, (open) => {
  if (!open) editingTaskId.value = "";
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
    await refreshRemoteTasks();
    ui.flash(`已完成 ${ids.length} 项任务`, "success");
    clearSelection();
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务完成失败，请重试", "danger");
  }
}
async function bulkSnooze(days: number) {
  const ids = [...selected.value];
  if (!ids.length) return;
  try {
    await workspace.snoozeTasks(ids, days, auth.user?.name || "未知");
    await refreshRemoteTasks();
    ui.flash(`已顺延 ${ids.length} 项任务 ${days} 天`, "success");
    clearSelection();
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务顺延失败，请重试", "danger");
  }
}

function isOverdue(due: string) {
  return daysUntil(due) < 0;
}

function priorityLabel(p: string) {
  return { critical: "紧急", high: "高优先", medium: "常规", low: "低优先" }[p] || p;
}

function resetTaskForm(preset: Partial<typeof taskForm> = {}) {
  Object.assign(taskForm, {
    customerId: customerOptions.value[0]?.value || "",
    title: "",
    type: "客户跟进",
    dueDate: today(),
    priority: "medium" as Task["priority"],
    assignedRole: "operations" as Role,
    assignedUserId: "",
    note: "",
    ...preset,
  });
}

function openNewTask(preset: Partial<typeof taskForm> = {}) {
  if (customerOptions.value.length === 0) {
    ui.flash("请先建立客户档案，再安排任务", "danger");
    router.push({ name: "customers", query: { action: "new" } });
    return;
  }
  editingTaskId.value = "";
  resetTaskForm(preset);
  drawerOpen.value = true;
}

let originalAssignee = "";
function openEditTask(task: Task) {
  originalAssignee = task.assignedUserId;
  editingTaskId.value = task.id;
  resetTaskForm({
    customerId: task.customerId,
    title: task.title,
    type: task.type || "客户跟进",
    dueDate: task.dueDate,
    priority: task.priority,
    assignedRole: task.assignedRole,
    assignedUserId: task.assignedUserId,
    note: task.note,
  });
  drawerOpen.value = true;
}

function openNextTaskFrom(task: Task) {
  const name = workspace.customerName(task.customerId);
  openNewTask({
    customerId: task.customerId,
    title: name ? `安排 ${name} 的下一步` : "安排下一步",
    type: task.type === "续费沟通" ? "续费沟通" : "客户跟进",
    dueDate: addFollowupDate(),
    priority: task.priority === "critical" ? "high" : task.priority,
    assignedRole: task.assignedRole,
    assignedUserId: task.assignedUserId,
    note: task.nextStep || "",
  });
}

function addFollowupDate() {
  const date = new Date(today() + "T00:00:00");
  date.setDate(date.getDate() + 3);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function submitTaskForm() {
  if (!taskForm.customerId) {
    ui.flash("请选择客户", "danger");
    return;
  }
  if (!taskForm.title.trim()) {
    ui.flash("请填写任务标题", "danger");
    return;
  }
  creating.value = true;
  try {
    const payload = {
      customerId: taskForm.customerId,
      title: taskForm.title.trim(),
      type: taskForm.type.trim() || "客户跟进",
      dueDate: taskForm.dueDate,
      priority: taskForm.priority,
      assignedRole: taskForm.assignedRole,
      assignedUserId: taskForm.assignedUserId,
      note: taskForm.note.trim(),
    };
    const wasEditing = Boolean(editingTaskId.value);
    if (wasEditing) {
      const { assignedUserId, ...fields } = payload;
      await workspace.patchTask(editingTaskId.value, originalAssignee === assignedUserId ? fields : payload);
    } else {
      await workspace.addTask({ ...payload, status: "open" as const });
    }
    await refreshRemoteTasks();
    drawerOpen.value = false;
    editingTaskId.value = "";
    ui.flash(wasEditing ? "任务已保存" : "任务已创建", "success");
  } catch (err) {
    ui.flash(
      err instanceof Error ? err.message : isEditingTask.value ? "任务保存失败，请重试" : "任务创建失败，请重试",
      "danger"
    );
  } finally {
    creating.value = false;
  }
}

function filterCount(f: { key: FilterKey; getCount: () => number }) {
  if (workspace.sync.backendConnected) return remoteTaskCounts.value[f.key] ?? 0;
  return f.getCount();
}

function previousPage() {
  page.value = Math.max(1, page.value - 1);
}

function nextPage() {
  page.value = Math.min(totalPages.value, page.value + 1);
}

async function complete(taskId: string, createNext = false) {
  const source = workspace.tasks.find((t) => t.id === taskId);
  try {
    await workspace.completeTask(taskId, auth.user?.name || "未知");
    await refreshRemoteTasks();
    ui.flash("任务已完成", "success");
    if (createNext && source) openNextTaskFrom(source);
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务完成失败，请重试", "danger");
  }
}
async function snooze(taskId: string, days: number) {
  try {
    await workspace.snoozeTask(taskId, days, auth.user?.name || "未知");
    await refreshRemoteTasks();
    ui.flash(`任务已顺延 ${days} 天`, "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务顺延失败，请重试", "danger");
  }
}

function gotoCustomer(id: string) {
  router.push({ name: "customer-detail", params: { id } });
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="workspace-heading">任务中心</h1>
        <p class="workspace-sub">按优先级和截止时间组织今日动作</p>
      </div>
      <Button variant="brand" @click="openNewTask">
        <Plus class="h-4 w-4" aria-hidden="true" />
        新建任务
      </Button>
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
        <span
          :class="
            cn(
              'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
              filter === f.key ? 'bg-brand/15 text-brand' : 'bg-muted text-muted-foreground'
            )
          "
          >{{ filterCount(f) }}</span
        >
      </button>

      <div
        v-if="workspace.sync.backendConnected"
        class="ml-auto rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground"
        aria-live="polite"
      >
        {{ taskRefreshLabel }}
      </div>

      <label
        v-if="filter !== 'done' && selectableIds.length > 0"
        class="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
      >
        <Checkbox :model-value="allSelected" @update:model-value="toggleAll" />
        全选当前
      </label>
    </div>

    <Card class="p-4">
      <div class="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_170px_180px_190px]">
        <div class="relative">
          <Search class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input v-model="search" placeholder="搜索任务、客户、备注..." class="pl-9" />
        </div>
        <Select v-model="customerFilter" :options="customerFilterOptions" />
        <Select v-model="typeFilter" :options="typeFilterOptions" />
        <Select v-model="assignedUserFilter" :options="assignedUserFilterOptions" />
      </div>
    </Card>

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
      v-if="visibleTasks.length === 0 && !isTaskRefreshing"
      :title="filter === 'done' ? '还没有完成的任务' : '当前筛选下没有任务'"
      :description="
        customerOptions.length === 0
          ? '先建立客户档案，再为客户安排跟进、回访或治疗复盘。'
          : '可以为客户创建下一步跟进行动。'
      "
    >
      <Button
        v-if="customerOptions.length === 0"
        variant="outline"
        size="sm"
        @click="router.push({ name: 'customers', query: { action: 'new' } })"
      >
        先创建客户
      </Button>
      <Button v-else variant="brand" size="sm" @click="openNewTask">新建任务</Button>
    </EmptyState>

    <Card
      v-else-if="visibleTasks.length === 0 && isTaskRefreshing"
      class="p-8 text-center text-sm text-muted-foreground"
    >
      正在更新任务列表...
    </Card>

    <div
      v-else
      :class="cn('grid gap-4 transition-opacity duration-150 md:grid-cols-2', isTaskRefreshing && 'opacity-60')"
      :aria-busy="isTaskRefreshing"
    >
      <Card
        v-for="task in visibleTasks"
        :key="task.id"
        :data-focused-task="task.id === focusId ? true : undefined"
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
                {{ workspace.customerName(task.customerId) || "未知客户" }}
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

        <p class="mt-2 text-xs text-muted-foreground">
          负责人 · {{ task.assignedUserId ? workspace.userById(task.assignedUserId)?.name || "成员不可用" : "未指定" }}
        </p>
        <p v-if="task.note" class="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-xs leading-relaxed text-foreground">
          {{ task.note }}
        </p>

        <div v-if="task.status === 'done'" class="mt-4 text-[11px] text-muted-foreground">
          完成于 {{ formatDate(task.completedAt.slice(0, 10)) }}
        </div>
        <div class="mt-4 flex flex-wrap items-center justify-start gap-2 sm:justify-end">
          <Button size="sm" variant="ghost" @click="openEditTask(task)"> <Pencil class="h-3.5 w-3.5" /> 编辑 </Button>
          <template v-if="task.status === 'open'">
            <Button size="sm" variant="ghost" @click="snooze(task.id, 1)">
              <CalendarClock class="h-3.5 w-3.5" /> 顺延
            </Button>
            <Button size="sm" variant="brand" @click="complete(task.id)">
              <CheckCircle2 class="h-3.5 w-3.5" /> 标记完成
            </Button>
            <Button size="sm" variant="outline" @click="complete(task.id, true)">
              <Plus class="h-3.5 w-3.5" /> 完成并安排下一步
            </Button>
          </template>
        </div>
      </Card>
    </div>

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

    <Sheet v-model:open="drawerOpen" :title="taskSheetTitle" :description="taskSheetDescription">
      <div class="space-y-4">
        <div class="space-y-1.5">
          <Label>客户</Label>
          <Select v-model="taskForm.customerId" :options="customerOptions" placeholder="选择客户" />
        </div>
        <div class="space-y-1.5">
          <Label>任务标题</Label>
          <Input v-model="taskForm.title" placeholder="例如：首次回访确认训练反馈" />
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1.5">
            <Label>任务类型</Label>
            <Select v-model="taskForm.type" :options="typeOptions" />
          </div>
          <div class="space-y-1.5">
            <Label>截止日期</Label>
            <Input v-model="taskForm.dueDate" type="date" />
          </div>
          <div class="space-y-1.5">
            <Label>优先级</Label>
            <Select v-model="taskForm.priority" :options="priorityOptions" />
          </div>
          <div class="space-y-1.5">
            <Label>责任岗位</Label>
            <Select v-model="taskForm.assignedRole" :options="roleOptions" />
            <p class="text-xs leading-relaxed text-muted-foreground">用于说明这件事主要由哪个岗位负责。</p>
          </div>
        </div>
        <div class="space-y-1.5">
          <Label>具体负责人（可选）</Label>
          <Select v-model="taskForm.assignedUserId" :options="userOptions" />
          <p class="text-xs leading-relaxed text-muted-foreground">指定负责人后，任务将计入该成员的任务统计。</p>
        </div>
        <div class="space-y-1.5">
          <Label>备注</Label>
          <Textarea v-model="taskForm.note" placeholder="写清楚本次任务的背景、沟通重点或治疗目标" />
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="drawerOpen = false">取消</Button>
          <Button variant="brand" :loading="creating" @click="submitTaskForm">
            {{ creating ? (isEditingTask ? "保存中..." : "创建中...") : isEditingTask ? "保存任务" : "创建任务" }}
          </Button>
        </div>
      </template>
    </Sheet>
  </div>
</template>
