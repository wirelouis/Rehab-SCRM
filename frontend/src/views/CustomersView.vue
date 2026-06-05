<script setup lang="ts">
import { computed, ref, reactive, watch, onMounted } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronLeft, ChevronRight, Search, Plus } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { useAuthStore } from "@/stores/auth";
import { stageOptions, statusOptions, statusTone, riskTone, riskLabel, type Stage, type Status } from "@/lib/seeds";
import { formatDate, today } from "@/composables/useDates";
import { sanitizePhone } from "@/lib/utils";
import MetricCard from "@/components/common/MetricCard.vue";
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
      c.issue.toLowerCase().includes(q)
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

watch([search, stageFilter, statusFilter], () => {
  page.value = 1;
  void loadRemoteCustomers();
});

watch([page, () => workspace.sync.backendConnected], () => void loadRemoteCustomers(), { immediate: true });

const stageSelectOptions = computed(() => [
  { value: "all", label: "全部阶段" },
  ...stageOptions.map((s) => ({ value: s, label: s })),
]);
const statusSelectOptions = computed(() => [
  { value: "all", label: "全部状态" },
  ...statusOptions.map((s) => ({ value: s, label: s })),
]);

const monthStart = computed(() => today().slice(0, 7));
const newThisMonth = computed(
  () => workspace.customers.filter((c) => (c.lastVisit || "").startsWith(monthStart.value)).length
);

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
  gender: "女",
  age: 30,
  phone: "",
  source: "门店转介绍",
  stage: "初诊建档" as Stage,
  status: "待跟进" as Status,
  riskLevel: 2,
  issue: "",
  goal: "",
  tags: "",
});

function resetForm() {
  Object.assign(form, {
    name: "",
    gender: "女",
    age: 30,
    phone: "",
    source: "门店转介绍",
    stage: "初诊建档" as Stage,
    status: "待跟进" as Status,
    riskLevel: 2,
    issue: "",
    goal: "",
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
      goal: form.goal.trim(),
      tags,
      operationsOwnerId: "",
      therapistId: "",
      packageValue: 0,
      expectedRenewalValue: 0,
      lastVisit: today(),
      adherence: "中",
      intentScore: 60,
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

onMounted(() => {
  if (route.query.action === "new") openNew();
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-light tracking-tight">客户管理</h1>
        <p class="mt-1 text-sm text-muted-foreground leading-relaxed">维护客户档案、阶段、风险与跟进节奏</p>
      </div>
      <Button v-if="canManageCustomers" variant="brand" @click="openNew">
        <Plus class="h-4 w-4" aria-hidden="true" />
        新建客户
      </Button>
    </div>

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard label="客户总数" :value="totalCustomers" tone="brand" hint="当前筛选结果" />
      <MetricCard label="高风险" :value="workspace.highRiskCustomers.length" tone="danger" hint="风险等级 4 及以上" />
      <MetricCard label="待续费" :value="workspace.renewalCustomers.length" tone="warn" hint="处于续费窗口" />
      <MetricCard label="本月新增" :value="newThisMonth" tone="ok" hint="按最近访问估算" />
    </div>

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
          :title="isInitialEmpty ? '还没有真实客户' : '没有匹配的客户'"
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
        <table class="w-full min-w-[720px] text-sm">
          <caption class="sr-only">
            客户列表，单击行进入详情
          </caption>
          <thead class="bg-muted/40 text-left sticky top-0 z-10">
            <tr class="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <th scope="col" class="px-4 py-3.5">客户</th>
              <th scope="col" class="px-4 py-3.5">阶段</th>
              <th scope="col" class="px-4 py-3.5">状态</th>
              <th scope="col" class="px-4 py-3.5">风险</th>
              <th scope="col" class="px-4 py-3.5">标签</th>
              <th scope="col" class="px-4 py-3.5">最近访问</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(c, index) in displayCustomers"
              :key="c.id"
              :style="{ animationDelay: `${index * 50}ms` }"
              class="cursor-pointer border-t border-border transition-all duration-normal hover:bg-muted/30 focus-within:bg-muted/50 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 active:bg-muted/50 active:scale-[0.998] animate-fade-in"
              tabindex="0"
              role="link"
              :aria-label="`查看客户 ${c.name} 的档案`"
              @click="gotoDetail(c.id)"
              @keydown.enter="gotoDetail(c.id)"
              @keydown.space.prevent="gotoDetail(c.id)"
            >
              <td class="px-4 py-3.5 align-top">
                <div class="font-medium text-foreground">{{ c.name }}</div>
                <div class="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {{ c.gender }} · {{ c.age }}岁 · {{ sanitizePhone(c.phone, maskPhone) }}
                </div>
              </td>
              <td class="px-4 py-3.5 align-top">
                <Pill tone="info">{{ c.stage }}</Pill>
              </td>
              <td class="px-4 py-3.5 align-top">
                <Pill :tone="statusTone(c.status) as any">{{ c.status }}</Pill>
              </td>
              <td class="px-4 py-3.5 align-top">
                <Pill :tone="riskTone(c.riskLevel)">{{ riskLabel(c.riskLevel) }}</Pill>
              </td>
              <td class="px-4 py-3.5 align-top">
                <div class="flex flex-wrap gap-1.5">
                  <span
                    v-for="t in c.tags.slice(0, 3)"
                    :key="t"
                    class="rounded-md bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted-foreground/10"
                    >{{ t }}</span
                  >
                  <span v-if="c.tags.length > 3" class="text-[11px] text-muted-foreground self-center"
                    >+{{ c.tags.length - 3 }}</span
                  >
                </div>
              </td>
              <td class="px-4 py-3.5 align-top text-xs text-muted-foreground">{{ formatDate(c.lastVisit) }}</td>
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

    <Sheet v-model:open="drawerOpen" title="新建客户" description="填写客户基本信息">
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label>姓名</Label>
            <Input v-model="form.name" placeholder="客户姓名" />
          </div>
          <div class="space-y-1.5">
            <Label>电话</Label>
            <Input v-model="form.phone" placeholder="手机号" />
          </div>
          <div class="space-y-1.5">
            <Label>性别</Label>
            <Select
              v-model="form.gender"
              :options="[
                { value: '女', label: '女' },
                { value: '男', label: '男' },
              ]"
            />
          </div>
          <div class="space-y-1.5">
            <Label>年龄</Label>
            <Input v-model="form.age" type="number" placeholder="年龄" />
          </div>
          <div class="space-y-1.5">
            <Label>来源</Label>
            <Input v-model="form.source" placeholder="来源渠道" />
          </div>
          <div class="space-y-1.5">
            <Label>风险等级</Label>
            <Select
              v-model="form.riskLevel"
              :options="[
                { value: 1, label: '1 · 稳定' },
                { value: 2, label: '2 · 关注' },
                { value: 3, label: '3 · 中风险' },
                { value: 4, label: '4 · 高风险' },
                { value: 5, label: '5 · 紧急' },
              ]"
            />
          </div>
          <div class="space-y-1.5">
            <Label>阶段</Label>
            <Select v-model="form.stage" :options="stageOptions.map((s) => ({ value: s, label: s }))" />
          </div>
          <div class="space-y-1.5">
            <Label>状态</Label>
            <Select v-model="form.status" :options="statusOptions.map((s) => ({ value: s, label: s }))" />
          </div>
        </div>
        <div class="space-y-1.5">
          <Label>主要症状/问题</Label>
          <Textarea v-model="form.issue" placeholder="描述客户的主要症状或主诉" />
        </div>
        <div class="space-y-1.5">
          <Label>康复目标</Label>
          <Textarea v-model="form.goal" placeholder="客户期望达到的康复目标" />
        </div>
        <div class="space-y-1.5">
          <Label>标签</Label>
          <Input v-model="form.tags" placeholder="用逗号或空格分隔，如：肩颈,白领,久坐" />
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="drawerOpen = false">取消</Button>
          <Button variant="brand" @click="submitNew">创建客户</Button>
        </div>
      </template>
    </Sheet>
  </div>
</template>
