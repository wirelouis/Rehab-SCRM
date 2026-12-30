<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useRoute } from "vue-router";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Key,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
} from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { createUser, deleteUser, changePassword, type User, type CreateUserRequest } from "@/api/users";
import { roleDescriptions, roleMeta, type Role } from "@/lib/seeds";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Dialog from "@/components/ui/Dialog.vue";
import Sheet from "@/components/ui/Sheet.vue";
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
const passwordMinLength = 8;
const roleKeys: Role[] = ["operations", "therapist", "owner"];

const totalPages = computed(() => Math.max(1, Math.ceil(totalUsers.value / pageSize.value)));
const pageStart = computed(() => (totalUsers.value === 0 ? 0 : (currentPage.value - 1) * pageSize.value + 1));
const pageEnd = computed(() => Math.min(totalUsers.value, currentPage.value * pageSize.value));

// 创建用户
const createSheetOpen = ref(false);
const createForm = ref<CreateUserRequest>({
  account: "",
  password: "",
  name: "",
  title: "",
  role: "therapist",
});
const creating = ref(false);
const generatedPassword = ref("");

function resetCreateForm() {
  createForm.value = { account: "", password: "", name: "", title: "", role: "therapist" };
  generatedPassword.value = "";
}

function openCreateSheet() {
  createSheetOpen.value = true;
}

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

function randomIndex(max: number) {
  const cryptoApi = window.crypto;
  if (cryptoApi?.getRandomValues) {
    const buffer = new Uint32Array(1);
    cryptoApi.getRandomValues(buffer);
    return buffer[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function generateTemporaryPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let password = "";
  for (let index = 0; index < 12; index += 1) {
    password += chars[randomIndex(chars.length)];
  }
  createForm.value.password = password;
  generatedPassword.value = password;
  ui.flash("已生成 12 位临时密码，请创建后安全告知员工", "success");
}

async function copyCurrentPassword() {
  const password = createForm.value.password;
  if (!password) {
    ui.flash("请先生成或填写临时密码", "danger");
    return;
  }
  try {
    await navigator.clipboard.writeText(password);
    ui.flash("临时密码已复制", "success");
  } catch {
    ui.flash("复制失败，请手动选中密码复制", "danger");
  }
}

// 创建用户
async function handleCreate() {
  if (!createForm.value.account || !createForm.value.password || !createForm.value.name) {
    ui.flash("请填写必填字段", "danger");
    return;
  }
  if (createForm.value.password.length < passwordMinLength) {
    ui.flash(`密码至少 ${passwordMinLength} 位`, "danger");
    return;
  }
  creating.value = true;
  try {
    const usedGeneratedPassword = generatedPassword.value && generatedPassword.value === createForm.value.password;
    if (workspace.sync.backendConnected) {
      await createUser({ ...createForm.value, title: createForm.value.title?.trim() || "" });
    } else {
      const result = workspace.addUser({
        account: createForm.value.account,
        password: createForm.value.password,
        name: createForm.value.name,
        title: createForm.value.title,
        role: createForm.value.role,
      });
      if (!result.ok) throw new Error(result.error || "创建失败");
    }
    ui.flash(
      usedGeneratedPassword
        ? "用户创建成功，请将临时密码安全告知员工，并提醒对方首次登录后修改。"
        : "用户创建成功，请安全告知员工登录密码，并提醒对方首次登录后修改。",
      "success"
    );
    createSheetOpen.value = false;
    resetCreateForm();
    await reloadFirstPage();
    await workspace.loadOverviewFromBackend();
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
    await workspace.loadOverviewFromBackend();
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
  if (!newPassword.value || newPassword.value.length < passwordMinLength) {
    ui.flash(`密码至少 ${passwordMinLength} 位`, "danger");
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
  if (route.query.action === "new") openCreateSheet();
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
      <Button variant="brand" @click="openCreateSheet">
        <UserPlus class="h-4 w-4" />
        创建用户
      </Button>
    </div>

    <!-- 用户列表 -->
    <Card class="p-4 sm:p-6">
      <form class="mb-4 grid gap-3 md:grid-cols-[1fr_180px_auto]" @submit.prevent="reloadFirstPage">
        <Input v-model="searchKeyword" placeholder="搜索账号、姓名或岗位称呼" />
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
        <Button variant="outline" type="submit" :disabled="loading">
          <Search class="h-4 w-4" />
          搜索
        </Button>
      </form>

      <div v-if="loading" class="py-12 text-center text-sm text-muted-foreground">加载中...</div>
      <div v-else-if="users.length === 0" class="py-12">
        <EmptyState title="还没有符合条件的用户" description="创建运营或治疗师账号后，团队可以分工处理客户和任务。">
          <Button variant="brand" size="sm" @click="openCreateSheet">创建用户</Button>
        </EmptyState>
      </div>
      <div v-else class="overflow-x-auto">
        <table class="responsive-list w-full">
          <thead>
            <tr class="border-b border-border text-left text-sm font-medium text-muted-foreground">
              <th class="pb-3">账号</th>
              <th class="pb-3">姓名</th>
              <th class="pb-3">岗位/称呼</th>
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
              <td data-field="账号" class="py-3 font-mono text-sm">{{ user.account }}</td>
              <td data-field="姓名" class="py-3">{{ user.name }}</td>
              <td data-field="岗位" class="py-3 text-sm text-muted-foreground">{{ user.title || "-" }}</td>
              <td data-field="角色" class="py-3">
                <Pill :tone="roleTone(user.role)">{{ roleMeta[user.role]?.label }}</Pill>
              </td>
              <td data-field="" class="py-3 text-right">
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
        <div class="flex flex-wrap items-center gap-2 max-sm:justify-between max-sm:[&>button]:px-1">
          <select
            :value="pageSize"
            class="h-9 max-sm:w-full rounded-lg border border-border bg-card px-2 text-sm text-foreground transition-colors focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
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

    <!-- 创建用户抽屉 -->
    <Sheet
      v-model:open="createSheetOpen"
      title="创建用户"
      description="为员工创建独立登录账号，并按实际分工选择角色"
      :close-on-escape="!creating"
    >
      <form id="create-user-form" class="space-y-4" @submit.prevent="handleCreate">
        <div class="space-y-1.5">
          <Label required>账号</Label>
          <Input v-model="createForm.account" placeholder="用户登录账号" required />
          <p class="text-xs text-muted-foreground">用于登录系统，建议使用姓名拼音或机构内部工号。</p>
        </div>
        <div class="space-y-1.5">
          <Label required>密码</Label>
          <div class="flex gap-2">
            <Input
              v-model="createForm.password"
              class="flex-1"
              type="text"
              :placeholder="`至少 ${passwordMinLength} 位`"
              required
            />
            <Button type="button" variant="outline" size="sm" @click="generateTemporaryPassword">
              <RefreshCw class="h-3.5 w-3.5" />
              生成
            </Button>
            <Button type="button" variant="ghost" size="icon" aria-label="复制临时密码" @click="copyCurrentPassword">
              <Copy class="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <p class="text-xs leading-relaxed text-muted-foreground">
            系统要求至少
            {{ passwordMinLength }} 位，避免使用手机号、生日等容易猜到的密码。建议生成临时密码，创建后再安全告知员工。
          </p>
        </div>
        <div class="space-y-1.5">
          <Label required>姓名</Label>
          <Input v-model="createForm.name" placeholder="真实姓名" required />
        </div>
        <div class="space-y-1.5">
          <Label>岗位备注</Label>
          <Input v-model="createForm.title" placeholder="如：前台、治疗师、院长助理（选填）" />
          <p class="text-xs text-muted-foreground">只用于团队识别，不决定系统权限；权限由下面的角色决定。</p>
        </div>
        <div class="space-y-1.5">
          <Label required>角色</Label>
          <p class="text-xs text-muted-foreground">角色决定这个账号在系统里能看什么、能改什么。</p>
          <div class="grid gap-2">
            <button
              v-for="role in roleKeys"
              :key="role"
              type="button"
              :class="
                [
                  'rounded-lg border p-3 text-left transition-colors',
                  createForm.role === role
                    ? 'border-brand bg-brand-soft text-foreground'
                    : 'border-border bg-card hover:bg-muted/40',
                ].join(' ')
              "
              @click="createForm.role = role"
            >
              <div class="flex items-center justify-between gap-3">
                <span class="text-sm font-medium">{{ roleMeta[role].label }}</span>
                <CheckCircle2 v-if="createForm.role === role" class="h-4 w-4 text-brand" aria-hidden="true" />
              </div>
              <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{{ roleDescriptions[role].summary }}</p>
              <p class="mt-1 text-[11px] leading-relaxed text-muted-foreground">{{ roleDescriptions[role].scope }}</p>
            </button>
          </div>
        </div>
      </form>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button type="button" variant="ghost" :disabled="creating" @click="createSheetOpen = false">取消</Button>
          <Button type="submit" form="create-user-form" variant="brand" :loading="creating">
            {{ creating ? "创建中..." : "创建用户" }}
          </Button>
        </div>
      </template>
    </Sheet>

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
