<script setup lang="ts">
import { computed, ref } from "vue";
import { RotateCcw, Plug, Download, Upload, AlertTriangle } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { usePermissions } from "@/composables/usePermissions";
import { permissionCatalog, roleMeta, type Role } from "@/lib/seeds";
import { formatDateTime, today } from "@/composables/useDates";
import { testConnection } from "@/api/ai";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Switch from "@/components/ui/Switch.vue";
import Checkbox from "@/components/ui/Checkbox.vue";
import Pill from "@/components/common/Pill.vue";
import { cn } from "@/lib/utils";

const workspace = useWorkspaceStore();
const ui = useUIStore();
const { canManagePermissions, canManageAi, canManageSync, isOwner } = usePermissions();

// --- 权限编辑器
const selectedRole = ref<Role>("owner");
const roleKeys = Object.keys(roleMeta) as Role[];
const enabledCount = computed(() => (workspace.permissions[selectedRole.value] || []).length);

function toggle(permId: string) {
  if (!canManagePermissions.value) return;
  workspace.toggleRolePermission(selectedRole.value, permId);
}
function resetRole() {
  workspace.resetRolePermissions(selectedRole.value);
  ui.flash(`已恢复${roleMeta[selectedRole.value].label}默认权限`, "success");
}

// --- AI
const aiTesting = ref(false);
const aiSaving = ref(false);
const metaSaving = ref(false);

async function saveAi() {
  aiSaving.value = true;
  try {
    const ok = await workspace.saveAiToBackend();
    ui.flash(ok ? "AI 配置已保存" : "后端未连接", ok ? "success" : "danger");
    return ok;
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "AI 配置保存失败", "danger");
    return false;
  } finally {
    aiSaving.value = false;
  }
}

async function testAi() {
  aiTesting.value = true;
  try {
    const saved = await workspace.saveAiToBackend();
    if (!saved) {
      ui.flash("后端未连接，无法测试 AI", "danger");
      return;
    }
    const result = await testConnection({
      enabled: workspace.data.ai.enabled,
      baseUrl: workspace.data.ai.baseUrl,
      model: workspace.data.ai.model,
      apiKey: workspace.data.ai.apiKey,
      temperature: workspace.data.ai.temperature,
    });
    ui.flash(result.message, result.ok ? "success" : "danger");
    if (result.ok) workspace.markAiChecked();
  } finally {
    aiTesting.value = false;
  }
}

async function saveMeta() {
  metaSaving.value = true;
  try {
    const ok = await workspace.saveMetaToBackend();
    ui.flash(ok ? "门店信息已保存" : "后端未连接", ok ? "success" : "danger");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "门店信息保存失败", "danger");
  } finally {
    metaSaving.value = false;
  }
}

// --- 同步
const syncBusy = ref<"" | "health" | "pull" | "push">("");
async function pull() {
  syncBusy.value = "pull";
  try {
    const ok = await workspace.pullFromBackend();
    ui.flash(ok ? "已从后端拉取最新数据" : "尚未配置后端地址", ok ? "success" : "danger");
  } catch {
    ui.flash("拉取失败，请检查后端状态", "danger");
  } finally {
    syncBusy.value = "";
  }
}
async function push() {
  syncBusy.value = "push";
  try {
    const ok = await workspace.pushToBackend();
    ui.flash(ok ? "已推送到后端" : "尚未配置后端地址", ok ? "success" : "danger");
  } catch {
    ui.flash("推送失败，请检查后端状态", "danger");
  } finally {
    syncBusy.value = "";
  }
}

// --- 数据管理
function exportJson() {
  const blob = new Blob([workspace.exportSnapshot()], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "rehab-scrm-workspace-" + today() + ".json";
  link.click();
  URL.revokeObjectURL(url);
  ui.flash("工作区数据已导出", "success");
}

function importJson(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const result = workspace.importSnapshot(String(e.target?.result || ""));
    ui.flash(result.ok ? "工作区数据已导入" : result.error || "导入失败", result.ok ? "success" : "danger");
  };
  reader.readAsText(file, "utf-8");
  input.value = "";
}

function resetData() {
  if (!window.confirm("确定恢复初始化数据？当前未推送的本地改动将丢失。")) return;
  workspace.resetToSeed();
  ui.flash("已恢复初始化数据", "success");
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-light tracking-tight">系统设置</h1>
      <p class="mt-1 text-xs text-muted-foreground">角色权限、AI 接入、门店同步与数据管理</p>
    </div>

    <!-- 角色权限 -->
    <Card class="p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-base font-medium">角色权限</h3>
          <p class="mt-1 text-xs text-muted-foreground">
            {{ canManagePermissions ? "选择角色后勾选权限，修改即时生效" : "仅老板账号可编辑权限，当前为只读" }}
          </p>
        </div>
        <Pill :tone="canManagePermissions ? 'ok' : 'slate'">
          {{ canManagePermissions ? "可编辑" : "只读" }}
        </Pill>
      </div>

      <div class="mt-4 flex flex-wrap gap-2">
        <button
          v-for="role in roleKeys"
          :key="role"
          type="button"
          :class="
            cn(
              'rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
              selectedRole === role
                ? 'border-brand bg-brand-soft text-brand'
                : 'border-border bg-card text-muted-foreground hover:bg-muted'
            )
          "
          @click="selectedRole = role"
        >
          {{ roleMeta[role].label }}
        </button>
      </div>

      <div class="mt-4 rounded-xl border border-border bg-muted/20 p-4">
        <div class="mb-3 flex items-center justify-between">
          <div class="text-sm">
            <span class="font-medium">{{ roleMeta[selectedRole].label }}</span>
            <span class="ml-2 text-xs text-muted-foreground">已启用 {{ enabledCount }} 项</span>
          </div>
          <Button variant="ghost" size="sm" :disabled="!canManagePermissions" @click="resetRole">
            <RotateCcw class="h-3.5 w-3.5" /> 恢复默认
          </Button>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="group in permissionCatalog" :key="group.id" class="rounded-lg border border-border bg-card p-3">
            <div class="mb-2 flex items-center justify-between">
              <span class="text-xs font-medium">{{ group.label }}</span>
              <span class="text-[11px] text-muted-foreground">
                {{ group.items.filter((i) => workspace.roleHasPermission(selectedRole, i.id)).length }}/{{
                  group.items.length
                }}
              </span>
            </div>
            <div class="space-y-2">
              <label
                v-for="item in group.items"
                :key="item.id"
                :class="cn('flex items-center gap-2 text-xs', !canManagePermissions && 'opacity-70')"
              >
                <Checkbox
                  :model-value="workspace.roleHasPermission(selectedRole, item.id)"
                  :disabled="!canManagePermissions"
                  @update:model-value="toggle(item.id)"
                />
                <span>{{ item.label }}</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </Card>

    <!-- AI 接入 -->
    <Card class="p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-base font-medium">AI 接入</h3>
          <p class="mt-1 text-xs text-muted-foreground">配置 OpenAI 兼容接口，供客户档案生成内容</p>
        </div>
        <Pill :tone="workspace.data.ai.enabled ? 'ok' : 'slate'">
          {{ workspace.data.ai.enabled ? "已启用" : "未启用" }}
        </Pill>
      </div>

      <fieldset :disabled="!canManageAi" class="mt-4 space-y-4">
        <div class="grid gap-3 sm:grid-cols-2">
          <div class="space-y-1.5">
            <Label>Base URL</Label>
            <Input v-model="workspace.data.ai.baseUrl" placeholder="https://api.openai.com/v1" />
          </div>
          <div class="space-y-1.5">
            <Label>模型名称</Label>
            <Input v-model="workspace.data.ai.model" placeholder="例如 gpt-4.1-mini" />
          </div>
          <div class="space-y-1.5">
            <Label>API Key</Label>
            <Input v-model="workspace.data.ai.apiKey" type="password" placeholder="sk-..." />
          </div>
          <div class="space-y-1.5">
            <Label>温度（0-1）</Label>
            <Input v-model="workspace.data.ai.temperature" type="number" min="0" max="1" step="0.1" />
          </div>
        </div>
        <div class="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label class="flex items-center gap-2 text-sm">
            <Switch v-model="workspace.data.ai.enabled" :disabled="!canManageAi" />
            启用 AI 能力
          </label>
          <div class="flex items-center gap-3">
            <span class="text-xs text-muted-foreground"
              >最近检测：{{ formatDateTime(workspace.data.ai.lastCheckedAt) }}</span
            >
            <Button variant="outline" size="sm" :disabled="aiSaving || !canManageAi" @click="saveAi">
              {{ aiSaving ? "保存中..." : "保存配置" }}
            </Button>
            <Button variant="brand" size="sm" :disabled="aiTesting || !canManageAi" @click="testAi">
              <Plug class="h-3.5 w-3.5" /> {{ aiTesting ? "检测中..." : "测试连接" }}
            </Button>
          </div>
        </div>
      </fieldset>
      <p v-if="!canManageAi" class="mt-3 text-xs text-muted-foreground">当前账号无权修改 AI 配置。</p>
    </Card>

    <!-- 门店与同步 -->
    <Card v-if="canManageSync" class="p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-base font-medium">门店与同步</h3>
          <p class="mt-1 text-xs text-muted-foreground">门店基础信息与后端连接配置</p>
        </div>
        <Pill :tone="workspace.sync.backendConnected ? 'ok' : 'slate'">
          {{ workspace.sync.backendConnected ? "后端已连接" : "后端未连接" }}
        </Pill>
      </div>
      <div class="mt-4 grid gap-3 sm:grid-cols-2">
        <div class="space-y-1.5">
          <Label>门店名称</Label>
          <Input v-model="workspace.data.meta.clinicName" />
        </div>
        <div class="space-y-1.5">
          <Label>门店分支</Label>
          <Input v-model="workspace.data.meta.branchName" />
        </div>
        <div class="space-y-1.5">
          <Label>同步接口地址</Label>
          <Input v-model="workspace.data.sync.apiBase" placeholder="http://127.0.0.1:3030" />
        </div>
        <div class="space-y-1.5">
          <Label>工作区编码</Label>
          <Input v-model="workspace.data.sync.workspaceCode" />
        </div>
      </div>
      <div class="mt-4 grid grid-cols-3 gap-3 text-xs">
        <div class="rounded-lg bg-muted/40 px-3 py-2">
          <div class="text-muted-foreground">同步状态</div>
          <div class="mt-0.5 font-medium">{{ workspace.sync.backendConnected ? "已连接" : "未连接" }}</div>
        </div>
        <div class="rounded-lg bg-muted/40 px-3 py-2">
          <div class="text-muted-foreground">最近同步</div>
          <div class="mt-0.5 font-medium">{{ formatDateTime(workspace.sync.lastSyncedAt) }}</div>
        </div>
        <div class="rounded-lg bg-muted/40 px-3 py-2">
          <div class="text-muted-foreground">门店编码</div>
          <div class="mt-0.5 truncate font-medium">{{ workspace.sync.workspaceCode }}</div>
        </div>
      </div>
      <div class="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" :disabled="metaSaving" @click="saveMeta">
          {{ metaSaving ? "保存中..." : "保存门店信息" }}
        </Button>
        <Button variant="outline" size="sm" :disabled="syncBusy === 'pull'" @click="pull">
          {{ syncBusy === "pull" ? "拉取中..." : "从后端拉取" }}
        </Button>
        <Button variant="brand" size="sm" :disabled="syncBusy === 'push'" @click="push">
          {{ syncBusy === "push" ? "推送中..." : "推送到后端" }}
        </Button>
      </div>
    </Card>

    <!-- 数据管理（danger zone） -->
    <Card v-if="isOwner" class="border-[hsl(var(--danger))]/30 p-6">
      <div class="flex items-center gap-2">
        <AlertTriangle class="h-4 w-4 text-[hsl(var(--danger))]" />
        <h3 class="text-base font-medium">数据管理</h3>
      </div>
      <p class="mt-1 text-xs text-muted-foreground">导出备份、导入历史 JSON，或恢复初始化数据</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" size="sm" @click="exportJson">
          <Download class="h-3.5 w-3.5" /> 导出当前工作区
        </Button>
        <label>
          <input type="file" accept="application/json" class="hidden" @change="importJson" />
          <span
            class="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Upload class="h-3.5 w-3.5" /> 导入备份 JSON
          </span>
        </label>
        <Button variant="destructive" size="sm" @click="resetData">
          <RotateCcw class="h-3.5 w-3.5" /> 恢复初始化数据
        </Button>
      </div>
    </Card>
  </div>
</template>
