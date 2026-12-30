<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";
import { Check } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
const workspace = useWorkspaceStore();
const router = useRouter();
const ui = useUIStore();
const steps = computed(() => {
  const state = workspace.onboarding;
  const ready = Boolean(
    state.permissionsReviewedAt &&
    (!state.permissionsChangedAt || Date.parse(state.permissionsReviewedAt) >= Date.parse(state.permissionsChangedAt))
  );
  return [
    {
      title: "机构信息",
      done: Boolean(workspace.meta.clinicName.trim() && workspace.sync.workspaceCode),
      path: "/settings?section=meta",
    },
    { title: "团队账号", done: workspace.teamMembers.length > 1, path: "/users?action=new" },
    { title: "角色权限", done: ready, path: "/settings?section=permissions&guide=1" },
    { title: "客户建档", done: workspace.customerOverview.total > 0, path: "/customers?action=new" },
    {
      title: "任务创建",
      done: workspace.taskOverview.openCount + workspace.taskOverview.doneCount > 0,
      path: "/tasks?action=new",
    },
    { title: "确认完成", done: Boolean(state.completedAt), path: "" },
  ];
});
const completed = computed(() => steps.value.filter((s) => s.done).length);
const next = computed(() => steps.value.findIndex((s) => !s.done));
defineExpose({ completed });
async function proceed(i: number) {
  const step = steps.value[i];
  if (step.path) {
    await router.push(step.done ? step.path.replace("?action=new", "") : step.path);
    return;
  }
  if (next.value !== i) return;
  try {
    await workspace.markOnboardingCompleted();
    ui.flash("基础配置已完成", "success");
  } catch {
    ui.flash("配置未保存，请重试", "danger");
  }
}
</script>
<template>
  <section class="setup-sheet reveal reveal-d2" aria-label="首次配置引导">
    <div class="setup-head">
      <div class="setup-title-row">
        <h2 class="setup-title">首次配置引导</h2>
        <span class="setup-progress-meta"
          >已完成 <strong>{{ completed }} / 6</strong></span
        >
      </div>
      <div
        class="rail-wrap"
        role="progressbar"
        aria-label="配置进度"
        aria-valuemin="0"
        aria-valuemax="6"
        :aria-valuenow="completed"
      >
        <div class="rail-fill" :style="{ width: (completed / 6) * 100 + '%' }" />
      </div>
    </div>
    <ul class="setup-list">
      <li
        v-for="(step, i) in steps"
        :key="step.title"
        class="setup-row"
        :class="{ 'is-done': step.done, 'is-next': i === next }"
      >
        <span class="step-check" aria-hidden="true"><Check /></span>
        <span class="step-index">0{{ i + 1 }}</span>
        <div class="step-body">
          <div class="step-name">{{ step.title }}</div>
        </div>
        <span class="step-status">{{ step.done ? "已完成" : i === 5 ? "待确认" : "待配置" }}</span>
        <button
          class="step-btn"
          :aria-label="step.title + (step.done ? '，已完成，查看' : i === 5 ? '，去确认' : '，去配置')"
          :disabled="i === 5 && next !== i"
          @click="proceed(i)"
        >
          {{ step.done ? "查看" : i === 5 ? "去确认" : "去配置" }}
        </button>
      </li>
    </ul>
  </section>
</template>
