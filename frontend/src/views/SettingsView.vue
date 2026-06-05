<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { RotateCcw, Plug, Download, Upload, AlertTriangle, CheckCircle2 } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { usePermissions } from "@/composables/usePermissions";
import { permissionCatalog, roleDescriptions, roleMeta, type Role } from "@/lib/seeds";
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
const route = useRoute();
const { canManagePermissions, canManageAi, canManageSync, isOwner } = usePermissions();

// --- 权限编辑器
const selectedRole = ref<Role>("owner");
const roleKeys = Object.keys(roleMeta) as Role[];
const enabledCount = computed(() => (workspace.permissions[selectedRole.value] || []).length);
const permissionConfirming = ref(false);
const permissionReviewed = computed(() => {
  const reviewedAt = workspace.onboarding.permissionsReviewedAt;
  const changedAt = workspace.onboarding.permissionsChangedAt;
  if (!reviewedAt) return false;
  if (!changedAt) return true;
  return new Date(reviewedAt).getTime() >= new Date(changedAt).getTime();
});
const permissionReviewText = computed(() => {
  if (permissionReviewed.value) return `已确认：${formatDateTime(workspace.onboarding.permissionsReviewedAt)}`;
  if (workspace.onboarding.permissionsChangedAt) {
    return `权限在 ${formatDateTime(workspace.onboarding.permissionsChangedAt)} 调整过，需要重新确认。`;
  }
  return "还没有完成角色权限确认。";
});
const showPermissionGuideConfirm = computed(() => route.query.guide === "1");

function toggle(permId: string) {
  if (!canManagePermissions.value) return;
  workspace.toggleRolePermission(selectedRole.value, permId);
}
function resetRole() {
  workspace.resetRolePermissions(selectedRole.value);
  ui.flash(`已恢复${roleMeta[selectedRole.value].label}默认权限`, "success");
}
async function confirmPermissions() {
  if (!canManagePermissions.value) return;
  permissionConfirming.value = true;
  try {
    const savedRemote = await workspace.confirmPermissionsReviewed();
    ui.flash(savedRemote ? "角色权限已确认" : "已在本地记录权限确认，连接备份服务后请再保存", "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "权限确认失败", "danger");
  } finally {
    permissionConfirming.value = false;
  }
}

async function scrollToRequestedSection() {
  await nextTick();
  const section = typeof route.query.section === "string" ? route.query.section : "";
  const idMap: Record<string, string> = {
    permissions: "settings-permissions",
    ai: "settings-ai",
    meta: "settings-meta",
    sync: "settings-meta",
  };
  const target = idMap[section];
  if (!target) return;
  document.getElementById(target)?.scrollIntoView({ block: "start", behavior: "smooth" });
}

onMounted(scrollToRequestedSection);
watch(() => route.query.section, scrollToRequestedSection);

// --- AI
const aiTesting = ref(false);
const aiSaving = ref(false);
const metaSaving = ref(false);

async function saveAi() {
  aiSaving.value = true;
  try {
    const ok = await workspace.saveAiToBackend();
    ui.flash(ok ? "AI 配置已保存" : "服务未连接", ok ? "success" : "danger");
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
      ui.flash("服务未连接，无法测试 AI", "danger");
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
    ui.flash(ok ? "门店信息已保存" : "备份服务未连接", ok ? "success" : "danger");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "门店信息保存失败", "danger");
  } finally {
    metaSaving.value = false;
  }
}

// --- 备份
const syncBusy = ref<"" | "health" | "pull" | "push">("");
async function restoreFromBackup() {
  syncBusy.value = "pull";
  try {
    const ok = await workspace.pullFromBackend();
    ui.flash(ok ? "已从备份恢复最新数据" : "尚未配置备份地址", ok ? "success" : "danger");
  } catch {
    ui.flash("从备份恢复失败，请检查备份服务状态", "danger");
  } finally {
    syncBusy.value = "";
  }
}
async function backupToBackend() {
  syncBusy.value = "push";
  try {
    const ok = await workspace.pushToBackend();
    ui.flash(ok ? "备份已完成" : "尚未配置备份地址", ok ? "success" : "danger");
  } catch {
    ui.flash("备份失败，请检查备份服务状态", "danger");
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
  if (!window.confirm("确定恢复初始化数据？当前未备份的本地改动将丢失。")) return;
  workspace.resetToSeed();
  ui.flash("已恢复初始化数据", "success");
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <h1 class="text-2xl font-light tracking-tight">系统设置</h1>
      <p class="mt-1 text-xs text-muted-foreground">角色权限、AI 接入、门店备份与数据管理</p>
    </div>

    <!-- 角色权限 -->
    <Card id="settings-permissions" class="scroll-mt-24 p-6">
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
            <p class="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              {{ roleDescriptions[selectedRole].summary }}{{ roleDescriptions[selectedRole].scope }}
            </p>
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

      <div v-if="showPermissionGuideConfirm" class="mt-4 rounded-xl border border-border bg-background p-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex gap-3">
            <div
              :class="
                cn(
                  'mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg border',
                  permissionReviewed
                    ? 'border-[hsl(var(--ok))]/30 bg-[hsl(var(--ok))]/10 text-[hsl(var(--ok))]'
                    : 'border-border bg-muted/30 text-muted-foreground'
                )
              "
            >
              <CheckCircle2 class="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h4 class="text-sm font-medium">基础配置中的权限确认</h4>
              <p class="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                检查三类角色的权限是否符合门店分工。确认后，基础配置向导会把权限这一步标记为已完成。
              </p>
              <p class="mt-2 text-xs text-foreground">
                <span class="text-muted-foreground">当前状态：</span>{{ permissionReviewText }}
              </p>
            </div>
          </div>
          <Button
            variant="brand"
            size="sm"
            :loading="permissionConfirming"
            :disabled="!canManagePermissions"
            @click="confirmPermissions"
          >
            确认角色权限已检查
          </Button>
        </div>
      </div>
    </Card>

    <!-- AI 接入 -->
    <Card id="settings-ai" class="scroll-mt-24 p-6">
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

    <!-- 门店与备份 -->
    <Card v-if="canManageSync" id="settings-meta" class="scroll-mt-24 p-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-base font-medium">门店与备份</h3>
          <p class="mt-1 text-xs text-muted-foreground">门店基础信息与备份连接配置</p>
        </div>
        <Pill :tone="workspace.sync.backendConnected ? 'ok' : 'slate'">
          {{ workspace.sync.backendConnected ? "备份服务已连接" : "备份服务未连接" }}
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
          <Label>备份服务地址</Label>
          <Input v-model="workspace.data.sync.apiBase" placeholder="http://127.0.0.1:3030" />
        </div>
        <div class="space-y-1.5">
          <Label>工作区编码</Label>
          <Input v-model="workspace.data.sync.workspaceCode" />
        </div>
      </div>
      <div class="mt-4 grid grid-cols-3 gap-3 text-xs">
        <div class="rounded-lg bg-muted/40 px-3 py-2">
          <div class="text-muted-foreground">备份连接</div>
          <div class="mt-0.5 font-medium">{{ workspace.sync.backendConnected ? "已连接" : "未连接" }}</div>
        </div>
        <div class="rounded-lg bg-muted/40 px-3 py-2">
          <div class="text-muted-foreground">最近备份/恢复</div>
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
        <Button variant="outline" size="sm" :disabled="syncBusy === 'pull'" @click="restoreFromBackup">
          {{ syncBusy === "pull" ? "恢复中..." : "从备份恢复" }}
        </Button>
        <Button variant="brand" size="sm" :disabled="syncBusy === 'push'" @click="backupToBackend">
          {{ syncBusy === "push" ? "备份中..." : "备份" }}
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
