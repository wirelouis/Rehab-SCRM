<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import { CheckCircle2, Circle, ClipboardList, ShieldCheck, Store, UserPlus, Users } from "lucide-vue-next";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Pill from "@/components/common/Pill.vue";

const auth = useAuthStore();
const workspace = useWorkspaceStore();
const router = useRouter();

const userCount = computed(() => {
  const ids = new Set(workspace.users.map((user) => user.id));
  if (auth.user?.id) ids.add(auth.user.id);
  return Math.max(ids.size, workspace.remoteLists.users.total || 0);
});
const customerCount = computed(() => Math.max(workspace.customers.length, workspace.remoteLists.customers.total || 0));
const taskCount = computed(() => Math.max(workspace.tasks.length, workspace.remoteLists.tasks.total || 0));
const hasMeta = computed(() => Boolean(workspace.meta.clinicName.trim() && workspace.sync.workspaceCode.trim()));
const hasTeam = computed(() => userCount.value > 1);
const hasCustomer = computed(() => customerCount.value > 0);
const hasTask = computed(() => taskCount.value > 0);

const steps = computed(() => [
  {
    id: "meta",
    title: "确认机构信息",
    description: hasMeta.value ? workspace.meta.clinicName : "补齐门店名称、门店编码和基础联系信息。",
    done: hasMeta.value,
    icon: Store,
    action: "去设置",
    route: { name: "settings" },
  },
  {
    id: "team",
    title: "创建团队账号",
    description: hasTeam.value
      ? `当前可见 ${userCount.value} 个账号`
      : "至少创建 1 个运营或治疗师账号，避免共用老板账号。",
    done: hasTeam.value,
    icon: Users,
    action: "创建用户",
    route: { name: "users", query: { action: "new" } },
  },
  {
    id: "permission",
    title: "确认角色权限",
    description: "检查老板、运营、治疗师各自能访问的页面和操作。",
    done: hasTeam.value,
    icon: ShieldCheck,
    action: "检查权限",
    route: { name: "settings" },
  },
  {
    id: "customer",
    title: "创建第一个客户",
    description: hasCustomer.value ? `已建立 ${customerCount.value} 位客户` : "用真实客户资料开始客户生命周期管理。",
    done: hasCustomer.value,
    icon: UserPlus,
    action: "新建客户",
    route: { name: "customers", query: { action: "new" } },
  },
  {
    id: "task",
    title: "创建第一条任务",
    description: hasTask.value ? `已有 ${taskCount.value} 条任务` : "为真实客户安排一次跟进、回访或治疗复盘。",
    done: hasTask.value,
    icon: ClipboardList,
    action: "新建任务",
    route: { name: "tasks", query: { action: "new" } },
  },
]);

const doneCount = computed(() => steps.value.filter((step) => step.done).length);
const shouldShow = computed(() => auth.role === "owner" && doneCount.value < steps.value.length);

onMounted(() => {
  if (!workspace.sync.backendConnected || auth.role !== "owner") return;
  void workspace.loadUsersFromBackend({ page: 1, pageSize: 5 });
});
</script>

<template>
  <Card v-if="shouldShow" class="p-5">
    <div class="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
      <div>
        <div class="flex items-center gap-2">
          <h2 class="text-base font-medium">首次上线清单</h2>
          <Pill :tone="doneCount === steps.length ? 'ok' : 'info'">{{ doneCount }}/{{ steps.length }}</Pill>
        </div>
        <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
          按顺序完成这些动作后，门店就具备真实协作的最小闭环。
        </p>
      </div>
      <Button variant="outline" size="sm" @click="router.push({ name: 'settings' })">打开设置</Button>
    </div>

    <div class="mt-4 grid gap-3 lg:grid-cols-5">
      <div
        v-for="step in steps"
        :key="step.id"
        class="flex min-h-[154px] flex-col rounded-lg border border-border bg-muted/20 p-3"
      >
        <div class="flex items-start justify-between gap-2">
          <component :is="step.icon" class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <CheckCircle2 v-if="step.done" class="h-4 w-4 text-[hsl(var(--ok))]" aria-hidden="true" />
          <Circle v-else class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        </div>
        <div class="mt-3 min-h-16">
          <p class="text-sm font-medium">{{ step.title }}</p>
          <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ step.description }}</p>
        </div>
        <Button
          class="mt-auto w-full"
          :variant="step.done ? 'ghost' : 'outline'"
          size="sm"
          @click="router.push(step.route)"
        >
          {{ step.done ? "查看" : step.action }}
        </Button>
      </div>
    </div>
  </Card>
</template>
