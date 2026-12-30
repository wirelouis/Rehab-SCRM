<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import {
  RotateCcw,
  Plug,
  Download,
  Upload,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ServerCog,
  Database,
  HardDrive,
  ShieldCheck,
  Activity,
  Copy,
  Search,
  X,
} from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { usePermissions } from "@/composables/usePermissions";
import { permissionCatalog, roleDescriptions, roleMeta, type Role } from "@/lib/seeds";
import { formatDateTime, today } from "@/composables/useDates";
import { testConnection } from "@/api/ai";
import { getOpsStatus, listAudit, type AuditEntry, type OpsStatus } from "@/api/workspace";
import { buildDiagnosticSummary, opsStatusText as statusText } from "@/lib/opsDiagnostics";
import { buildSettingsAccess } from "@/lib/settingsAccess";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Select from "@/components/ui/Select.vue";
import Switch from "@/components/ui/Switch.vue";
import Checkbox from "@/components/ui/Checkbox.vue";
import Pill from "@/components/common/Pill.vue";
import { cn } from "@/lib/utils";

const workspace = useWorkspaceStore();
const ui = useUIStore();
const route = useRoute();
const { can, canManagePermissions, canManageAi, isOwner } = usePermissions();
const settingsAccess = computed(() =>
  buildSettingsAccess({
    isOwner: isOwner.value,
    hasSettingsView: can("settings.view"),
    hasOpsView: can("ops.view"),
    hasSyncManage: can("sync.manage"),
  })
);
const standalone = Boolean(document.querySelector("meta[name=rehab-standalone]"));
const canViewOps = computed(() => !standalone && settingsAccess.value.canViewOps);
const canViewSettings = computed(() => settingsAccess.value.canViewSettings);
const canManageSync = computed(() => settingsAccess.value.canManageSync);
const canViewBackupControls = computed(() => !standalone && settingsAccess.value.canViewBackupControls);
const canViewAudit = computed(() => settingsAccess.value.canViewAudit);
const canViewDangerZone = computed(() => !standalone && settingsAccess.value.canViewDangerZone);
const settingsSubtitle = computed(() => {
  if (!canViewSettings.value && canManageSync.value) return "门店信息";
  if (!canViewSettings.value) return "部署与运维状态";
  return canViewBackupControls.value ? "角色权限、AI 接入、门店备份与数据管理" : "角色权限、AI 接入与门店信息";
});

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
const showPermissionReviewBar = computed(
  () => showPermissionGuideConfirm.value || (canManagePermissions.value && !permissionReviewed.value)
);

function severityLabel(severity: string) {
  if (severity === "critical") return "严重";
  if (severity === "warning") return "注意";
  if (severity === "info") return "提示";
  return severity;
}

function auditResultLabel(result: string) {
  if (result === "success") return "成功";
  if (result === "warning") return "警告";
  if (result === "failure" || result === "error" || result === "denied") return "失败";
  return result || "成功";
}

async function toggle(permId: string) {
  if (!canManagePermissions.value) return;
  try {
    await workspace.toggleRolePermission(selectedRole.value, permId);
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "权限保存失败，已恢复原状态", "danger");
  }
}
async function resetRole() {
  if (!canManagePermissions.value) return;
  try {
    await workspace.resetRolePermissions(selectedRole.value);
    ui.flash(`已恢复${roleMeta[selectedRole.value].label}默认权限`, "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "恢复默认权限失败，已回滚", "danger");
  }
}
async function confirmPermissions() {
  if (!canManagePermissions.value) return;
  permissionConfirming.value = true;
  try {
    const savedRemote = await workspace.confirmPermissionsReviewed();
    ui.flash(savedRemote ? "角色权限已确认" : "已在本地记录权限确认，连接服务后请再保存", "success");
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
    ops: "settings-ops",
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

// --- 部署与运维
const opsStatus = ref<OpsStatus | null>(null);
const opsLoading = ref(false);
const opsError = ref("");
const recentAudit = ref<AuditEntry[]>([]);
const diagnosticCopying = ref(false);
const auditLoading = ref(false);
const auditError = ref("");
const auditTotal = ref(0);
const auditPageSize = ref("5");
const auditFilters = ref({ action: "", userId: "", result: "", from: "", to: "" });
const auditPageSizeOptions = [
  { value: "5", label: "5 条" },
  { value: "10", label: "10 条" },
  { value: "20", label: "20 条" },
];
const auditResultOptions = [
  { value: "", label: "全部结果" },
  { value: "success", label: "成功" },
  { value: "warning", label: "警告" },
  { value: "fail", label: "失败" },
];

function opsTone(ok?: boolean, status?: string): "danger" | "warn" | "ok" | "slate" {
  if (status === "critical") return "danger";
  if (status === "warning" || status === "stale" || status === "missing" || status === "not_checked") return "warn";
  if (status === "healthy") return "ok";
  if (ok === false) return "danger";
  if (ok) return "ok";
  return "slate";
}

function opsLabel(ok?: boolean, fallback = "待检查") {
  if (ok === true) return "正常";
  if (ok === false) return "需处理";
  return fallback;
}

function formatMiB(value: number | null | undefined) {
  if (value === null || value === undefined) return "不可用";
  if (value >= 1024) return `${(value / 1024).toFixed(1)} GiB`;
  return `${value} MiB`;
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

async function copyDiagnosticSummary() {
  if (!opsStatus.value) return;
  diagnosticCopying.value = true;
  try {
    await copyText(buildDiagnosticSummary(opsStatus.value, { includeAudit: canViewAudit.value }));
    ui.flash("诊断摘要已复制", "success");
  } catch {
    ui.flash("复制诊断摘要失败", "danger");
  } finally {
    diagnosticCopying.value = false;
  }
}

async function refreshOpsStatus() {
  if (!canViewOps.value) return;
  opsLoading.value = true;
  opsError.value = "";
  try {
    opsStatus.value = await getOpsStatus();
  } catch (err) {
    opsError.value = err instanceof Error ? err.message : "运维状态加载失败";
  } finally {
    opsLoading.value = false;
  }
  if (canViewAudit.value) await refreshAuditEntries();
  else recentAudit.value = [];
}

async function refreshAuditEntries() {
  if (!canViewAudit.value) return;
  auditLoading.value = true;
  auditError.value = "";
  try {
    const audit = await listAudit({
      page: 1,
      pageSize: Number(auditPageSize.value) || 5,
      action: auditFilters.value.action,
      userId: auditFilters.value.userId,
      result: auditFilters.value.result,
      from: auditFilters.value.from,
      to: auditFilters.value.to,
    });
    recentAudit.value = audit.items;
    auditTotal.value = audit.total;
  } catch (err) {
    auditError.value = err instanceof Error ? err.message : "审计记录加载失败";
    recentAudit.value = [];
    auditTotal.value = 0;
  } finally {
    auditLoading.value = false;
  }
}

function clearAuditFilters() {
  auditFilters.value = { action: "", userId: "", result: "", from: "", to: "" };
  auditPageSize.value = "5";
  refreshAuditEntries();
}

onMounted(refreshOpsStatus);
watch(canViewOps, (value) => {
  if (value && !opsStatus.value) refreshOpsStatus();
});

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
      <h1 class="workspace-heading">系统设置</h1>
      <p class="workspace-sub">{{ settingsSubtitle }}</p>
    </div>

    <!-- 角色权限 -->
    <Card v-if="canViewSettings" id="settings-permissions" class="scroll-mt-24 p-6">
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

      <div class="mt-4 rounded-xl border border-border bg-muted/30 p-4">
        <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div class="text-sm">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-semibold">{{ roleMeta[selectedRole].label }}</span>
              <span class="text-xs text-muted-foreground tabular-nums">
                {{
                  selectedRole === "owner"
                    ? `基础配置项 ${enabledCount} 项（系统内置全权）`
                    : `已启用 ${enabledCount} 项`
                }}
              </span>
            </div>
            <p class="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              {{ roleDescriptions[selectedRole].summary }}{{ roleDescriptions[selectedRole].scope }}
            </p>
            <p
              v-if="selectedRole === 'owner'"
              class="mt-2 inline-flex items-center gap-1.5 rounded-md border border-brand/20 bg-brand-soft px-2.5 py-1 text-[11px] font-medium text-brand"
            >
              老板/管理员默认拥有全部业务与系统操作权限；下列勾选仅记录该角色的基线权限项。
            </p>
          </div>
          <Button variant="outline" size="sm" :disabled="!canManagePermissions" @click="resetRole">
            <RotateCcw class="h-3.5 w-3.5" /> 恢复默认
          </Button>
        </div>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="group in permissionCatalog"
            :key="group.id"
            class="rounded-xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div class="mb-2.5 flex items-center justify-between border-b border-border/60 pb-2">
              <span class="text-xs font-semibold text-foreground">{{ group.label }}</span>
              <span
                class="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums"
              >
                {{ group.items.filter((i) => workspace.roleHasPermission(selectedRole, i.id)).length }}/{{
                  group.items.length
                }}
              </span>
            </div>
            <div class="space-y-2.5">
              <label
                v-for="item in group.items"
                :key="item.id"
                :class="cn('flex items-center gap-2.5 text-xs', canManagePermissions ? 'cursor-pointer' : 'opacity-70')"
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

      <div v-if="showPermissionReviewBar" class="mt-4 rounded-xl border border-brand/20 bg-brand-soft/40 p-4">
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
    <Card v-if="canViewSettings" id="settings-ai" class="scroll-mt-24 p-6">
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
          <h3 class="text-base font-medium">{{ canViewBackupControls ? "门店与备份" : "门店信息" }}</h3>
          <p class="mt-1 text-xs text-muted-foreground">
            {{ canViewBackupControls ? "门店基础信息与备份连接配置" : "门店基础信息" }}
          </p>
        </div>
        <Pill :tone="workspace.sync.backendConnected ? 'ok' : 'slate'">
          {{ standalone ? "本机工作区" : workspace.sync.backendConnected ? "服务已连接" : "服务未连接" }}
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
        <div v-if="canViewBackupControls" class="space-y-1.5">
          <Label>备份服务地址</Label>
          <Input v-model="workspace.data.sync.apiBase" placeholder="http://127.0.0.1:3030" />
        </div>
        <div v-if="canViewBackupControls" class="space-y-1.5">
          <Label>工作区编码</Label>
          <Input v-model="workspace.data.sync.workspaceCode" />
        </div>
      </div>
      <div v-if="canViewBackupControls" class="mt-4 grid grid-cols-3 gap-3 text-xs">
        <div class="rounded-lg bg-muted/40 px-3 py-2">
          <div class="text-muted-foreground">备份连接</div>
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
        <Button
          v-if="canViewBackupControls"
          variant="outline"
          size="sm"
          :disabled="syncBusy === 'pull'"
          @click="restoreFromBackup"
        >
          {{ syncBusy === "pull" ? "恢复中..." : "从备份恢复" }}
        </Button>
        <Button
          v-if="canViewBackupControls"
          variant="brand"
          size="sm"
          :disabled="syncBusy === 'push'"
          @click="backupToBackend"
        >
          {{ syncBusy === "push" ? "备份中..." : "备份" }}
        </Button>
      </div>
    </Card>

    <!-- 部署与运维 -->
    <Card v-if="canViewOps" id="settings-ops" class="scroll-mt-24 p-6">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex gap-3">
          <div class="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted/30">
            <ServerCog class="h-4 w-4 text-brand" aria-hidden="true" />
          </div>
          <div>
            <h3 class="text-base font-medium">部署与运维</h3>
            <p class="mt-1 text-xs text-muted-foreground">服务状态、备份、发布、磁盘和最近错误摘要</p>
          </div>
        </div>
        <div class="flex min-w-0 flex-wrap items-center justify-start gap-2 sm:justify-end">
          <Pill :tone="opsTone(opsStatus?.ok)">
            {{ opsStatus ? (opsStatus.ok ? "整体正常" : "需要关注") : "未检查" }}
          </Pill>
          <Button
            variant="outline"
            size="sm"
            :disabled="!opsStatus || diagnosticCopying"
            @click="copyDiagnosticSummary"
          >
            <Copy class="h-3.5 w-3.5" />
            {{ diagnosticCopying ? "复制中" : "复制摘要" }}
          </Button>
          <Button variant="outline" size="sm" :disabled="opsLoading" @click="refreshOpsStatus">
            <RefreshCw :class="cn('h-3.5 w-3.5', opsLoading && 'animate-spin')" />
            {{ opsLoading ? "刷新中" : "刷新" }}
          </Button>
        </div>
      </div>

      <div v-if="opsError" class="mt-4 rounded-lg border border-[hsl(var(--danger))]/25 bg-[hsl(var(--danger))]/8 p-3">
        <div class="flex items-center gap-2 text-sm font-medium text-[hsl(var(--danger))]">
          <AlertTriangle class="h-4 w-4" aria-hidden="true" />
          运维状态加载失败
        </div>
        <p class="mt-1 text-xs text-muted-foreground">{{ opsError }}</p>
      </div>

      <div v-if="opsStatus" class="mt-4 space-y-4">
        <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <ShieldCheck class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 服务就绪
              </span>
              <Pill :tone="opsTone(opsStatus.readiness.ok)" class="px-2 py-1">
                {{ opsLabel(opsStatus.readiness.ok) }}
              </Pill>
            </div>
            <div class="mt-3 grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
              <span>数据库 {{ opsStatus.readiness.checks.database ? "正常" : "异常" }}</span>
              <span>初始化 {{ opsStatus.readiness.checks.initialized ? "完成" : "未完成" }}</span>
              <span>密钥 {{ opsStatus.readiness.checks.encryptionKey ? "有效" : "异常" }}</span>
            </div>
          </div>

          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <Database class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 数据库
              </span>
              <Pill :tone="opsTone(opsStatus.database.ok)" class="px-2 py-1">
                {{ opsStatus.database.quickCheck ? "quick_check ok" : "需检查" }}
              </Pill>
            </div>
            <p class="mt-3 text-[11px] text-muted-foreground">
              迁移 {{ opsStatus.database.migrations.appliedCount }} 项；最近：
              {{ formatDateTime(opsStatus.database.migrations.lastAppliedAt) }}
            </p>
          </div>

          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <Activity class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 备份
              </span>
              <Pill :tone="opsTone(opsStatus.backup.ok, opsStatus.backup.status)" class="px-2 py-1">
                {{ statusText(opsStatus.backup.status) }}
              </Pill>
            </div>
            <p class="mt-3 text-[11px] text-muted-foreground">
              最近成功：{{ formatDateTime(opsStatus.backup.lastSuccessAt) }}
              <span v-if="opsStatus.backup.ageHours !== null">（{{ opsStatus.backup.ageHours }}h）</span>
            </p>
            <p class="mt-1 truncate text-[11px] text-muted-foreground">
              {{ opsStatus.backup.archiveFile || "未记录备份包" }}
            </p>
          </div>

          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <HardDrive class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 磁盘
              </span>
              <Pill :tone="opsTone(opsStatus.storage.ok, opsStatus.storage.status)" class="px-2 py-1">
                {{ formatMiB(opsStatus.storage.freeMiB) }} 可用
              </Pill>
            </div>
            <p class="mt-3 text-[11px] text-muted-foreground">
              总量 {{ formatMiB(opsStatus.storage.totalMiB) }}；已用 {{ opsStatus.storage.usedPct ?? "-" }}%
            </p>
          </div>

          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <ServerCog class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 发布
              </span>
              <Pill :tone="opsTone(opsStatus.release.ok)" class="px-2 py-1">
                {{ opsStatus.release.present ? "已记录" : "未记录" }}
              </Pill>
            </div>
            <p class="mt-3 text-[11px] text-muted-foreground">
              {{ opsStatus.release.version || opsStatus.release.commit || "暂无版本" }} ·
              {{ formatDateTime(opsStatus.release.deployedAt) }}
            </p>
          </div>

          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <ShieldCheck class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 安全配置
              </span>
              <Pill :tone="opsTone(opsStatus.security.ok)" class="px-2 py-1">
                {{ opsLabel(opsStatus.security.ok) }}
              </Pill>
            </div>
            <p class="mt-3 text-[11px] text-muted-foreground">
              {{ opsStatus.security.checks.nodeEnvProduction ? "生产模式" : "非生产模式" }}；日志
              {{ opsStatus.security.checks.logToFile ? "落盘" : "未落盘" }}
            </p>
            <p class="mt-1 text-[11px] text-muted-foreground">
              级别 {{ opsStatus.security.checks.logLevelValid ? "有效" : "异常" }}；保留天数
              {{ opsStatus.security.checks.logRetentionDaysValid ? "有效" : "异常" }}
            </p>
          </div>

          <div class="rounded-lg border border-border bg-muted/20 p-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-xs font-medium">
                <CheckCircle2 class="h-3.5 w-3.5 text-brand" aria-hidden="true" /> 数据质量
              </span>
              <Pill :tone="opsTone(opsStatus.dataQuality.ok, opsStatus.dataQuality.status)" class="px-2 py-1">
                {{ statusText(opsStatus.dataQuality.status) }}
              </Pill>
            </div>
            <p class="mt-3 text-[11px] text-muted-foreground">
              问题 {{ opsStatus.dataQuality.issueCount }} 项；客户
              {{ opsStatus.dataQuality.totals.customers ?? "-" }}；任务
              {{ opsStatus.dataQuality.totals.tasks ?? "-" }}
            </p>
            <p class="mt-1 text-[11px] text-muted-foreground">
              严重 {{ opsStatus.dataQuality.severityCounts.critical }}；关注
              {{ opsStatus.dataQuality.severityCounts.warning }}；未检查
              {{ opsStatus.dataQuality.severityCounts.notChecked }}
            </p>
          </div>
        </div>

        <div class="rounded-lg border border-border bg-background p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="text-xs font-medium">数据质量</h4>
              <p class="mt-1 text-[11px] text-muted-foreground">
                账号、密码、权限、客户/任务引用、AI、交付确认、JSON 字段、业务数据和日志容量
              </p>
            </div>
            <Pill :tone="opsTone(opsStatus.dataQuality.ok, opsStatus.dataQuality.status)" class="px-2 py-1">
              {{ opsStatus.dataQuality.issueCount }} 项问题
            </Pill>
          </div>
          <div class="mt-3 grid grid-cols-3 gap-2 text-[11px]">
            <div class="rounded-md bg-muted/35 px-3 py-2">
              <div class="text-muted-foreground">严重</div>
              <div class="mt-0.5 font-medium">{{ opsStatus.dataQuality.severityCounts.critical }}</div>
            </div>
            <div class="rounded-md bg-muted/35 px-3 py-2">
              <div class="text-muted-foreground">需关注</div>
              <div class="mt-0.5 font-medium">{{ opsStatus.dataQuality.severityCounts.warning }}</div>
            </div>
            <div class="rounded-md bg-muted/35 px-3 py-2">
              <div class="text-muted-foreground">未检查</div>
              <div class="mt-0.5 font-medium">{{ opsStatus.dataQuality.severityCounts.notChecked }}</div>
            </div>
          </div>
          <div class="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            <div
              v-for="check in opsStatus.dataQuality.checks"
              :key="check.id"
              class="rounded-md bg-muted/35 px-3 py-2 text-xs"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="font-medium">{{ check.label }}</span>
                <Pill :tone="opsTone(check.status === 'healthy', check.status)" class="px-2 py-0.5 text-[10px]">
                  {{ check.count }}
                </Pill>
              </div>
              <p class="mt-1 leading-relaxed text-muted-foreground">{{ check.summary }}</p>
              <p v-if="check.status !== 'healthy'" class="mt-1 leading-relaxed text-foreground">
                {{ check.recommendation }}
              </p>
            </div>
          </div>
        </div>

        <div class="grid gap-3 lg:grid-cols-[1fr_1fr]">
          <div class="rounded-lg border border-border bg-background p-3">
            <div class="flex items-center justify-between gap-2">
              <h4 class="text-xs font-medium">最近错误摘要</h4>
              <span class="text-[11px] text-muted-foreground">{{ opsStatus.logs.errorCount }} 条</span>
            </div>
            <div class="mt-3 space-y-2">
              <p v-if="opsStatus.logs.recentErrors.length === 0" class="text-xs text-muted-foreground">
                未发现近期 ERROR 日志。
              </p>
              <div
                v-for="item in opsStatus.logs.recentErrors"
                :key="item.timestamp + item.summary"
                class="rounded-md bg-muted/35 px-3 py-2 text-xs"
              >
                <div class="text-[11px] text-muted-foreground">{{ formatDateTime(item.timestamp) }}</div>
                <div class="mt-0.5 break-words">{{ item.summary }}</div>
              </div>
            </div>
          </div>

          <div class="rounded-lg border border-border bg-background p-3">
            <h4 class="text-xs font-medium">处理建议</h4>
            <div class="mt-3 space-y-2">
              <p v-if="opsStatus.recommendations.length === 0" class="text-xs text-muted-foreground">
                暂无建议，当前运维状态良好。
              </p>
              <div
                v-for="item in opsStatus.recommendations"
                :key="item.severity + item.message"
                class="flex items-start gap-2 rounded-md bg-muted/35 px-3 py-2 text-xs"
              >
                <Pill
                  :tone="item.severity === 'critical' ? 'danger' : item.severity === 'warning' ? 'warn' : 'info'"
                  class="shrink-0 px-2 py-0.5 text-[10px]"
                >
                  {{ severityLabel(item.severity) }}
                </Pill>
                <span class="leading-relaxed">{{ item.message }}</span>
              </div>
            </div>
          </div>
        </div>

        <div v-if="canViewAudit" class="rounded-lg border border-border bg-background p-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 class="text-xs font-medium">最近审计</h4>
              <p class="mt-1 text-[11px] text-muted-foreground">
                共 {{ opsStatus.audit.total }} 条；近期非成功 {{ opsStatus.audit.recentFailureCount }} 条；最近
                {{ formatDateTime(opsStatus.audit.latestAt) }}
              </p>
              <p v-if="opsStatus.audit.malformedCount" class="mt-1 text-[11px] text-[hsl(var(--warn))]">
                有 {{ opsStatus.audit.malformedCount }} 行审计日志无法解析，请检查日志完整性。
              </p>
            </div>
            <span class="text-[11px] text-muted-foreground">仅老板账号可见</span>
          </div>

          <div class="mt-3 grid gap-2 lg:grid-cols-[1fr_1fr_120px_100px_150px_150px_auto]">
            <Input v-model="auditFilters.action" placeholder="筛选操作类型" class="h-9 rounded-lg text-xs" />
            <Input v-model="auditFilters.userId" placeholder="筛选操作人 ID" class="h-9 rounded-lg text-xs" />
            <Select v-model="auditFilters.result" :options="auditResultOptions" class="h-9 rounded-lg text-xs" />
            <Select v-model="auditPageSize" :options="auditPageSizeOptions" class="h-9 rounded-lg text-xs" />
            <Input v-model="auditFilters.from" type="datetime-local" class="h-9 rounded-lg text-xs" />
            <Input v-model="auditFilters.to" type="datetime-local" class="h-9 rounded-lg text-xs" />
            <div class="flex gap-2">
              <Button variant="outline" size="icon" :loading="auditLoading" @click="refreshAuditEntries">
                <Search class="h-3.5 w-3.5" />
                <span class="sr-only">筛选审计</span>
              </Button>
              <Button variant="ghost" size="icon" :disabled="auditLoading" @click="clearAuditFilters">
                <X class="h-3.5 w-3.5" />
                <span class="sr-only">清空筛选</span>
              </Button>
            </div>
          </div>

          <div v-if="opsStatus.audit.topActions.length" class="mt-3 flex flex-wrap gap-2">
            <Pill
              v-for="item in opsStatus.audit.topActions"
              :key="item.action"
              tone="slate"
              class="px-2 py-0.5 text-[10px]"
            >
              {{ item.action }} · {{ item.count }}
            </Pill>
          </div>
          <div v-if="Object.keys(opsStatus.audit.byResult).length" class="mt-2 flex flex-wrap gap-2">
            <Pill
              v-for="(count, result) in opsStatus.audit.byResult"
              :key="result"
              :tone="result === 'success' ? 'ok' : result === 'warning' ? 'warn' : 'danger'"
              class="px-2 py-0.5 text-[10px]"
            >
              {{ auditResultLabel(String(result)) }} · {{ count }}
            </Pill>
          </div>

          <p v-if="auditError" class="mt-3 text-xs text-[hsl(var(--danger))]">{{ auditError }}</p>

          <div class="mt-3 grid gap-2 md:grid-cols-2">
            <p v-if="recentAudit.length === 0 && !auditLoading" class="text-xs text-muted-foreground">暂无审计记录。</p>
            <div
              v-for="item in recentAudit"
              :key="item.timestamp + item.userId + item.action"
              class="rounded-md bg-muted/35 px-3 py-2 text-xs"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="break-all font-medium">{{ item.action }}</span>
                <Pill
                  :tone="item.result === 'success' ? 'ok' : item.result === 'warning' ? 'warn' : 'danger'"
                  class="px-2 py-0.5 text-[10px]"
                >
                  {{ auditResultLabel(item.result || "success") }}
                </Pill>
              </div>
              <p class="mt-1 break-all text-[11px] text-muted-foreground">
                {{ formatDateTime(item.timestamp) }} · {{ item.userId }}
              </p>
            </div>
          </div>
          <p class="mt-3 text-[11px] text-muted-foreground">当前筛选 {{ auditTotal }} 条。</p>
        </div>
      </div>
    </Card>

    <!-- 数据管理（danger zone） -->
    <Card v-if="canViewDangerZone" class="border-[hsl(var(--danger))]/30 p-6">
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
