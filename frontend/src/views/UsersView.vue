<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useRoute } from "vue-router";
import { ChevronLeft, ChevronRight, Key, Search, Trash2, UserPlus } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { createUser, deleteUser, changePassword, type User, type CreateUserRequest } from "@/api/users";
import { roleMeta } from "@/lib/seeds";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Dialog from "@/components/ui/Dialog.vue";
import Pill from "@/components/common/Pill.vue";
import EmptyState from "@/components/common/EmptyState.vue";

const route = useRoute();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();

const users = ref<User[]>([]);
const totalUsers = ref(0);
const currentPage = ref(1);
const pageSize = ref(20);
const searchKeyword = ref("");
const roleFilter = ref("all");
const loading = ref(false);

const totalPages = computed(() => Math.max(1, Math.ceil(totalUsers.value / pageSize.value)));
const pageStart = computed(() => (totalUsers.value === 0 ? 0 : (currentPage.value - 1) * pageSize.value + 1));
const pageEnd = computed(() => Math.min(totalUsers.value, currentPage.value * pageSize.value));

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
      await workspace.loadUsersFromBackend({
        page: currentPage.value,
        pageSize: pageSize.value,
        search: searchKeyword.value.trim(),
        role: roleFilter.value,
      });
      users.value = workspace.data.users;
      totalUsers.value = workspace.remoteLists.users.total;
    } else {
      const keyword = searchKeyword.value.trim().toLowerCase();
      const filtered = (workspace.data.users || []).filter((user) => {
        const matchesKeyword =
          !keyword ||
          user.account.toLowerCase().includes(keyword) ||
          user.name.toLowerCase().includes(keyword) ||
          (user.title || "").toLowerCase().includes(keyword);
        const matchesRole = roleFilter.value === "all" || user.role === roleFilter.value;
        return matchesKeyword && matchesRole;
      });
      totalUsers.value = filtered.length;
      users.value = filtered.slice((currentPage.value - 1) * pageSize.value, currentPage.value * pageSize.value);
    }
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "用户列表加载失败", "danger");
  } finally {
    loading.value = false;
  }
}

async function reloadFirstPage() {
  currentPage.value = 1;
  await loadUsers();
}

async function changePage(nextPage: number) {
  const normalized = Math.min(Math.max(nextPage, 1), totalPages.value);
  if (normalized === currentPage.value) return;
  currentPage.value = normalized;
  await loadUsers();
}

async function changePageSize(event: Event) {
  pageSize.value = Number((event.target as HTMLSelectElement).value);
  currentPage.value = 1;
  await loadUsers();
}

// 创建用户
async function handleCreate() {
  if (!createForm.value.account || !createForm.value.password || !createForm.value.name) {
    ui.flash("请填写必填字段", "danger");
    return;
  }
  if (createForm.value.password.length < 8) {
    ui.flash("密码至少 8 位", "danger");
    return;
  }
  creating.value = true;
  try {
    await createUser(createForm.value);
    ui.flash("用户创建成功", "success");
    showCreateDialog.value = false;
    createForm.value = { account: "", password: "", name: "", title: "", role: "therapist" };
    await reloadFirstPage();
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
    if (users.value.length === 0 && currentPage.value > 1) {
      await changePage(currentPage.value - 1);
    }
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
  if (!newPassword.value || newPassword.value.length < 8) {
    ui.flash("密码至少 8 位", "danger");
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
  if (route.query.action === "new") showCreateDialog.value = true;
  void loadUsers();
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
      <form class="mb-4 grid gap-3 md:grid-cols-[1fr_180px_auto]" @submit.prevent="reloadFirstPage">
        <Input v-model="searchKeyword" placeholder="搜索账号、姓名或职位" />
        <select
          v-model="roleFilter"
          class="h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          @change="reloadFirstPage"
        >
          <option value="all">全部角色</option>
          <option value="owner">{{ roleMeta.owner.label }}</option>
          <option value="operations">{{ roleMeta.operations.label }}</option>
          <option value="therapist">{{ roleMeta.therapist.label }}</option>
        </select>
        <Button type="submit" :disabled="loading">
          <Search class="h-4 w-4" />
          搜索
        </Button>
      </form>

      <div v-if="loading" class="py-12 text-center text-sm text-muted-foreground">加载中...</div>
      <div v-else-if="users.length === 0" class="py-12">
        <EmptyState title="还没有符合条件的用户" description="创建运营或治疗师账号后，团队可以分工处理客户和任务。">
          <Button variant="brand" size="sm" @click="showCreateDialog = true">创建用户</Button>
        </EmptyState>
      </div>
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

      <div
        class="mt-4 flex flex-col gap-3 border-t border-border pt-4 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between"
      >
        <div>显示 {{ pageStart }}-{{ pageEnd }} / 共 {{ totalUsers }} 个用户</div>
        <div class="flex flex-wrap items-center gap-2">
          <select
            :value="pageSize"
            class="h-9 rounded-lg border border-border bg-card px-2 text-sm text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
            @change="changePageSize"
          >
            <option :value="10">10 条/页</option>
            <option :value="20">20 条/页</option>
            <option :value="50">50 条/页</option>
          </select>
          <Button
            variant="ghost"
            size="sm"
            :disabled="currentPage <= 1 || loading"
            @click="changePage(currentPage - 1)"
          >
            <ChevronLeft class="h-3.5 w-3.5" />
            上一页
          </Button>
          <span class="min-w-16 text-center">第 {{ currentPage }} / {{ totalPages }} 页</span>
          <Button
            variant="ghost"
            size="sm"
            :disabled="currentPage >= totalPages || loading"
            @click="changePage(currentPage + 1)"
          >
            下一页
            <ChevronRight class="h-3.5 w-3.5" />
          </Button>
        </div>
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
          <Input v-model="createForm.password" type="password" placeholder="至少 8 位" required />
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
          <Input v-model="newPassword" type="password" placeholder="至少 8 位" required />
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
