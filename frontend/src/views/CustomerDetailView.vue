<script setup lang="ts">
import { computed, reactive, ref, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowLeft, Plus, Phone, MapPin, User2, Sparkles, FileDown } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";
import { statusTone, stageRate, riskTone, riskLabel, stageOptions } from "@/lib/seeds";
import { formatDate, formatDateTime, today, now } from "@/composables/useDates";
import { renderMarkdown } from "@/lib/markdown";
import { makeId, cn } from "@/lib/utils";
import { usePermissions } from "@/composables/usePermissions";
import { exportElementToPdf } from "@/composables/usePdfExport";
import { generateForCustomer, type AiMode } from "@/api/ai";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";
import Textarea from "@/components/ui/Textarea.vue";
import Sheet from "@/components/ui/Sheet.vue";
import Select from "@/components/ui/Select.vue";
import Pill from "@/components/common/Pill.vue";
import EmptyState from "@/components/common/EmptyState.vue";

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();

const customerId = computed(() => String(route.params.id));
const customer = computed(() => workspace.customerById(customerId.value));

const stageIndex = computed(() => {
  if (!customer.value) return 0;
  return Math.max(0, stageOptions.indexOf(customer.value.stage as any));
});

// followup drawer
const drawerOpen = ref(false);
const form = reactive({
  date: today(),
  type: "训练复盘",
  summary: "",
  progress: "",
  attention: "",
  feeling: "",
  plan: "",
});

function openNew() {
  Object.assign(form, {
    date: today(),
    type: "训练复盘",
    summary: "",
    progress: "",
    attention: "",
    feeling: "",
    plan: "",
  });
  drawerOpen.value = true;
}

async function submit() {
  if (!customer.value) return;
  if (!form.summary.trim()) {
    ui.flash("请填写跟进摘要", "danger");
    return;
  }
  try {
    await workspace.addFollowup(
      customer.value.id,
      {
        date: form.date,
        type: form.type,
        summary: form.summary.trim(),
        progress: form.progress.trim(),
        attention: form.attention.trim(),
        feeling: form.feeling.trim(),
        plan: form.plan.trim(),
      },
      auth.user?.name || "未知"
    );
    drawerOpen.value = false;
    ui.flash("已新增跟进记录", "success");
  } catch (err) {
    ui.flash(err instanceof Error ? err.message : "跟进保存失败，请重试", "danger");
  }
}

// --- AI 工作台
const { canGenerateAi } = usePermissions();
const aiTabs: { key: AiMode; label: string }[] = [
  { key: "insight", label: "运营洞察" },
  { key: "memberMessage", label: "客户消息" },
  { key: "teamPlan", label: "团队动作" },
];
const aiTab = ref<AiMode>("insight");
const aiBusy = ref(false);

const aiContent = computed(() => customer.value?.ai?.[aiTab.value] || "");

async function generate() {
  if (!customer.value) return;
  if (!workspace.data.ai.enabled || !workspace.data.ai.apiKey || !workspace.data.ai.model) {
    ui.flash("请先在系统设置中完成 AI 接入", "danger");
    return;
  }
  aiBusy.value = true;
  try {
    const result = await generateForCustomer({ ...workspace.data.ai }, customer.value, aiTab.value);
    if (!customer.value.ai) {
      customer.value.ai = { insight: "", memberMessage: "", teamPlan: "", updatedAt: "" };
    }
    customer.value.ai[aiTab.value] = result;
    customer.value.ai.updatedAt = now();
    workspace.data.activities.unshift({
      id: makeId("activity"),
      date: today(),
      type: "AI 输出已更新",
      customerId: customer.value.id,
      actor: auth.user?.name || "未知",
      content: `已生成 ${customer.value.name} 的 AI 内容。`,
    });
    void workspace.syncIfRemote();
    ui.flash("AI 内容已写入客户档案", "success");
  } catch {
    ui.flash("AI 生成失败，请检查当前接口配置", "danger");
  } finally {
    aiBusy.value = false;
  }
}

// --- 导出 PDF
const pdfRoot = ref<HTMLElement | null>(null);
const pdfReady = ref(false);
const exporting = ref(false);

async function exportPdf() {
  if (!customer.value) return;
  exporting.value = true;
  pdfReady.value = true; // 渲染离屏打印模板
  try {
    await nextTick();
    if (!pdfRoot.value) throw new Error("printable root missing");
    await exportElementToPdf(pdfRoot.value, `客户档案-${customer.value.name}-${today()}.pdf`, {
      watermark: `${workspace.meta.clinicName} · ${auth.user?.name || ""} · ${today()}`,
    });
    ui.flash("PDF 已导出", "success");
  } catch {
    ui.flash("PDF 导出失败，请重试", "danger");
  } finally {
    pdfReady.value = false;
    exporting.value = false;
  }
}
</script>

<template>
  <div v-if="!customer" class="space-y-4">
    <Button variant="ghost" size="sm" @click="router.push('/customers')">
      <ArrowLeft class="h-4 w-4" aria-hidden="true" /> 返回客户列表
    </Button>
    <EmptyState title="未找到该客户" description="可能已被删除，或链接已失效。" />
  </div>

  <div v-else class="space-y-6">
    <div class="flex items-center justify-between gap-3">
      <Button variant="ghost" size="sm" @click="router.push('/customers')">
        <ArrowLeft class="h-4 w-4" aria-hidden="true" /> 返回客户列表
      </Button>
      <div class="flex items-center gap-2">
        <Button variant="outline" :loading="exporting" @click="exportPdf">
          <FileDown class="h-4 w-4" aria-hidden="true" /> {{ exporting ? "导出中..." : "导出 PDF" }}
        </Button>
        <Button variant="brand" @click="openNew"> <Plus class="h-4 w-4" aria-hidden="true" /> 新增跟进 </Button>
      </div>
    </div>

    <div class="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <div class="space-y-6">
        <Card class="p-12">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <h2 class="font-heading text-5xl font-light tracking-tight">{{ customer.name }}</h2>
              <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span class="inline-flex items-center gap-1"
                  ><User2 class="h-3.5 w-3.5" aria-hidden="true" />{{ customer.gender }} · {{ customer.age }}岁</span
                >
                <span class="inline-flex items-center gap-1"
                  ><Phone class="h-3.5 w-3.5" aria-hidden="true" />{{ customer.phone || "无电话" }}</span
                >
                <span class="inline-flex items-center gap-1"
                  ><MapPin class="h-3.5 w-3.5" aria-hidden="true" />{{ customer.source }}</span
                >
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Pill tone="info">{{ customer.stage }}</Pill>
              <Pill :tone="statusTone(customer.status) as any">{{ customer.status }}</Pill>
              <Pill :tone="riskTone(customer.riskLevel)">{{ riskLabel(customer.riskLevel) }}</Pill>
            </div>
          </div>

          <div class="mt-5 space-y-2">
            <div class="flex items-center justify-between text-xs">
              <span class="font-medium">阶段进度</span>
              <span class="text-muted-foreground">{{ stageIndex + 1 }} / {{ stageOptions.length }}</span>
            </div>
            <div class="grid grid-cols-3 sm:grid-cols-5 gap-1">
              <div
                v-for="(s, i) in stageOptions"
                :key="s"
                :class="['h-2 rounded-full transition-colors duration-300', i <= stageIndex ? 'bg-brand' : 'bg-muted']"
              />
            </div>
            <div class="hidden sm:grid grid-cols-5 text-[11px] text-muted-foreground">
              <span v-for="s in stageOptions" :key="s" class="truncate">{{ s }}</span>
            </div>
          </div>

          <div class="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div class="rounded-lg bg-muted/40 px-3 py-2">
              <div class="text-[11px] text-muted-foreground">配合度</div>
              <div class="mt-0.5 text-sm font-medium">{{ customer.adherence || "—" }}</div>
            </div>
            <div class="rounded-lg bg-muted/40 px-3 py-2">
              <div class="text-[11px] text-muted-foreground">意愿度</div>
              <div class="mt-0.5 text-sm font-medium">{{ customer.intentScore }}</div>
            </div>
            <div class="rounded-lg bg-muted/40 px-3 py-2">
              <div class="text-[11px] text-muted-foreground">套餐金额</div>
              <div class="mt-0.5 text-sm font-medium">¥{{ customer.packageValue || 0 }}</div>
            </div>
            <div class="rounded-lg bg-muted/40 px-3 py-2">
              <div class="text-[11px] text-muted-foreground">预计续费</div>
              <div class="mt-0.5 text-sm font-medium">¥{{ customer.expectedRenewalValue || 0 }}</div>
            </div>
          </div>
        </Card>

        <Card class="p-12">
          <div class="mb-4 flex items-end justify-between gap-3">
            <div>
              <h3 class="font-heading text-base font-medium">跟进时间线</h3>
              <p class="mt-0.5 text-xs text-muted-foreground">共 {{ customer.followups.length }} 条记录</p>
            </div>
          </div>

          <EmptyState
            v-if="customer.followups.length === 0"
            title="还没有跟进记录"
            description="点击右上「新增跟进」开始记录。"
          />
          <ol v-else class="space-y-4">
            <li
              v-for="(f, index) in customer.followups"
              :key="f.id"
              class="grid grid-cols-[60px_1fr] sm:grid-cols-[80px_1fr] gap-3 sm:gap-4 animate-fade-in-up"
              :style="{ animationDelay: index * 60 + 'ms' }"
            >
              <div class="rounded-lg bg-brand-soft px-2.5 py-2 text-center text-xs font-medium text-brand">
                {{ formatDate(f.date) }}
              </div>
              <div class="rounded-xl border border-border bg-muted/30 p-4">
                <div class="flex items-baseline justify-between gap-2">
                  <Pill tone="info">{{ f.type }}</Pill>
                  <span class="text-[11px] text-muted-foreground">{{ f.date }}</span>
                </div>
                <p class="mt-2 text-sm font-medium leading-relaxed">{{ f.summary }}</p>
                <div class="mt-3 grid gap-3 sm:grid-cols-2">
                  <div v-if="f.progress" class="rounded-lg bg-card p-3">
                    <div class="text-[11px] text-muted-foreground">本次进展</div>
                    <p class="mt-1 text-xs leading-relaxed">{{ f.progress }}</p>
                  </div>
                  <div v-if="f.attention" class="rounded-lg bg-card p-3">
                    <div class="text-[11px] text-muted-foreground">需关注</div>
                    <p class="mt-1 text-xs leading-relaxed">{{ f.attention }}</p>
                  </div>
                  <div v-if="f.feeling" class="rounded-lg bg-card p-3">
                    <div class="text-[11px] text-muted-foreground">客户反馈</div>
                    <p class="mt-1 text-xs leading-relaxed">{{ f.feeling }}</p>
                  </div>
                  <div v-if="f.plan" class="rounded-lg bg-card p-3">
                    <div class="text-[11px] text-muted-foreground">下一步</div>
                    <p class="mt-1 text-xs leading-relaxed">{{ f.plan }}</p>
                  </div>
                </div>
              </div>
            </li>
          </ol>
        </Card>
      </div>

      <div class="space-y-6">
        <Card class="p-12">
          <h3 class="font-heading text-base font-medium">主要问题</h3>
          <p class="mt-2 text-sm leading-relaxed text-muted-foreground">{{ customer.issue || "未填写" }}</p>
          <h3 class="mt-4 font-heading text-base font-medium">康复目标</h3>
          <p class="mt-2 text-sm leading-relaxed text-muted-foreground">{{ customer.goal || "未填写" }}</p>
          <template v-if="customer.summary">
            <h3 class="mt-4 font-heading text-base font-medium">概况</h3>
            <p class="mt-2 text-sm leading-relaxed text-muted-foreground">{{ customer.summary }}</p>
          </template>
        </Card>

        <Card v-if="customer.tags.length" class="p-12">
          <h3 class="font-heading text-base font-medium">标签</h3>
          <div class="mt-3 flex flex-wrap gap-1.5">
            <span
              v-for="t in customer.tags"
              :key="t"
              class="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground"
              >{{ t }}</span
            >
          </div>
        </Card>

        <Card class="p-12">
          <div class="flex items-center justify-between gap-2">
            <h3 class="font-heading text-base font-medium">AI 工作台</h3>
            <span v-if="customer.ai?.updatedAt" class="text-[11px] text-muted-foreground">
              更新于 {{ formatDateTime(customer.ai.updatedAt) }}
            </span>
          </div>

          <div class="mt-3 inline-flex rounded-lg border border-border bg-card p-0.5">
            <button
              v-for="tab in aiTabs"
              :key="tab.key"
              type="button"
              :class="
                cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-200 active:scale-95',
                  aiTab === tab.key ? 'bg-brand-soft text-brand' : 'text-muted-foreground hover:text-foreground'
                )
              "
              @click="aiTab = tab.key"
            >
              {{ tab.label }}
            </button>
          </div>

          <div
            v-if="aiContent"
            class="markdown-body mt-3 rounded-lg bg-muted/30 p-4"
            v-html="renderMarkdown(aiContent)"
          />
          <p v-else class="mt-3 rounded-lg bg-muted/30 p-4 text-xs text-muted-foreground">
            还没有生成内容。{{ canGenerateAi ? "点击下方按钮生成。" : "当前账号无生成权限。" }}
          </p>

          <Button
            v-if="canGenerateAi"
            variant="brand"
            size="sm"
            class="mt-3"
            :loading="aiBusy"
            :disabled="aiBusy"
            @click="generate"
          >
            <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
            {{ aiBusy ? "生成中..." : aiContent ? "重新生成" : "生成" }}
          </Button>
        </Card>
      </div>
    </div>

    <!-- 离屏打印模板：仅导出时渲染（避免与正文重复，也免干扰 e2e），固定浅色内联样式供 html2canvas 截图 -->
    <div v-if="pdfReady" style="position: fixed; left: -10000px; top: 0; pointer-events: none" aria-hidden="true">
      <section
        ref="pdfRoot"
        style="
          width: 760px;
          padding: 40px;
          background: #ffffff;
          color: #0f172a;
          font-family: &quot;PingFang SC&quot;, &quot;Microsoft YaHei&quot;, sans-serif;
          box-sizing: border-box;
        "
      >
        <div
          style="
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
            border-bottom: 2px solid #0ea5e9;
            padding-bottom: 16px;
          "
        >
          <div>
            <div style="font-size: 20px; font-weight: 700">{{ workspace.meta.clinicName }}</div>
            <div style="font-size: 13px; color: #64748b; margin-top: 4px">
              客户档案 · {{ workspace.meta.branchName }}
            </div>
          </div>
          <div style="font-size: 12px; color: #64748b">导出日期：{{ today() }}</div>
        </div>

        <h1 style="font-size: 26px; font-weight: 800; margin: 24px 0 4px">{{ customer.name }}</h1>
        <div style="font-size: 13px; color: #475569">
          {{ customer.gender }} · {{ customer.age }}岁 · {{ customer.phone || "无电话" }} · 来源：{{ customer.source }}
        </div>

        <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 20px">
          <div style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px">
            <div style="font-size: 11px; color: #64748b">阶段</div>
            <div style="font-size: 14px; font-weight: 600; margin-top: 4px">{{ customer.stage }}</div>
          </div>
          <div style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px">
            <div style="font-size: 11px; color: #64748b">状态</div>
            <div style="font-size: 14px; font-weight: 600; margin-top: 4px">{{ customer.status }}</div>
          </div>
          <div style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px">
            <div style="font-size: 11px; color: #64748b">风险</div>
            <div style="font-size: 14px; font-weight: 600; margin-top: 4px">{{ riskLabel(customer.riskLevel) }}</div>
          </div>
          <div style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px">
            <div style="font-size: 11px; color: #64748b">阶段推进</div>
            <div style="font-size: 14px; font-weight: 600; margin-top: 4px">{{ stageRate(customer.stage) }}%</div>
          </div>
        </div>

        <div style="margin-top: 24px">
          <div style="font-size: 15px; font-weight: 700; margin-bottom: 6px">主要问题</div>
          <div style="font-size: 13px; line-height: 1.7; color: #334155">{{ customer.issue || "未填写" }}</div>
          <div style="font-size: 15px; font-weight: 700; margin: 16px 0 6px">康复目标</div>
          <div style="font-size: 13px; line-height: 1.7; color: #334155">{{ customer.goal || "未填写" }}</div>
          <template v-if="customer.summary">
            <div style="font-size: 15px; font-weight: 700; margin: 16px 0 6px">概况</div>
            <div style="font-size: 13px; line-height: 1.7; color: #334155">{{ customer.summary }}</div>
          </template>
          <div v-if="customer.tags.length" style="margin-top: 16px; display: flex; flex-wrap: wrap; gap: 6px">
            <span
              v-for="t in customer.tags"
              :key="t"
              style="background: #f1f5f9; color: #475569; font-size: 12px; padding: 3px 10px; border-radius: 999px"
              >{{ t }}</span
            >
          </div>
        </div>

        <div style="margin-top: 28px">
          <div style="font-size: 15px; font-weight: 700; margin-bottom: 12px">
            跟进时间线（共 {{ customer.followups.length }} 条）
          </div>
          <div v-if="customer.followups.length === 0" style="font-size: 13px; color: #94a3b8">暂无跟进记录</div>
          <div
            v-for="f in customer.followups"
            :key="f.id"
            style="border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 12px"
          >
            <div style="display: flex; justify-content: space-between; font-size: 12px; color: #64748b">
              <span style="font-weight: 700; color: #0ea5e9">{{ f.type }}</span>
              <span>{{ f.date }}</span>
            </div>
            <div style="font-size: 14px; font-weight: 600; margin-top: 6px">{{ f.summary }}</div>
            <div v-if="f.progress" style="font-size: 12px; color: #334155; margin-top: 6px">
              <b>本次进展：</b>{{ f.progress }}
            </div>
            <div v-if="f.attention" style="font-size: 12px; color: #334155; margin-top: 4px">
              <b>需关注：</b>{{ f.attention }}
            </div>
            <div v-if="f.feeling" style="font-size: 12px; color: #334155; margin-top: 4px">
              <b>客户反馈：</b>{{ f.feeling }}
            </div>
            <div v-if="f.plan" style="font-size: 12px; color: #334155; margin-top: 4px">
              <b>下一步：</b>{{ f.plan }}
            </div>
          </div>
        </div>
      </section>
    </div>

    <Sheet v-model:open="drawerOpen" title="新增跟进记录" :description="`为 ${customer.name} 记录本次跟进`">
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label>日期</Label>
            <Input v-model="form.date" type="date" />
          </div>
          <div class="space-y-1.5">
            <Label>类型</Label>
            <Select
              v-model="form.type"
              :options="[
                { value: '训练复盘', label: '训练复盘' },
                { value: '康复评估', label: '康复评估' },
                { value: '回访沟通', label: '回访沟通' },
                { value: '续费跟进', label: '续费跟进' },
                { value: '风险关怀', label: '风险关怀' },
              ]"
            />
          </div>
        </div>
        <div class="space-y-1.5">
          <Label>摘要</Label>
          <Textarea v-model="form.summary" placeholder="本次跟进的核心结论" />
        </div>
        <div class="space-y-1.5">
          <Label>本次进展</Label>
          <Textarea v-model="form.progress" placeholder="客户改善了什么、达成了哪些目标" />
        </div>
        <div class="space-y-1.5">
          <Label>需关注</Label>
          <Textarea v-model="form.attention" placeholder="风险点、需要团队注意的事项" />
        </div>
        <div class="space-y-1.5">
          <Label>客户反馈</Label>
          <Textarea v-model="form.feeling" placeholder="客户的主观感受" />
        </div>
        <div class="space-y-1.5">
          <Label>下一步计划</Label>
          <Textarea v-model="form.plan" placeholder="后续要做什么" />
        </div>
      </div>
      <template #footer>
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="drawerOpen = false">取消</Button>
          <Button variant="brand" @click="submit">保存跟进</Button>
        </div>
      </template>
    </Sheet>
  </div>
</template>
