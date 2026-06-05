<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileDown,
  Phone,
  Plus,
  Sparkles,
  User2,
} from "lucide-vue-next";
import { useWorkspaceStore, type Customer, type Task } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import {
  renewalIntentOptions,
  riskLabel,
  riskTone,
  roleMeta,
  stageOptions,
  statusOptions,
  statusTone,
  taskTypeOptions,
  type Role,
} from "@/lib/seeds";
import { daysUntil, dueLabel, formatDate, formatDateTime, today, now } from "@/composables/useDates";
import { renderMarkdown } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import { usePermissions } from "@/composables/usePermissions";
import { exportElementToPdf } from "@/composables/usePdfExport";
import { generateForCustomer, type AiMode } from "@/api/ai";
import * as workspaceApi from "@/api/workspace";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Textarea from "@/components/ui/Textarea.vue";
import Sheet from "@/components/ui/Sheet.vue";
import Select from "@/components/ui/Select.vue";
import Pill from "@/components/common/Pill.vue";
import EmptyState from "@/components/common/EmptyState.vue";

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();

const customerId = computed(() => String(route.params.id));
const customer = computed(() => workspace.customerById(customerId.value));
const detailLoading = ref(false);
const detailLoadError = ref("");
const actor = computed(() => auth.user?.name || "未知");

const stageIndex = computed(() => {
  if (!customer.value) return 0;
  return Math.max(0, stageOptions.indexOf(customer.value.stage as any));
});

const reminders = computed(() => (customer.value ? workspace.customerReminders(customer.value) : []));
const canManageCustomer = computed(() => {
  if (auth.role === "owner") return true;
  return auth.role ? workspace.roleHasPermission(auth.role, "customer_pool.manage") : false;
});
const canPatchTherapy = computed(() => {
  if (canManageCustomer.value) return true;
  return auth.role === "therapist" && customer.value?.therapistId === auth.user?.id;
});
const canCreateTask = computed(() => {
  if (auth.role === "owner") return true;
  return auth.role ? workspace.roleHasPermission(auth.role, "tasks.execute") : false;
});
const canRecordFollowup = computed(() => {
  if (auth.role === "owner") return true;
  return auth.role
    ? workspace.roleHasPermission(auth.role, "followup.record") ||
        workspace.roleHasPermission(auth.role, "customer_pool.manage")
    : false;
});

const operationsOptions = computed(() => [
  { value: "", label: "暂不指定" },
  ...workspace.users
    .filter((user) => user.role === "operations" || user.role === "owner")
    .map((user) => ({ value: user.id, label: user.name })),
]);
const therapistOptions = computed(() => [
  { value: "", label: "暂不指定" },
  ...workspace.users.filter((user) => user.role === "therapist").map((user) => ({ value: user.id, label: user.name })),
]);
const userOptions = computed(() => [
  { value: "", label: "暂不指定具体成员" },
  ...workspace.users.map((user) => ({ value: user.id, label: `${user.name}（${roleMeta[user.role].label}）` })),
]);
const roleOptions = computed(() => [
  { value: "operations", label: "运营处理（客户联系/续费）" },
  { value: "therapist", label: "治疗师处理（治疗记录/复诊）" },
  { value: "owner", label: "管理员处理（特殊事项）" },
]);
const taskTypeSelectOptions = computed(() => taskTypeOptions.map((type) => ({ value: type, label: type })));

function userName(id: string) {
  return workspace.userById(id)?.name || "未指定";
}

function reminderTone(tone: string) {
  if (tone === "danger") return "danger";
  if (tone === "warn") return "warn";
  if (tone === "info") return "info";
  return "ok";
}

function dateState(dateValue: string) {
  if (!dateValue) return "未安排";
  const diff = daysUntil(dateValue);
  if (diff < 0) return `逾期 ${Math.abs(diff)} 天`;
  if (diff === 0) return "今天";
  if (diff === 1) return "明天";
  return formatDate(dateValue);
}

// 详情编辑
const profileForm = reactive({
  issue: "",
  assessment: "",
  goal: "",
  contraindications: "",
});
const scheduleForm = reactive({
  nextFollowupDate: "",
  nextTreatmentDate: "",
});
const riskForm = reactive({
  status: "待跟进" as Customer["status"],
  riskLevel: 2,
  renewalIntent: "未评估",
  riskReason: "",
});
const assignmentForm = reactive({
  operationsOwnerId: "",
  therapistId: "",
});

function syncForms(next?: Customer) {
  if (!next) return;
  Object.assign(profileForm, {
    issue: next.issue || "",
    assessment: next.assessment || "",
    goal: next.goal || "",
    contraindications: next.contraindications || "",
  });
  Object.assign(scheduleForm, {
    nextFollowupDate: next.nextFollowupDate || "",
    nextTreatmentDate: next.nextTreatmentDate || "",
  });
  Object.assign(riskForm, {
    status: next.status || "待跟进",
    riskLevel: next.riskLevel || 2,
    renewalIntent: next.renewalIntent || "未评估",
    riskReason: next.riskReason || "",
  });
  Object.assign(assignmentForm, {
    operationsOwnerId: next.operationsOwnerId || "",
    therapistId: next.therapistId || "",
  });
}

async function ensureCustomerLoaded() {
  if (customer.value || !workspace.sync.backendConnected) return;
  detailLoading.value = true;
  detailLoadError.value = "";
  try {
    await workspace.loadCustomerFromBackend(customerId.value);
  } catch (err) {
    detailLoadError.value = err instanceof Error ? err.message : "客户档案加载失败";
  } finally {
    detailLoading.value = false;
  }
}

async function patchCustomer(patch: Partial<Customer>, message: string) {
  if (!customer.value) return;
  try {
    await workspace.patchCustomer(customer.value.id, patch, actor.value);
    ui.flash(message, "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "保存失败，请重试", "danger");
  }
}

function saveProfile() {
  void patchCustomer({ ...profileForm }, "康复信息已保存");
}

function saveSchedule() {
  void patchCustomer({ ...scheduleForm }, "下一步安排已保存");
}

function saveRisk() {
  void patchCustomer(
    {
      status: riskForm.status as Customer["status"],
      riskLevel: Number(riskForm.riskLevel) || 1,
      renewalIntent: riskForm.renewalIntent,
      riskReason: riskForm.riskReason,
    },
    "风险与续费状态已保存"
  );
}

function saveAssignment() {
  void patchCustomer(
    {
      operationsOwnerId: workspace.userById(assignmentForm.operationsOwnerId) ? assignmentForm.operationsOwnerId : "",
      therapistId: workspace.userById(assignmentForm.therapistId) ? assignmentForm.therapistId : "",
    },
    "团队分工已保存"
  );
}

function markHighRisk() {
  riskForm.status = "高风险";
  riskForm.riskLevel = Math.max(Number(riskForm.riskLevel) || 1, 4);
  if (!riskForm.riskReason) riskForm.riskReason = "需要团队确认风险原因和处理动作";
  saveRisk();
}

function markRenewal() {
  riskForm.status = "待续费";
  if (!riskForm.renewalIntent || riskForm.renewalIntent === "未评估") riskForm.renewalIntent = "有意向";
  saveRisk();
}

// 相关任务
const relatedTasks = ref<Task[]>([]);
const relatedLoading = ref(false);
const relatedOpenTasks = computed(() => relatedTasks.value.filter((task) => task.status === "open"));
const relatedDoneTasks = computed(() => relatedTasks.value.filter((task) => task.status === "done"));

async function loadRelatedTasks() {
  if (!customer.value) return;
  relatedLoading.value = true;
  try {
    if (workspace.sync.backendConnected) {
      const result = await workspaceApi.listTasks({ customerId: customer.value.id, page: 1, pageSize: 50 });
      relatedTasks.value = result.items;
    } else {
      relatedTasks.value = workspace.tasks.filter((task) => task.customerId === customer.value?.id);
    }
  } catch {
    ui.flash("客户相关任务加载失败", "danger");
  } finally {
    relatedLoading.value = false;
  }
}

watch(
  customerId,
  () => {
    relatedTasks.value = [];
    void ensureCustomerLoaded();
  },
  { immediate: true }
);
watch(
  customer,
  (next) => {
    syncForms(next);
    if (next) void loadRelatedTasks();
  },
  { immediate: true }
);

// 跟进 drawer
const followupOpen = ref(false);
const followupForm = reactive({
  date: today(),
  type: "治疗记录复盘",
  summary: "",
  progress: "",
  attention: "",
  feeling: "",
  plan: "",
});

function openFollowup() {
  Object.assign(followupForm, {
    date: today(),
    type: "治疗记录复盘",
    summary: "",
    progress: "",
    attention: "",
    feeling: "",
    plan: "",
  });
  followupOpen.value = true;
}

async function submitFollowup() {
  if (!customer.value) return;
  if (!followupForm.summary.trim()) {
    ui.flash("请填写跟进摘要", "danger");
    return;
  }
  try {
    await workspace.addFollowup(
      customer.value.id,
      { ...followupForm, summary: followupForm.summary.trim() },
      actor.value
    );
    followupOpen.value = false;
    ui.flash("跟进记录已保存", "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "跟进保存失败，请重试", "danger");
  }
}

// 任务 drawer
const taskOpen = ref(false);
const creatingTask = ref(false);
const taskForm = reactive({
  title: "",
  type: "客户跟进",
  dueDate: today(),
  priority: "medium" as Task["priority"],
  assignedRole: "operations" as Role,
  assignedUserId: "",
  note: "",
});

function openTask(preset: Partial<typeof taskForm> = {}) {
  Object.assign(taskForm, {
    title: "",
    type: "客户跟进",
    dueDate: customer.value?.nextFollowupDate || today(),
    priority: "medium" as Task["priority"],
    assignedRole: "operations" as Role,
    assignedUserId: customer.value?.operationsOwnerId || "",
    note: "",
    ...preset,
  });
  taskOpen.value = true;
}

function openTreatmentTask() {
  openTask({
    title: customer.value ? `${customer.value.name} 复诊/治疗提醒` : "复诊/治疗提醒",
    type: "复诊/治疗提醒",
    dueDate: customer.value?.nextTreatmentDate || today(),
    assignedRole: "therapist",
    assignedUserId: customer.value?.therapistId || "",
  });
}

async function submitTask() {
  if (!customer.value) return;
  if (!taskForm.title.trim()) {
    ui.flash("请填写任务标题", "danger");
    return;
  }
  creatingTask.value = true;
  try {
    await workspace.addTask({
      customerId: customer.value.id,
      title: taskForm.title.trim(),
      type: taskForm.type,
      dueDate: taskForm.dueDate,
      priority: taskForm.priority,
      status: "open",
      assignedRole: taskForm.assignedRole,
      assignedUserId: workspace.userById(taskForm.assignedUserId) ? taskForm.assignedUserId : "",
      note: taskForm.note.trim(),
    });
    await loadRelatedTasks();
    taskOpen.value = false;
    ui.flash("关联任务已创建", "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务创建失败，请重试", "danger");
  } finally {
    creatingTask.value = false;
  }
}

async function completeTask(task: Task, createNext = false) {
  try {
    await workspace.completeTask(task.id, actor.value);
    await loadRelatedTasks();
    ui.flash("任务已完成", "success");
    if (createNext) {
      openTask({
        title: customer.value ? `${customer.value.name} 下一步跟进` : "下一步跟进",
        type: task.type === "续费沟通" ? "续费沟通" : "跟进",
        dueDate: scheduleForm.nextFollowupDate || today(),
        priority: task.priority === "critical" ? "high" : task.priority,
        assignedRole: task.assignedRole,
        assignedUserId: task.assignedUserId,
        note: task.nextStep || "",
      });
    }
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "任务完成失败，请重试", "danger");
  }
}

// AI 工作台
const { canGenerateAi } = usePermissions();
const aiTabs: { key: AiMode; label: string }[] = [
  { key: "insight", label: "运营洞察" },
  { key: "memberMessage", label: "客户消息" },
  { key: "teamPlan", label: "团队动作" },
];
const aiTab = ref<AiMode>("insight");
const aiBusy = ref(false);
const aiContent = computed(() => customer.value?.ai?.[aiTab.value] || "");

async function generate() {
  if (!customer.value) return;
  if (!workspace.data.ai.enabled || !workspace.data.ai.apiKey || !workspace.data.ai.model) {
    ui.flash("请先在系统设置中完成 AI 接入", "danger");
    return;
  }
  aiBusy.value = true;
  try {
    const result = await generateForCustomer({ ...workspace.data.ai }, customer.value, aiTab.value);
    const ai = {
      insight: customer.value.ai?.insight || "",
      memberMessage: customer.value.ai?.memberMessage || "",
      teamPlan: customer.value.ai?.teamPlan || "",
      updatedAt: now(),
      [aiTab.value]: result,
    };
    await workspace.patchCustomer(customer.value.id, { ai }, actor.value);
    ui.flash("AI 内容已写入客户档案", "success");
  } catch {
    ui.flash("AI 生成失败，请检查当前接口配置", "danger");
  } finally {
    aiBusy.value = false;
  }
}

// PDF
const pdfRoot = ref<HTMLElement | null>(null);
const pdfReady = ref(false);
const exporting = ref(false);

async function exportPdf() {
  if (!customer.value) return;
  exporting.value = true;
  pdfReady.value = true;
  try {
    await nextTick();
    if (!pdfRoot.value) throw new Error("printable root missing");
    await exportElementToPdf(pdfRoot.value, `客户档案-${customer.value.name}-${today()}.pdf`, {
      watermark: `${workspace.meta.clinicName} · ${actor.value} · ${today()}`,
    });
    ui.flash("PDF 已导出", "success");
  } catch {
    ui.flash("PDF 导出失败，请重试", "danger");
  } finally {
    pdfReady.value = false;
    exporting.value = false;
  }
}

const activityList = computed(() =>
  workspace.activities.filter((activity) => activity.customerId === customer.value?.id).slice(0, 8)
);

const panelClass = "p-5 sm:p-6";
const sectionHeaderClass = "flex min-h-10 flex-wrap items-start justify-between gap-3";
const fieldClass = "space-y-2";
const twoColumnFormClass = "grid gap-4 sm:grid-cols-2";
const listItemClass = "rounded-xl border border-border/80 bg-card/70 p-4";
const metricClass = "min-h-[76px] rounded-xl border border-border/70 bg-muted/25 p-3";
const detailBlockClass = "rounded-lg border border-border/70 bg-muted/25 px-3 py-2.5 text-xs leading-relaxed";

onMounted(() => {
  if (workspace.sync.backendConnected) void workspace.loadUsersFromBackend({ page: 1, pageSize: 100 });
});
</script>

<template>
  <div v-if="!customer" class="space-y-4">
    <Button variant="ghost" size="sm" @click="router.push('/customers')">
      <ArrowLeft class="h-4 w-4" aria-hidden="true" /> 返回客户列表
    </Button>
    <EmptyState
      :title="detailLoading ? '正在加载客户...' : '未找到该客户'"
      :description="detailLoading ? '正在从后端读取客户档案。' : detailLoadError || '可能已被删除，或链接已失效。'"
    />
  </div>

  <div v-else class="space-y-6">
    <div class="flex min-h-10 flex-wrap items-center justify-between gap-3">
      <Button variant="ghost" size="sm" @click="router.push('/customers')">
        <ArrowLeft class="h-4 w-4" aria-hidden="true" /> 返回客户列表
      </Button>
      <div class="flex flex-wrap items-center gap-2">
        <Button variant="outline" :loading="exporting" @click="exportPdf">
          <FileDown class="h-4 w-4" aria-hidden="true" /> {{ exporting ? "导出中..." : "导出 PDF" }}
        </Button>
        <Button v-if="canCreateTask" variant="outline" @click="openTask()">
          <ClipboardList class="h-4 w-4" aria-hidden="true" /> 创建任务
        </Button>
        <Button v-if="canRecordFollowup" variant="brand" @click="openFollowup">
          <Plus class="h-4 w-4" aria-hidden="true" /> 新增跟进
        </Button>
      </div>
    </div>

    <div class="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.9fr)]">
      <Card :class="panelClass">
        <div :class="sectionHeaderClass">
          <div class="min-w-0">
            <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">{{ customer.name }}</h1>
            <div class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
              <span class="inline-flex items-center gap-1">
                <User2 class="h-3.5 w-3.5" aria-hidden="true" />{{ customer.gender || "未填" }} ·
                {{ customer.age || "—" }}岁
              </span>
              <span class="inline-flex items-center gap-1">
                <Phone class="h-3.5 w-3.5" aria-hidden="true" />{{ customer.phone || "无电话" }}
              </span>
              <span>来源：{{ customer.source || "未记录" }}</span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Pill tone="info">{{ customer.stage }}</Pill>
            <Pill :tone="statusTone(customer.status) as any">{{ customer.status }}</Pill>
            <Pill :tone="riskTone(customer.riskLevel)">{{ riskLabel(customer.riskLevel) }}</Pill>
          </div>
        </div>

        <div class="mt-5 rounded-xl border border-border/70 bg-muted/20 p-4">
          <div class="flex items-center justify-between text-xs">
            <span class="font-medium">阶段进度</span>
            <span class="text-muted-foreground">{{ stageIndex + 1 }} / {{ stageOptions.length }}</span>
          </div>
          <div class="mt-3 grid grid-cols-5 gap-1.5">
            <div
              v-for="(stage, index) in stageOptions"
              :key="stage"
              :class="['h-2 rounded-full', index <= stageIndex ? 'bg-brand' : 'bg-muted']"
            />
          </div>
          <div class="mt-2 hidden grid-cols-5 gap-2 text-[11px] text-muted-foreground sm:grid">
            <span v-for="stage in stageOptions" :key="stage" class="truncate">{{ stage }}</span>
          </div>
        </div>

        <div class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div :class="metricClass">
            <div class="text-[11px] text-muted-foreground">下次跟进</div>
            <div class="mt-2 text-sm font-medium leading-snug">{{ dateState(customer.nextFollowupDate) }}</div>
          </div>
          <div :class="metricClass">
            <div class="text-[11px] text-muted-foreground">下次复诊/治疗</div>
            <div class="mt-2 text-sm font-medium leading-snug">{{ dateState(customer.nextTreatmentDate) }}</div>
          </div>
          <div :class="metricClass">
            <div class="text-[11px] text-muted-foreground">负责运营</div>
            <div class="mt-2 text-sm font-medium leading-snug">{{ userName(customer.operationsOwnerId) }}</div>
          </div>
          <div :class="metricClass">
            <div class="text-[11px] text-muted-foreground">负责治疗师</div>
            <div class="mt-2 text-sm font-medium leading-snug">{{ userName(customer.therapistId) }}</div>
          </div>
        </div>
      </Card>

      <Card :class="panelClass">
        <div :class="sectionHeaderClass">
          <div>
            <h2 class="text-base font-medium leading-none">下一步提醒</h2>
            <p class="mt-2 text-xs text-muted-foreground">跟进、复诊和风险动作集中在这里</p>
          </div>
          <AlertTriangle class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </div>
        <EmptyState
          v-if="reminders.length === 0"
          class="mt-4"
          title="当前没有紧急提醒"
          description="可以继续维护下次跟进或复诊日期。"
        />
        <ul v-else class="mt-4 space-y-3">
          <li v-for="item in reminders" :key="item.key" :class="listItemClass">
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium">{{ item.label }}</span>
              <Pill :tone="reminderTone(item.tone) as any">{{ item.tone === "danger" ? "优先处理" : "提醒" }}</Pill>
            </div>
            <p class="mt-1 text-xs text-muted-foreground">{{ item.detail }}</p>
          </li>
        </ul>
      </Card>
    </div>

    <div class="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.9fr)]">
      <div class="space-y-5">
        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">复诊与跟进安排</h2>
              <p class="mt-2 text-xs text-muted-foreground">把客户的下一步动作放到明确日期上</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Button v-if="canCreateTask" size="sm" variant="outline" @click="openTreatmentTask">
                <CalendarClock class="h-3.5 w-3.5" aria-hidden="true" /> 生成复诊提醒
              </Button>
              <Button v-if="canPatchTherapy" size="sm" variant="brand" @click="saveSchedule">保存安排</Button>
            </div>
          </div>
          <div :class="['mt-5', twoColumnFormClass]">
            <div :class="fieldClass">
              <Label>下次跟进日期</Label>
              <Input v-model="scheduleForm.nextFollowupDate" type="date" :disabled="!canPatchTherapy" />
            </div>
            <div :class="fieldClass">
              <Label>下次复诊/治疗日期</Label>
              <Input v-model="scheduleForm.nextTreatmentDate" type="date" :disabled="!canPatchTherapy" />
            </div>
          </div>
        </Card>

        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">康复目标与注意事项</h2>
              <p class="mt-2 text-xs text-muted-foreground">面向治疗团队的评估、目标和禁忌信息</p>
            </div>
            <Button v-if="canPatchTherapy" size="sm" variant="brand" @click="saveProfile">保存</Button>
          </div>
          <div class="mt-5 grid gap-4">
            <div :class="fieldClass">
              <Label>主诉/主要问题</Label>
              <Textarea
                v-model="profileForm.issue"
                class="min-h-28"
                :disabled="!canPatchTherapy"
                placeholder="客户当前最主要的问题"
              />
            </div>
            <div :class="fieldClass">
              <Label>初步评估结论</Label>
              <Textarea
                v-model="profileForm.assessment"
                class="min-h-28"
                :disabled="!canPatchTherapy"
                placeholder="评估结果、功能受限、恢复基础"
              />
            </div>
            <div class="grid gap-4 md:grid-cols-2">
              <div :class="fieldClass">
                <Label>康复目标</Label>
                <Textarea
                  v-model="profileForm.goal"
                  class="min-h-28"
                  :disabled="!canPatchTherapy"
                  placeholder="阶段目标和可观察结果"
                />
              </div>
              <div :class="fieldClass">
                <Label>禁忌/注意事项</Label>
                <Textarea
                  v-model="profileForm.contraindications"
                  class="min-h-28"
                  :disabled="!canPatchTherapy"
                  placeholder="动作禁忌、用力限制、沟通注意点"
                />
              </div>
            </div>
          </div>
        </Card>

        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">跟进记录</h2>
              <p class="mt-2 text-xs text-muted-foreground">共 {{ customer.followups.length }} 条</p>
            </div>
            <Button v-if="canRecordFollowup" size="sm" variant="brand" @click="openFollowup">
              <Plus class="h-3.5 w-3.5" aria-hidden="true" /> 新增跟进
            </Button>
          </div>
          <EmptyState
            v-if="customer.followups.length === 0"
            class="mt-4"
            title="还没有跟进记录"
            description="记录第一次沟通或治疗反馈后，团队就能看清客户变化。"
          />
          <ol v-else class="mt-4 space-y-3">
            <li v-for="followup in customer.followups" :key="followup.id" :class="listItemClass">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <Pill tone="info">{{ followup.type }}</Pill>
                  <span class="text-xs text-muted-foreground">{{ formatDate(followup.date) }}</span>
                </div>
              </div>
              <p class="mt-2 text-sm font-medium leading-relaxed">{{ followup.summary }}</p>
              <div class="mt-3 grid gap-3 md:grid-cols-2">
                <p v-if="followup.progress" :class="detailBlockClass">
                  <span class="font-medium">进展：</span>{{ followup.progress }}
                </p>
                <p v-if="followup.attention" :class="detailBlockClass">
                  <span class="font-medium">关注：</span>{{ followup.attention }}
                </p>
                <p v-if="followup.feeling" :class="detailBlockClass">
                  <span class="font-medium">反馈：</span>{{ followup.feeling }}
                </p>
                <p v-if="followup.plan" :class="detailBlockClass">
                  <span class="font-medium">下一步：</span>{{ followup.plan }}
                </p>
              </div>
            </li>
          </ol>
        </Card>

        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">相关任务</h2>
              <p class="mt-2 text-xs text-muted-foreground">
                待处理 {{ relatedOpenTasks.length }} 项，已完成 {{ relatedDoneTasks.length }} 项
              </p>
            </div>
            <Button v-if="canCreateTask" size="sm" variant="brand" @click="openTask()">
              <Plus class="h-3.5 w-3.5" aria-hidden="true" /> 创建关联任务
            </Button>
          </div>
          <EmptyState
            v-if="!relatedLoading && relatedTasks.length === 0"
            class="mt-4"
            title="还没有关联任务"
            description="可以把下一次回访、复诊提醒或续费沟通安排成任务。"
          />
          <ul v-else class="mt-4 space-y-3">
            <li v-for="task in relatedTasks" :key="task.id" :class="listItemClass">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Pill tone="slate">{{ task.type }}</Pill>
                    <Pill v-if="task.status === 'done'" tone="ok">已完成</Pill>
                    <Pill v-else-if="daysUntil(task.dueDate) < 0" tone="danger">已逾期</Pill>
                  </div>
                  <h3 class="mt-2 text-sm font-medium">{{ task.title }}</h3>
                  <p v-if="task.note" class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ task.note }}</p>
                </div>
                <div class="text-right text-xs">
                  <div class="font-medium">{{ task.status === "done" ? "已完成" : dueLabel(task.dueDate) }}</div>
                  <div class="mt-1 text-muted-foreground">{{ formatDate(task.dueDate) }}</div>
                </div>
              </div>
              <div v-if="task.status === 'open' && canCreateTask" class="mt-3 flex flex-wrap justify-end gap-2">
                <Button size="sm" variant="ghost" @click="completeTask(task)">
                  <CheckCircle2 class="h-3.5 w-3.5" aria-hidden="true" /> 完成
                </Button>
                <Button size="sm" variant="outline" @click="completeTask(task, true)">
                  <Plus class="h-3.5 w-3.5" aria-hidden="true" /> 完成并安排下一步
                </Button>
              </div>
            </li>
          </ul>
        </Card>
      </div>

      <div class="space-y-5">
        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">风险与续费状态</h2>
              <p class="mt-2 text-xs text-muted-foreground">用于运营判断风险处理和续费沟通优先级</p>
            </div>
            <Button v-if="canManageCustomer" size="sm" variant="brand" @click="saveRisk">保存</Button>
          </div>
          <div class="mt-5 grid gap-4">
            <div :class="twoColumnFormClass">
              <div :class="fieldClass">
                <Label>客户状态</Label>
                <Select
                  v-model="riskForm.status"
                  :disabled="!canManageCustomer"
                  :options="statusOptions.map((status) => ({ value: status, label: status }))"
                />
              </div>
              <div :class="fieldClass">
                <Label>风险等级</Label>
                <Select
                  v-model="riskForm.riskLevel"
                  :disabled="!canManageCustomer"
                  :options="[
                    { value: 1, label: '1 稳定' },
                    { value: 2, label: '2 关注' },
                    { value: 3, label: '3 中风险' },
                    { value: 4, label: '4 高风险' },
                    { value: 5, label: '5 紧急' },
                  ]"
                />
              </div>
            </div>
            <div :class="fieldClass">
              <Label>续费意向</Label>
              <Select
                v-model="riskForm.renewalIntent"
                :disabled="!canManageCustomer"
                :options="renewalIntentOptions.map((intent) => ({ value: intent, label: intent }))"
              />
            </div>
            <div :class="fieldClass">
              <Label>风险原因</Label>
              <Textarea
                v-model="riskForm.riskReason"
                class="min-h-28"
                :disabled="!canManageCustomer"
                placeholder="为什么风险升高、谁来处理、什么时候跟进"
              />
            </div>
            <div v-if="canManageCustomer" class="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" @click="markHighRisk">
                <AlertTriangle class="h-3.5 w-3.5" aria-hidden="true" /> 标记高风险
              </Button>
              <Button size="sm" variant="outline" @click="markRenewal">标记待续费</Button>
            </div>
          </div>
        </Card>

        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">团队分工</h2>
              <p class="mt-2 text-xs text-muted-foreground">明确运营和治疗师负责关系</p>
            </div>
            <Button v-if="canManageCustomer" size="sm" variant="brand" @click="saveAssignment">保存</Button>
          </div>
          <div class="mt-5 grid gap-4">
            <div :class="fieldClass">
              <Label>负责运营</Label>
              <Select
                v-model="assignmentForm.operationsOwnerId"
                :disabled="!canManageCustomer"
                :options="operationsOptions"
              />
            </div>
            <div :class="fieldClass">
              <Label>负责治疗师</Label>
              <Select v-model="assignmentForm.therapistId" :disabled="!canManageCustomer" :options="therapistOptions" />
            </div>
          </div>
        </Card>

        <Card :class="panelClass">
          <div :class="sectionHeaderClass">
            <div>
              <h2 class="text-base font-medium leading-none">AI 工作台</h2>
              <p class="mt-2 text-xs text-muted-foreground">生成运营洞察、客户消息和团队动作</p>
            </div>
            <span v-if="customer.ai?.updatedAt" class="text-[11px] text-muted-foreground">
              {{ formatDateTime(customer.ai.updatedAt) }}
            </span>
          </div>
          <div class="mt-4 inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5">
            <button
              v-for="tab in aiTabs"
              :key="tab.key"
              type="button"
              :class="
                cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-200 active:scale-95',
                  aiTab === tab.key ? 'bg-brand-soft text-brand' : 'text-muted-foreground hover:text-foreground'
                )
              "
              @click="aiTab = tab.key"
            >
              {{ tab.label }}
            </button>
          </div>
          <div
            v-if="aiContent"
            class="markdown-body mt-4 rounded-xl border border-border/70 bg-muted/25 p-4"
            v-html="renderMarkdown(aiContent)"
          />
          <p v-else class="mt-4 rounded-xl border border-border/70 bg-muted/25 p-4 text-xs text-muted-foreground">
            {{ canGenerateAi ? "还没有生成内容。" : "当前账号无生成权限。" }}
          </p>
          <Button
            v-if="canGenerateAi"
            variant="brand"
            size="sm"
            class="mt-4"
            :loading="aiBusy"
            :disabled="aiBusy"
            @click="generate"
          >
            <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
            {{ aiBusy ? "生成中..." : aiContent ? "重新生成" : "生成" }}
          </Button>
        </Card>

        <Card :class="panelClass">
          <div>
            <h2 class="text-base font-medium leading-none">活动时间线</h2>
            <p class="mt-2 text-xs text-muted-foreground">最近保存、任务和跟进动作</p>
          </div>
          <EmptyState
            v-if="activityList.length === 0"
            class="mt-4"
            title="暂无活动"
            description="保存资料、创建任务或新增跟进后会出现在这里。"
          />
          <ul v-else class="mt-4 space-y-3">
            <li v-for="item in activityList" :key="item.id" :class="listItemClass">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-medium">{{ item.type }}</span>
                <span class="text-[11px] text-muted-foreground">{{ formatDate(item.date) }}</span>
              </div>
              <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ item.actor }} · {{ item.content }}</p>
            </li>
          </ul>
        </Card>
      </div>
    </div>

    <div v-if="pdfReady" style="position: fixed; left: -10000px; top: 0; pointer-events: none" aria-hidden="true">
      <section
        ref="pdfRoot"
        style="
          width: 760px;
          padding: 40px;
          background: #ffffff;
          color: #0f172a;
          font-family: &quot;PingFang SC&quot;, &quot;Microsoft YaHei&quot;, sans-serif;
          box-sizing: border-box;
        "
      >
        <div style="border-bottom: 2px solid #0ea5e9; padding-bottom: 16px">
          <div style="font-size: 20px; font-weight: 700">{{ workspace.meta.clinicName || "Rehab SCRM" }}</div>
          <div style="font-size: 12px; color: #64748b; margin-top: 4px">客户档案 · 导出日期：{{ today() }}</div>
        </div>
        <h1 style="font-size: 26px; font-weight: 800; margin: 24px 0 4px">{{ customer.name }}</h1>
        <div style="font-size: 13px; color: #475569">
          {{ customer.gender }} · {{ customer.age }}岁 · {{ customer.phone || "无电话" }} · {{ customer.stage }} ·
          {{ customer.status }}
        </div>
        <div style="margin-top: 24px; font-size: 13px; line-height: 1.8">
          <p><b>主诉/主要问题：</b>{{ customer.issue || "未填写" }}</p>
          <p><b>初步评估：</b>{{ customer.assessment || "未填写" }}</p>
          <p><b>康复目标：</b>{{ customer.goal || "未填写" }}</p>
          <p><b>禁忌/注意事项：</b>{{ customer.contraindications || "未填写" }}</p>
          <p><b>下次跟进：</b>{{ customer.nextFollowupDate || "未安排" }}</p>
          <p><b>下次复诊/治疗：</b>{{ customer.nextTreatmentDate || "未安排" }}</p>
          <p><b>风险与续费：</b>{{ riskLabel(customer.riskLevel) }} · {{ customer.renewalIntent || "未评估" }}</p>
        </div>
        <div style="margin-top: 24px">
          <div style="font-size: 15px; font-weight: 700; margin-bottom: 12px">跟进记录</div>
          <div v-if="customer.followups.length === 0" style="font-size: 13px; color: #94a3b8">暂无跟进记录</div>
          <div
            v-for="followup in customer.followups"
            :key="followup.id"
            style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 12px"
          >
            <div style="display: flex; justify-content: space-between; font-size: 12px; color: #64748b">
              <span style="font-weight: 700; color: #0ea5e9">{{ followup.type }}</span>
              <span>{{ followup.date }}</span>
            </div>
            <div style="font-size: 14px; font-weight: 600; margin-top: 6px">{{ followup.summary }}</div>
            <div v-if="followup.plan" style="font-size: 12px; color: #334155; margin-top: 6px">
              <b>下一步：</b>{{ followup.plan }}
            </div>
          </div>
        </div>
      </section>
    </div>

    <Sheet v-model:open="followupOpen" title="新增跟进记录" :description="`为 ${customer.name} 记录本次跟进`">
      <div class="space-y-4">
        <div :class="twoColumnFormClass">
          <div :class="fieldClass">
            <Label>日期</Label>
            <Input v-model="followupForm.date" type="date" />
          </div>
          <div :class="fieldClass">
            <Label>类型</Label>
            <Select
              v-model="followupForm.type"
              :options="[
                { value: '客户跟进', label: '客户跟进' },
                { value: '客户回访', label: '客户回访' },
                { value: '治疗记录复盘', label: '治疗记录复盘' },
                { value: '续费沟通', label: '续费沟通' },
                { value: '风险处理', label: '风险处理' },
              ]"
            />
          </div>
        </div>
        <div :class="fieldClass">
          <Label>摘要</Label>
          <Textarea v-model="followupForm.summary" placeholder="本次跟进的核心结论" />
        </div>
        <div :class="fieldClass">
          <Label>本次进展</Label>
          <Textarea v-model="followupForm.progress" placeholder="客户改善了什么、完成了哪些训练" />
        </div>
        <div :class="fieldClass">
          <Label>需关注</Label>
          <Textarea v-model="followupForm.attention" placeholder="风险点、依从性、沟通注意事项" />
        </div>
        <div :class="fieldClass">
          <Label>客户反馈</Label>
          <Textarea v-model="followupForm.feeling" placeholder="客户主观感受或家属反馈" />
        </div>
        <div :class="fieldClass">
          <Label>下一步计划</Label>
          <Textarea v-model="followupForm.plan" placeholder="下一步跟进、复诊或任务安排" />
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="followupOpen = false">取消</Button>
          <Button variant="brand" @click="submitFollowup">保存跟进</Button>
        </div>
      </template>
    </Sheet>

    <Sheet v-model:open="taskOpen" title="创建关联任务" :description="`为 ${customer.name} 安排下一步动作`">
      <div class="space-y-4">
        <div :class="fieldClass">
          <Label>任务标题</Label>
          <Input v-model="taskForm.title" placeholder="写清楚要完成的动作" />
        </div>
        <div :class="twoColumnFormClass">
          <div :class="fieldClass">
            <Label>任务类型</Label>
            <Select v-model="taskForm.type" :options="taskTypeSelectOptions" />
          </div>
          <div :class="fieldClass">
            <Label>截止日期</Label>
            <Input v-model="taskForm.dueDate" type="date" />
          </div>
          <div :class="fieldClass">
            <Label>优先级</Label>
            <Select
              v-model="taskForm.priority"
              :options="[
                { value: 'critical', label: '紧急' },
                { value: 'high', label: '高优先' },
                { value: 'medium', label: '常规' },
                { value: 'low', label: '低优先' },
              ]"
            />
          </div>
          <div :class="fieldClass">
            <Label>责任岗位</Label>
            <Select v-model="taskForm.assignedRole" :options="roleOptions" />
            <p class="text-xs leading-relaxed text-muted-foreground">说明这条任务主要由哪个岗位处理。</p>
          </div>
        </div>
        <div :class="fieldClass">
          <Label>具体负责人（可选）</Label>
          <Select v-model="taskForm.assignedUserId" :options="userOptions" />
          <p class="text-xs leading-relaxed text-muted-foreground">不指定时，按责任岗位进入对应人员待处理范围。</p>
        </div>
        <div :class="fieldClass">
          <Label>备注</Label>
          <Textarea v-model="taskForm.note" placeholder="背景、沟通重点或治疗目标" />
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="taskOpen = false">取消</Button>
          <Button variant="brand" :loading="creatingTask" @click="submitTask">
            {{ creatingTask ? "创建中..." : "创建任务" }}
          </Button>
        </div>
      </template>
    </Sheet>
  </div>
</template>
