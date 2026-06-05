<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import {
  CheckCircle2,
  Circle,
  ClipboardCheck,
  ClipboardList,
  ShieldCheck,
  Store,
  UserPlus,
  Users,
} from "lucide-vue-next";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { listUsers } from "@/api/users";
import * as workspaceApi from "@/api/workspace";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Pill from "@/components/common/Pill.vue";
import { cn } from "@/lib/utils";

const auth = useAuthStore();
const workspace = useWorkspaceStore();
const ui = useUIStore();
const router = useRouter();
const guideTotals = ref({ users: 0, customers: 0, tasks: 0 });
const guideReady = ref(false);

const userCount = computed(() => {
  const ids = new Set(workspace.users.map((user) => user.id));
  if (auth.user?.id) ids.add(auth.user.id);
  return Math.max(ids.size, workspace.remoteLists.users.total || 0, guideTotals.value.users);
});
const customerCount = computed(() =>
  Math.max(workspace.customers.length, workspace.remoteLists.customers.total || 0, guideTotals.value.customers)
);
const taskCount = computed(() =>
  Math.max(workspace.tasks.length, workspace.remoteLists.tasks.total || 0, guideTotals.value.tasks)
);
const hasMeta = computed(() => Boolean(workspace.meta.clinicName.trim() && workspace.sync.workspaceCode.trim()));
const hasTeam = computed(() => userCount.value > 1);
const hasCustomer = computed(() => customerCount.value > 0);
const hasTask = computed(() => taskCount.value > 0);

const permissionReviewed = computed(() => {
  const reviewedAt = workspace.onboarding.permissionsReviewedAt;
  const changedAt = workspace.onboarding.permissionsChangedAt;
  if (!reviewedAt) return false;
  if (!changedAt) return true;
  return new Date(reviewedAt).getTime() >= new Date(changedAt).getTime();
});
const requiredStepsDone = computed(
  () => hasMeta.value && hasTeam.value && permissionReviewed.value && hasCustomer.value && hasTask.value
);
const guideCompleted = computed(() => Boolean(workspace.onboarding.completedAt));

const steps = computed(() => [
  {
    id: "meta",
    title: "确认机构信息",
    description: "填写真实机构名称、门店编码和联系方式，团队登录后会看到同一套门店资料。",
    done: hasMeta.value,
    icon: Store,
    action: hasMeta.value ? "查看机构信息" : "填写机构信息",
    route: { name: "settings", query: { section: "meta" } },
  },
  {
    id: "team",
    title: "创建团队账号",
    description: "为运营或治疗师创建独立账号，避免多人共用管理员账号处理客户和任务。",
    done: hasTeam.value,
    icon: Users,
    action: hasTeam.value ? "查看团队账号" : "创建团队账号",
    route: { name: "users", query: { action: "new" } },
  },
  {
    id: "permission",
    title: "确认角色权限",
    description: "按门店实际分工检查老板/管理员、运营人员、治疗师分别能访问和操作哪些内容。",
    done: permissionReviewed.value,
    icon: ShieldCheck,
    action: permissionReviewed.value ? "查看权限矩阵" : "去确认权限",
    route: { name: "settings", query: { section: "permissions", guide: "1" } },
  },
  {
    id: "customer",
    title: "创建第一个客户",
    description: "建立真实客户档案，后续才能围绕客户记录跟进、安排任务和追踪风险。",
    done: hasCustomer.value,
    icon: UserPlus,
    action: hasCustomer.value ? "查看客户列表" : "新建客户",
    route: { name: "customers", query: { action: "new" } },
  },
  {
    id: "task",
    title: hasTask.value ? "已创建任务" : "创建第一条任务",
    description: "为真实客户安排一次客户跟进、客户回访或治疗记录复盘，确认团队能正常协作。",
    done: hasTask.value,
    icon: ClipboardList,
    action: hasTask.value ? "查看任务中心" : "新建任务",
    route: { name: "tasks", query: { action: "new" } },
  },
  {
    id: "complete",
    title: "完成基础配置",
    description: requiredStepsDone.value
      ? "前面的配置已经准备好，确认后工作台将收起这份引导。"
      : "先完成前面的配置动作，再回到这里确认。",
    done: guideCompleted.value,
    icon: ClipboardCheck,
    action: requiredStepsDone.value ? "完成基础配置" : "等待前置步骤",
  },
]);

const doneCount = computed(() => steps.value.filter((step) => step.done).length);
const shouldShow = computed(() => auth.role === "owner" && guideReady.value && !guideCompleted.value);

async function handleStep(step: (typeof steps.value)[number]) {
  if (step.id === "complete") {
    if (!requiredStepsDone.value) {
      ui.flash("请先完成机构信息、团队账号、角色权限、客户和任务配置。", "danger");
      return;
    }
    if (!guideCompleted.value) {
      try {
        await workspace.markOnboardingCompleted();
        ui.flash("基础配置已完成，配置引导已收起", "success");
      } catch (err) {
        ui.flash(err instanceof Error ? err.message : "基础配置确认失败", "danger");
      }
      return;
    }
    await router.push({ name: "settings", query: { section: "permissions", guide: "1" } });
    return;
  }
  if (step.route) await router.push(step.route);
}

async function loadGuideState() {
  if (!workspace.sync.backendConnected || auth.role !== "owner") return;
  try {
    const [users, customers, tasks, onboarding] = await Promise.all([
      listUsers({ page: 1, pageSize: 1 }),
      workspaceApi.listCustomers({ page: 1, pageSize: 1 }),
      workspaceApi.listTasks({ page: 1, pageSize: 1 }),
      workspaceApi.getOnboarding(),
    ]);
    workspace.data.onboarding = { ...workspace.data.onboarding, ...onboarding };
    guideTotals.value = {
      users: users.total,
      customers: customers.total,
      tasks: tasks.total,
    };
  } catch {
    // 不打断工作台渲染；本地数据仍会参与判定。
  }
}

onMounted(async () => {
  await loadGuideState();
  guideReady.value = true;
});
</script>

<template>
  <Card v-if="shouldShow" class="p-0">
    <div class="border-b border-border px-5 py-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div class="flex items-center gap-2">
            <h2 class="text-base font-medium">基础配置向导</h2>
            <Pill :tone="guideCompleted ? 'ok' : 'info'">{{ doneCount }}/{{ steps.length }}</Pill>
          </div>
          <p class="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
            按顺序完成这些动作后，门店就具备日常使用的基础闭环。完成后这份引导会从工作台收起。
          </p>
        </div>
        <Button variant="outline" size="sm" @click="router.push({ name: 'settings', query: { section: 'meta' } })">
          回看配置
        </Button>
      </div>
    </div>

    <div class="divide-y divide-border">
      <div
        v-for="(step, index) in steps"
        :key="step.id"
        :class="cn('grid gap-3 px-5 py-4 md:grid-cols-[36px_1fr_auto]', !step.done && 'bg-muted/10')"
      >
        <div class="flex md:block">
          <div
            :class="
              cn(
                'flex h-9 w-9 items-center justify-center rounded-lg border',
                step.done ? 'border-[hsl(var(--ok))]/30 bg-[hsl(var(--ok))]/10' : 'border-border bg-background'
              )
            "
          >
            <component
              :is="step.done ? CheckCircle2 : step.icon"
              :class="cn('h-4 w-4', step.done ? 'text-[hsl(var(--ok))]' : 'text-muted-foreground')"
              aria-hidden="true"
            />
          </div>
        </div>

        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs text-muted-foreground">步骤 {{ index + 1 }}</span>
            <h3 class="text-sm font-medium">{{ step.title }}</h3>
            <Circle v-if="!step.done" class="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </div>
          <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ step.description }}</p>
        </div>

        <div class="flex items-center md:justify-end">
          <Button
            :variant="step.done ? 'ghost' : step.id === 'complete' && requiredStepsDone ? 'brand' : 'outline'"
            size="sm"
            :disabled="step.id === 'complete' && !requiredStepsDone"
            @click="handleStep(step)"
          >
            {{ step.action }}
          </Button>
        </div>
      </div>
    </div>
  </Card>
</template>
