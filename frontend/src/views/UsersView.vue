<script setup lang="ts">
import { ref, onMounted } from "vue";
import { UserPlus, Trash2, Key } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { listUsers, createUser, deleteUser, changePassword, type User, type CreateUserRequest } from "@/api/users";
import { roleMeta } from "@/lib/seeds";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Dialog from "@/components/ui/Dialog.vue";
import Pill from "@/components/common/Pill.vue";

const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();

const users = ref<User[]>([]);
const loading = ref(false);

// 创建用户
const showCreateDialog = ref(false);
const createForm = ref<CreateUserRequest>({
  account: "",
  password: "",
  name: "",
  title: "",
  role: "therapist",
});
const creating = ref(false);

// 删除用户
const showDeleteDialog = ref(false);
const deletingUser = ref<User | null>(null);
const deleting = ref(false);

// 修改密码
const showPasswordDialog = ref(false);
const changingPasswordUser = ref<User | null>(null);
const newPassword = ref("");
const confirmPassword = ref("");
const changingPassword = ref(false);

// 加载用户列表
async function loadUsers() {
  loading.value = true;
  try {
    if (workspace.sync.backendConnected) {
      const result = await listUsers({ page: 1, pageSize: 100 });
      users.value = result.items;
      workspace.data.users = result.items;
    } else {
      users.value = workspace.data.users || [];
    }
  } catch (err) {
    users.value = workspace.data.users || [];
    ui.flash(err instanceof Error ? err.message : "用户列表加载失败", "danger");
  } finally {
    loading.value = false;
  }
}

// 创建用户
async function handleCreate() {
  if (!createForm.value.account || !createForm.value.password || !createForm.value.name) {
    ui.flash("请填写必填字段", "danger");
    return;
  }
  creating.value = true;
  try {
    await createUser(createForm.value);
    ui.flash("用户创建成功", "success");
    showCreateDialog.value = false;
    createForm.value = { account: "", password: "", name: "", title: "", role: "therapist" };
    await loadUsers();
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "创建失败", "danger");
  } finally {
    creating.value = false;
  }
}

// 删除用户
function confirmDelete(user: User) {
  if (user.id === auth.user?.id) {
    ui.flash("不能删除自己", "danger");
    return;
  }
  deletingUser.value = user;
  showDeleteDialog.value = true;
}

async function handleDelete() {
  if (!deletingUser.value) return;
  deleting.value = true;
  try {
    await deleteUser(deletingUser.value.id);
    ui.flash("用户已删除", "success");
    showDeleteDialog.value = false;
    deletingUser.value = null;
    await loadUsers();
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "删除失败", "danger");
  } finally {
    deleting.value = false;
  }
}

// 角色色调映射
function roleTone(role: string): "danger" | "violet" | "slate" {
  const toneMap: Record<string, "danger" | "violet" | "slate"> = {
    owner: "danger",
    operations: "violet",
    therapist: "slate",
  };
  return toneMap[role] || "slate";
}

// 修改密码
function openPasswordDialog(user: User) {
  changingPasswordUser.value = user;
  newPassword.value = "";
  confirmPassword.value = "";
  showPasswordDialog.value = true;
}

async function handleChangePassword() {
  if (!changingPasswordUser.value) return;
  if (!newPassword.value || newPassword.value.length < 6) {
    ui.flash("密码至少 6 位", "danger");
    return;
  }
  if (newPassword.value !== confirmPassword.value) {
    ui.flash("两次密码不一致", "danger");
    return;
  }
  changingPassword.value = true;
  try {
    await changePassword(changingPasswordUser.value.id, newPassword.value);
    ui.flash("密码修改成功", "success");
    showPasswordDialog.value = false;
    changingPasswordUser.value = null;
    newPassword.value = "";
    confirmPassword.value = "";
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "修改失败", "danger");
  } finally {
    changingPassword.value = false;
  }
}

onMounted(() => {
  loadUsers();
});
</script>

<template>
  <div class="space-y-6">
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-light tracking-tight">用户管理</h1>
        <p class="mt-1 text-sm text-muted-foreground">管理系统用户账号、角色和权限</p>
      </div>
      <Button @click="showCreateDialog = true">
        <UserPlus class="h-4 w-4" />
        创建用户
      </Button>
    </div>

    <!-- 用户列表 -->
    <Card class="p-6">
      <div v-if="loading" class="py-12 text-center text-sm text-muted-foreground">加载中...</div>
      <div v-else-if="users.length === 0" class="py-12 text-center text-sm text-muted-foreground">暂无用户</div>
      <div v-else class="overflow-x-auto">
        <table class="w-full">
          <thead>
            <tr class="border-b border-border text-left text-sm font-medium text-muted-foreground">
              <th class="pb-3">账号</th>
              <th class="pb-3">姓名</th>
              <th class="pb-3">职位</th>
              <th class="pb-3">角色</th>
              <th class="pb-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="user in users"
              :key="user.id"
              class="border-b border-border last:border-0 hover:bg-muted/30 transition-colors duration-normal"
            >
              <td class="py-3 font-mono text-sm">{{ user.account }}</td>
              <td class="py-3">{{ user.name }}</td>
              <td class="py-3 text-sm text-muted-foreground">{{ user.title || "-" }}</td>
              <td class="py-3">
                <Pill :tone="roleTone(user.role)">{{ roleMeta[user.role]?.label }}</Pill>
              </td>
              <td class="py-3 text-right">
                <div class="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" @click="openPasswordDialog(user)">
                    <Key class="h-3.5 w-3.5" />
                    修改密码
                  </Button>
                  <Button variant="ghost" size="sm" :disabled="user.id === auth.user?.id" @click="confirmDelete(user)">
                    <Trash2 class="h-3.5 w-3.5" />
                    删除
                  </Button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>

    <!-- 创建用户对话框 -->
    <Dialog v-model:open="showCreateDialog" title="创建用户">
      <form @submit.prevent="handleCreate" class="space-y-4">
        <div>
          <Label required>账号</Label>
          <Input v-model="createForm.account" placeholder="用户登录账号" required />
        </div>
        <div>
          <Label required>密码</Label>
          <Input v-model="createForm.password" type="password" placeholder="至少 6 位" required />
        </div>
        <div>
          <Label required>姓名</Label>
          <Input v-model="createForm.name" placeholder="真实姓名" required />
        </div>
        <div>
          <Label>职位</Label>
          <Input v-model="createForm.title" placeholder="职位名称（选填）" />
        </div>
        <div>
          <Label required>角色</Label>
          <select
            v-model="createForm.role"
            class="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          >
            <option value="owner">{{ roleMeta.owner.label }}</option>
            <option value="operations">{{ roleMeta.operations.label }}</option>
            <option value="therapist">{{ roleMeta.therapist.label }}</option>
          </select>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" @click="showCreateDialog = false">取消</Button>
          <Button type="submit" :disabled="creating">{{ creating ? "创建中..." : "创建" }}</Button>
        </div>
      </form>
    </Dialog>

    <!-- 删除确认对话框 -->
    <Dialog v-model:open="showDeleteDialog" title="删除用户">
      <p class="text-sm text-muted-foreground">
        确定要删除用户 <strong class="text-foreground">{{ deletingUser?.name }}</strong> ({{ deletingUser?.account }})
        吗？此操作不可撤销。
      </p>
      <div class="mt-6 flex justify-end gap-2">
        <Button variant="ghost" @click="showDeleteDialog = false">取消</Button>
        <Button variant="destructive" :disabled="deleting" @click="handleDelete">
          {{ deleting ? "删除中..." : "确认删除" }}
        </Button>
      </div>
    </Dialog>

    <!-- 修改密码对话框 -->
    <Dialog v-model:open="showPasswordDialog" title="修改密码">
      <form @submit.prevent="handleChangePassword" class="space-y-4">
        <p class="text-sm text-muted-foreground">
          正在为用户 <strong class="text-foreground">{{ changingPasswordUser?.name }}</strong> 修改密码
        </p>
        <div>
          <Label required>新密码</Label>
          <Input v-model="newPassword" type="password" placeholder="至少 6 位" required />
        </div>
        <div>
          <Label required>确认密码</Label>
          <Input v-model="confirmPassword" type="password" placeholder="再次输入新密码" required />
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" @click="showPasswordDialog = false">取消</Button>
          <Button type="submit" :disabled="changingPassword">
            {{ changingPassword ? "修改中..." : "确认修改" }}
          </Button>
        </div>
      </form>
    </Dialog>
  </div>
</template>
