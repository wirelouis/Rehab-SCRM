<script setup lang="ts">
import { computed, ref, reactive, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useDebounceFn } from "@vueuse/core";
import { ChevronLeft, ChevronRight, Search, Plus } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { useAuthStore } from "@/stores/auth";
import { stageOptions, statusOptions, statusTone, riskTone, riskLabel, type Stage, type Status } from "@/lib/seeds";
import { formatDate, today } from "@/composables/useDates";
import { sanitizePhone } from "@/lib/utils";
import Pill from "@/components/common/Pill.vue";
import EmptyState from "@/components/common/EmptyState.vue";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Select from "@/components/ui/Select.vue";
import Label from "@/components/ui/Label.vue";
import Textarea from "@/components/ui/Textarea.vue";
import Sheet from "@/components/ui/Sheet.vue";

const router = useRouter();
const route = useRoute();
const workspace = useWorkspaceStore();
const ui = useUIStore();
const auth = useAuthStore();
const maskPhone = computed(() => auth.role !== "owner");
const canManageCustomers = computed(() => {
  if (auth.role === "owner") return true;
  return auth.role ? workspace.roleHasPermission(auth.role, "customer_pool.manage") : false;
});

const search = ref("");
const stageFilter = ref<string>("all");
const statusFilter = ref<string>("all");
const page = ref(1);
const pageSize = 20;
let suppressNextPageLoad = false;

const localFiltered = computed(() => {
  const q = search.value.trim().toLowerCase();
  return workspace.customers.filter((c) => {
    if (stageFilter.value !== "all" && c.stage !== stageFilter.value) return false;
    if (statusFilter.value !== "all" && c.status !== statusFilter.value) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.tags.some((t) => t.toLowerCase().includes(q)) ||
      c.issue.toLowerCase().includes(q) ||
      c.goal.toLowerCase().includes(q) ||
      c.assessment.toLowerCase().includes(q)
    );
  });
});

const totalCustomers = computed(() =>
  workspace.sync.backendConnected ? workspace.remoteLists.customers.total : localFiltered.value.length
);
const totalPages = computed(() => Math.max(1, Math.ceil(totalCustomers.value / pageSize)));
const displayCustomers = computed(() => {
  if (workspace.sync.backendConnected) return workspace.customers;
  const start = (page.value - 1) * pageSize;
  return localFiltered.value.slice(start, start + pageSize);
});
const isInitialEmpty = computed(
  () =>
    totalCustomers.value === 0 && !search.value.trim() && stageFilter.value === "all" && statusFilter.value === "all"
);
const pageStart = computed(() => (totalCustomers.value === 0 ? 0 : (page.value - 1) * pageSize + 1));
const pageEnd = computed(() => Math.min(page.value * pageSize, totalCustomers.value));

async function loadRemoteCustomers() {
  if (!workspace.sync.backendConnected) return;
  try {
    await workspace.loadCustomersFromBackend({
      page: page.value,
      pageSize,
      search: search.value.trim(),
      stage: stageFilter.value,
      status: statusFilter.value,
    });
  } catch {
    ui.flash("客户列表加载失败", "danger");
  }
}

const debouncedLoadRemoteCustomers = useDebounceFn(loadRemoteCustomers, 300);

function resetPageForRemoteLoad() {
  if (page.value === 1) return false;
  suppressNextPageLoad = true;
  page.value = 1;
  return true;
}

watch(search, () => {
  resetPageForRemoteLoad();
  void debouncedLoadRemoteCustomers();
});

watch([stageFilter, statusFilter], () => {
  resetPageForRemoteLoad();
  void loadRemoteCustomers();
});

watch(
  [page, () => workspace.sync.backendConnected],
  () => {
    if (suppressNextPageLoad) {
      suppressNextPageLoad = false;
      return;
    }
    void loadRemoteCustomers();
  },
  { immediate: true }
);

const stageSelectOptions = computed(() => [
  { value: "all", label: "全部阶段" },
  ...stageOptions.map((s) => ({ value: s, label: s })),
]);
const statusSelectOptions = computed(() => [
  { value: "all", label: "全部状态" },
  ...statusOptions.map((s) => ({ value: s, label: s })),
]);

const contactedRecently = computed(() =>
  workspace.customerOverview.recentTrend.reduce((sum, bucket) => sum + bucket.value, 0)
);
const operationsOptions = computed(() => [
  { value: "", label: "暂不指定" },
  ...workspace.teamMembers
    .filter((user) => user.role === "operations" || user.role === "owner")
    .map((user) => ({ value: user.id, label: user.name })),
]);
const therapistOptions = computed(() => [
  { value: "", label: "暂不指定" },
  ...workspace.teamMembers
    .filter((user) => user.role === "therapist")
    .map((user) => ({ value: user.id, label: user.name })),
]);

function previousPage() {
  page.value = Math.max(1, page.value - 1);
}

function nextPage() {
  page.value = Math.min(totalPages.value, page.value + 1);
}

// new customer drawer
const drawerOpen = ref(false);
const form = reactive({
  name: "",
  gender: "",
  age: "",
  phone: "",
  source: "",
  stage: "初诊建档" as Stage,
  status: "待跟进" as Status,
  riskLevel: 2,
  issue: "",
  goal: "",
  nextFollowupDate: "",
  nextTreatmentDate: "",
  operationsOwnerId: "",
  therapistId: "",
  tags: "",
});

function resetForm() {
  Object.assign(form, {
    name: "",
    gender: "",
    age: "",
    phone: "",
    source: "",
    stage: "初诊建档" as Stage,
    status: "待跟进" as Status,
    riskLevel: 2,
    issue: "",
    goal: "",
    nextFollowupDate: "",
    nextTreatmentDate: "",
    operationsOwnerId: "",
    therapistId: "",
    tags: "",
  });
}

function openNew() {
  resetForm();
  drawerOpen.value = true;
}

async function submitNew() {
  if (!form.name.trim()) {
    ui.flash("请填写客户姓名", "danger");
    return;
  }
  const tags = form.tags
    .split(/[,，\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const operationsOwnerId = form.operationsOwnerId;
  const therapistId = form.therapistId;
  try {
    await workspace.addCustomer({
      name: form.name.trim(),
      gender: form.gender,
      age: Number(form.age) || 0,
      phone: form.phone.trim(),
      source: form.source,
      stage: form.stage,
      status: form.status,
      riskLevel: Number(form.riskLevel) || 1,
      issue: form.issue.trim(),
      assessment: "",
      goal: form.goal.trim(),
      contraindications: "",
      nextFollowupDate: form.nextFollowupDate,
      nextTreatmentDate: form.nextTreatmentDate,
      tags,
      operationsOwnerId,
      therapistId,
      packageValue: 0,
      expectedRenewalValue: 0,
      renewalIntent: "未评估",
      riskReason: "",
      lastVisit: today(),
      adherence: "",
      intentScore: 0,
      summary: "",
      memberMessage: "",
      teamPlan: "",
    });
    await loadRemoteCustomers();
    drawerOpen.value = false;
    ui.flash("客户已创建", "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "客户创建失败，请重试", "danger");
  }
}

function gotoDetail(id: string) {
  router.push({ name: "customer-detail", params: { id } });
}

function userName(id: string) {
  return workspace.userById(id)?.name || "未指定";
}

function nextAction(c: (typeof workspace.customers)[number]) {
  if (c.nextFollowupDate && c.nextTreatmentDate) {
    return c.nextFollowupDate <= c.nextTreatmentDate
      ? `跟进 ${formatDate(c.nextFollowupDate)}`
      : `复诊 ${formatDate(c.nextTreatmentDate)}`;
  }
  if (c.nextFollowupDate) return `跟进 ${formatDate(c.nextFollowupDate)}`;
  if (c.nextTreatmentDate) return `复诊 ${formatDate(c.nextTreatmentDate)}`;
  return "未安排";
}

onMounted(() => {
  if (route.query.action === "new") openNew();
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="workspace-heading">客户管理</h1>
        <p class="mt-1 text-sm text-muted-foreground leading-relaxed">维护客户档案、阶段、风险与跟进节奏</p>
      </div>
      <Button v-if="canManageCustomers" variant="brand" @click="openNew">
        <Plus class="h-4 w-4" aria-hidden="true" />
        新建客户
      </Button>
    </div>

    <Card class="p-4">
      <div class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <div class="text-xs text-muted-foreground">当前列表</div>
          <div class="mt-1 font-medium">{{ totalCustomers }} 位客户</div>
        </div>
        <div>
          <div class="text-xs text-muted-foreground">高风险客户</div>
          <div class="mt-1 font-medium">{{ workspace.customerOverview.highRiskCount }} 位</div>
        </div>
        <div>
          <div class="text-xs text-muted-foreground">可能续费客户</div>
          <div class="mt-1 font-medium">{{ workspace.customerOverview.renewalCount }} 位</div>
        </div>
        <div>
          <div class="text-xs text-muted-foreground">近 30 天建档或跟进</div>
          <div class="mt-1 font-medium">{{ contactedRecently }} 位</div>
        </div>
      </div>
    </Card>

    <Card class="p-4">
      <div class="grid gap-3 md:grid-cols-[1fr_180px_180px]">
        <div class="relative">
          <Search class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input v-model="search" placeholder="搜索姓名、电话、标签、症状..." class="pl-9" />
        </div>
        <Select v-model="stageFilter" :options="stageSelectOptions" />
        <Select v-model="statusFilter" :options="statusSelectOptions" />
      </div>
    </Card>

    <Card class="overflow-hidden p-0">
      <div v-if="displayCustomers.length === 0" class="p-8">
        <EmptyState
          :title="isInitialEmpty ? '还没有客户档案' : '没有匹配的客户'"
          :description="
            isInitialEmpty
              ? '创建第一个客户后，团队就可以记录跟进、安排任务和追踪阶段。'
              : '试试调整搜索条件或清空筛选项。'
          "
        >
          <Button v-if="isInitialEmpty && canManageCustomers" variant="brand" size="sm" @click="openNew">
            新建客户
          </Button>
        </EmptyState>
      </div>
      <div v-else class="overflow-x-auto">
        <table class="responsive-list w-full min-w-[860px] text-sm">
          <caption class="sr-only">
            客户列表，单击行进入详情
          </caption>
          <thead class="bg-muted/40 text-left sticky top-0 z-10">
            <tr class="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <th scope="col" class="px-4 py-3.5">客户</th>
              <th scope="col" class="px-4 py-3.5">阶段</th>
              <th scope="col" class="px-4 py-3.5">状态</th>
              <th scope="col" class="px-4 py-3.5">风险</th>
              <th scope="col" class="px-4 py-3.5">负责人</th>
              <th scope="col" class="px-4 py-3.5">下一步</th>
              <th scope="col" class="px-4 py-3.5">最近记录</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(c, index) in displayCustomers"
              :key="c.id"
              :style="{ animationDelay: `${index * 50}ms` }"
              class="cursor-pointer border-t border-border outline-none transition-all duration-normal hover:bg-muted/30 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.998] active:bg-muted/50 animate-fade-in"
              tabindex="0"
              role="link"
              :aria-label="`查看客户 ${c.name} 的档案`"
              @click="gotoDetail(c.id)"
              @keydown.enter="gotoDetail(c.id)"
              @keydown.space.prevent="gotoDetail(c.id)"
            >
              <td data-field="客户" class="px-4 py-3.5 align-top">
                <div class="font-medium text-foreground">{{ c.name }}</div>
                <div class="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {{
                    [c.gender, c.age ? c.age + "岁" : "", sanitizePhone(c.phone, maskPhone)].filter(Boolean).join(" · ")
                  }}
                </div>
              </td>
              <td data-field="阶段" class="px-4 py-3.5 align-top">
                <Pill tone="info">{{ c.stage }}</Pill>
              </td>
              <td data-field="状态" class="px-4 py-3.5 align-top">
                <Pill :tone="statusTone(c.status) as any">{{ c.status }}</Pill>
              </td>
              <td data-field="风险" class="px-4 py-3.5 align-top">
                <Pill :tone="riskTone(c.riskLevel)">{{ riskLabel(c.riskLevel) }}</Pill>
              </td>
              <td data-field="负责人" class="px-4 py-3.5 align-top">
                <div class="space-y-1 text-xs text-muted-foreground">
                  <div>运营：{{ userName(c.operationsOwnerId) }}</div>
                  <div>治疗师：{{ userName(c.therapistId) }}</div>
                </div>
              </td>
              <td data-field="下一步" class="px-4 py-3.5 align-top text-xs font-medium text-foreground">
                {{ nextAction(c) }}
              </td>
              <td data-field="最近记录" class="px-4 py-3.5 align-top text-xs text-muted-foreground">
                {{ c.followups[0]?.summary || c.issue || "未记录" }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div
        v-if="totalCustomers > 0"
        class="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-muted-foreground"
      >
        <span>第 {{ pageStart }}-{{ pageEnd }} 条，共 {{ totalCustomers }} 条</span>
        <div class="flex items-center gap-2">
          <Button size="sm" variant="outline" :disabled="page <= 1" @click="previousPage">
            <ChevronLeft class="h-3.5 w-3.5" /> 上一页
          </Button>
          <span class="min-w-16 text-center">第 {{ page }} / {{ totalPages }} 页</span>
          <Button size="sm" variant="outline" :disabled="page >= totalPages" @click="nextPage">
            下一页 <ChevronRight class="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </Card>

    <Sheet v-model:open="drawerOpen" title="新建客户" description="填写客户基本信息与首次服务安排">
      <div class="space-y-5">
        <section class="space-y-3">
          <h4 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">基本信息</h4>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <Label for="new-customer-name">姓名 <span class="text-danger">*</span></Label>
              <Input id="new-customer-name" v-model="form.name" placeholder="客户姓名" required />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-phone">电话</Label>
              <Input id="new-customer-phone" v-model="form.phone" placeholder="手机号" />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-gender">性别</Label>
              <Select
                id="new-customer-gender"
                v-model="form.gender"
                placeholder="请选择"
                :options="[
                  { value: '女', label: '女' },
                  { value: '男', label: '男' },
                ]"
              />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-age">年龄</Label>
              <Input id="new-customer-age" v-model="form.age" type="number" placeholder="年龄" />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-source">来源</Label>
              <Input id="new-customer-source" v-model="form.source" placeholder="来源渠道" />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-tags">标签</Label>
              <Input id="new-customer-tags" v-model="form.tags" placeholder="如：肩颈,白领,久坐" />
            </div>
          </div>
        </section>

        <section class="space-y-3 border-t border-border/70 pt-4">
          <h4 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">负责分工与安排</h4>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div class="space-y-1.5">
              <Label for="new-customer-stage">阶段</Label>
              <Select
                id="new-customer-stage"
                v-model="form.stage"
                :options="stageOptions.map((s) => ({ value: s, label: s }))"
              />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-status">状态</Label>
              <Select
                id="new-customer-status"
                v-model="form.status"
                :options="statusOptions.map((s) => ({ value: s, label: s }))"
              />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-ops">负责运营</Label>
              <Select id="new-customer-ops" v-model="form.operationsOwnerId" :options="operationsOptions" />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-therapist">负责治疗师</Label>
              <Select id="new-customer-therapist" v-model="form.therapistId" :options="therapistOptions" />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-followup">下次跟进</Label>
              <Input id="new-customer-followup" v-model="form.nextFollowupDate" type="date" />
            </div>
            <div class="space-y-1.5">
              <Label for="new-customer-treatment">下次复诊/治疗</Label>
              <Input id="new-customer-treatment" v-model="form.nextTreatmentDate" type="date" />
            </div>
          </div>
        </section>

        <section class="space-y-3 border-t border-border/70 pt-4">
          <h4 class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">康复需求</h4>
          <div class="space-y-1.5">
            <Label for="new-customer-issue">主诉/主要问题</Label>
            <Textarea id="new-customer-issue" v-model="form.issue" placeholder="客户这次主要想解决什么问题" />
          </div>
          <div class="space-y-1.5">
            <Label for="new-customer-goal">康复目标</Label>
            <Textarea id="new-customer-goal" v-model="form.goal" placeholder="客户期望达到的康复目标" />
          </div>
        </section>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="outline" @click="drawerOpen = false">取消</Button>
          <Button variant="brand" @click="submitNew">创建客户</Button>
        </div>
      </template>
    </Sheet>
  </div>
</template>
