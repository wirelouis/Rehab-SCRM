<script setup lang="ts">
import { computed, reactive, ref, watch, onMounted } from "vue";
import { Trash2, UserPlus } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { usePermissions } from "@/composables/usePermissions";
import { roleMeta, type Role } from "@/lib/seeds";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Select from "@/components/ui/Select.vue";
import Pill from "@/components/common/Pill.vue";
import { cn } from "@/lib/utils";

const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();
const { canManageUsers } = usePermissions();

const accessibleUsers = computed(() =>
  canManageUsers.value ? workspace.users : workspace.users.filter((u) => u.id === auth.user?.id)
);

const selectedId = ref<string>("");
const selected = computed(() => workspace.users.find((u) => u.id === selectedId.value) || null);

onMounted(() => {
  selectedId.value = canManageUsers.value
    ? accessibleUsers.value[0]?.id || ""
    : auth.user?.id || "";
});

// 列表变化后保证选中项仍有效
watch(accessibleUsers, (list) => {
  if (!list.some((u) => u.id === selectedId.value)) {
    selectedId.value = list[0]?.id || "";
  }
});

// 改密码
const pwForm = reactive({ current: "", next: "", confirm: "" });
function resetPwForm() {
  pwForm.current = "";
  pwForm.next = "";
  pwForm.confirm = "";
}
watch(selectedId, resetPwForm);

const requireCurrent = computed(() => !canManageUsers.value && selected.value?.id === auth.user?.id);

function savePassword() {
  if (!selected.value) {
    ui.flash("请先选择账号", "danger");
    return;
  }
  if (pwForm.next !== pwForm.confirm) {
    ui.flash("两次输入的新密码不一致", "danger");
    return;
  }
  const result = workspace.updateUserPassword(selected.value.id, pwForm.next, {
    requireCurrent: requireCurrent.value,
    currentPassword: pwForm.current,
  });
  if (result.ok) {
    ui.flash("密码已更新", "success");
    resetPwForm();
  } else {
    ui.flash(result.error || "更新失败", "danger");
  }
}

// 新增用户
const newForm = reactive({ name: "", account: "", password: "", role: "operations" as Role });
function resetNewForm() {
  newForm.name = "";
  newForm.account = "";
  newForm.password = "";
  newForm.role = "operations";
}
function createUser() {
  const result = workspace.addUser({ ...newForm });
  if (result.ok) {
    ui.flash("系统用户已创建", "success");
    resetNewForm();
    if (result.user) selectedId.value = result.user.id;
  } else {
    ui.flash(result.error || "创建失败", "danger");
  }
}

function deleteUser(userId: string) {
  const result = workspace.removeUser(userId, auth.user?.id || "");
  ui.flash(result.ok ? "系统用户已删除" : result.error || "删除失败", result.ok ? "success" : "danger");
}

const roleSelectOptions = (Object.keys(roleMeta) as Role[]).map((r) => ({
  value: r,
  label: roleMeta[r].label,
}));
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-semibold tracking-tight">用户管理</h1>
      <p class="mt-1 text-xs text-muted-foreground">
        {{ canManageUsers ? "管理全部门店账号、角色与密码" : "查看本人账号信息并修改登录密码" }}
      </p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
      <!-- 成员列表 -->
      <Card class="p-6">
        <div class="mb-4 flex items-center justify-between">
          <h3 class="text-base font-semibold">成员列表</h3>
          <Pill tone="slate">{{ accessibleUsers.length }} 人</Pill>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <button
            v-for="user in accessibleUsers"
            :key="user.id"
            type="button"
            :class="cn(
              'rounded-xl border p-4 text-left transition-colors',
              selectedId === user.id
                ? 'border-brand bg-brand-soft'
                : 'border-border bg-card hover:bg-muted/40'
            )"
            @click="selectedId = user.id"
          >
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="truncate text-sm font-medium">{{ user.name }}</div>
                <div class="mt-0.5 truncate text-xs text-muted-foreground">{{ user.title }}</div>
              </div>
              <Pill :tone="(roleMeta[user.role]?.tone as any) || 'slate'">{{ roleMeta[user.role]?.label }}</Pill>
            </div>
            <div class="mt-3 flex items-center justify-between">
              <span class="text-xs text-muted-foreground">账号：{{ user.account }}</span>
              <span
                v-if="canManageUsers && user.id !== auth.user?.id"
                class="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-[hsl(var(--danger))] hover:bg-[hsl(var(--danger))]/10"
                @click.stop="deleteUser(user.id)"
              >
                <Trash2 class="h-3.5 w-3.5" /> 删除
              </span>
            </div>
          </button>
        </div>
      </Card>

      <!-- 操作面板 -->
      <div class="space-y-6">
        <Card class="p-6">
          <h3 class="text-base font-semibold">更改密码</h3>
          <p class="mt-1 text-xs text-muted-foreground">
            {{ canManageUsers ? "可为任意账号直接设置新密码" : "修改本人密码需先输入当前密码" }}
          </p>
          <div class="mt-4 space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1.5">
                <Label>目标账号</Label>
                <Input :model-value="selected?.account || ''" disabled />
              </div>
              <div class="space-y-1.5">
                <Label>角色</Label>
                <Input :model-value="selected ? roleMeta[selected.role]?.label : ''" disabled />
              </div>
            </div>
            <div v-if="requireCurrent" class="space-y-1.5">
              <Label>当前密码</Label>
              <Input v-model="pwForm.current" type="password" placeholder="请输入当前密码" />
            </div>
            <div class="space-y-1.5">
              <Label>新密码</Label>
              <Input v-model="pwForm.next" type="password" placeholder="至少 6 位" />
            </div>
            <div class="space-y-1.5">
              <Label>确认新密码</Label>
              <Input v-model="pwForm.confirm" type="password" placeholder="请再次输入" />
            </div>
            <div class="flex gap-2 pt-1">
              <Button variant="brand" size="sm" @click="savePassword">保存新密码</Button>
              <Button variant="ghost" size="sm" @click="resetPwForm">清空</Button>
            </div>
          </div>
        </Card>

        <Card v-if="canManageUsers" class="p-6">
          <h3 class="flex items-center gap-2 text-base font-semibold">
            <UserPlus class="h-4 w-4" /> 新增系统用户
          </h3>
          <p class="mt-1 text-xs text-muted-foreground">创建后可直接在登录界面使用该账号</p>
          <div class="mt-4 space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div class="space-y-1.5">
                <Label>姓名</Label>
                <Input v-model="newForm.name" placeholder="请输入姓名" />
              </div>
              <div class="space-y-1.5">
                <Label>账号</Label>
                <Input v-model="newForm.account" placeholder="登录账号" />
              </div>
              <div class="space-y-1.5">
                <Label>密码</Label>
                <Input v-model="newForm.password" type="password" placeholder="至少 6 位" />
              </div>
              <div class="space-y-1.5">
                <Label>角色</Label>
                <Select v-model="newForm.role" :options="roleSelectOptions" />
              </div>
            </div>
            <div class="flex gap-2 pt-1">
              <Button variant="brand" size="sm" @click="createUser">创建用户</Button>
              <Button variant="ghost" size="sm" @click="resetNewForm">清空表单</Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  </div>
</template>
