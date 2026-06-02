<script setup lang="ts">
import { reactive, ref } from "vue";
import { useRouter, useRoute } from "vue-router";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import * as authApi from "@/api/auth";
import { ApiError, NoBackendError } from "@/api/client";
import Card from "@/components/ui/Card.vue";
import Button from "@/components/ui/Button.vue";
import Input from "@/components/ui/Input.vue";
import Label from "@/components/ui/Label.vue";

const router = useRouter();
const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const ui = useUIStore();

const form = reactive({
  account: "boss",
  password: "boss123456",
  apiBase: workspace.sync.apiBase || "/api",
  workspaceCode: workspace.sync.workspaceCode || "rehab-jingan-001",
});
const submitting = ref(false);
const error = ref("");

const quickAccounts = [
  { label: "门店老板", account: "boss", password: "boss123456" },
  { label: "运营主管", account: "ops", password: "ops123456" },
  { label: "治疗师", account: "therapist", password: "therapist123" },
];

function pick(account: string, password: string) {
  form.account = account;
  form.password = password;
}

async function submit() {
  submitting.value = true;
  error.value = "";
  try {
    workspace.setSyncBase(form.apiBase, form.workspaceCode);
    const result = await authApi.login(form.account, form.password, form.workspaceCode);
    auth.setSession(result.user, result.token);
    await workspace.pullFromBackend();
    const target = (route.query.redirect as string) || "/dashboard";
    router.push(target);
    ui.flash(`欢迎回来，${result.user.name}`, "success");
  } catch (e) {
    if (e instanceof NoBackendError) {
      error.value = "未配置后端地址。请填写 API Base。";
    } else if (e instanceof ApiError) {
      error.value = e.message || "登录失败";
    } else {
      error.value = "网络异常，请重试";
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="grid w-full max-w-5xl gap-8 lg:grid-cols-[1.2fr_1fr]">
    <div class="hidden flex-col justify-between rounded-2xl border bg-card p-12 shadow-sm lg:flex animate-fade-in">
      <div class="flex items-center gap-3">
        <div
          class="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-brand-foreground font-bold text-base shadow-sm"
        >
          R
        </div>
        <span class="text-base font-bold tracking-tight">Rehab SCRM</span>
      </div>
      <div class="space-y-6">
        <h1 class="text-4xl font-bold leading-tight tracking-tight">康复门店的客户管理后台</h1>
        <p class="text-base leading-relaxed text-muted-foreground">
          覆盖建档、跟进、续费、风险预警全流程。多角色协作，端到端记录治疗师/运营动作，沉淀客户关系资产。
        </p>
        <ul class="space-y-3 text-sm text-muted-foreground">
          <li class="flex items-start gap-3 transition-all duration-200 hover:translate-x-1">
            <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span class="leading-relaxed">客户档案：症状、目标、阶段、风险一站可见</span>
          </li>
          <li class="flex items-start gap-3 transition-all duration-200 hover:translate-x-1">
            <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span class="leading-relaxed">任务系统：完成即生成下一任务，跟进不断流</span>
          </li>
          <li class="flex items-start gap-3 transition-all duration-200 hover:translate-x-1">
            <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span class="leading-relaxed">权限矩阵：老板/运营/治疗师各看各的画面</span>
          </li>
        </ul>
      </div>
      <p class="text-xs text-muted-foreground">© 2026 Rehab SCRM</p>
    </div>

    <Card class="p-10 shadow-sm animate-fade-in" style="animation-delay: 100ms">
      <div class="space-y-2">
        <h2 class="text-2xl font-bold tracking-tight">登录</h2>
        <p class="text-sm text-muted-foreground leading-relaxed">使用门店账号登录工作台</p>
      </div>

      <form class="mt-8 space-y-5" @submit.prevent="submit">
        <div class="space-y-2">
          <Label for="login-account">账号</Label>
          <Input id="login-account" v-model="form.account" placeholder="请输入账号" autocomplete="username" />
        </div>
        <div class="space-y-2">
          <Label for="login-password">密码</Label>
          <Input
            id="login-password"
            v-model="form.password"
            type="password"
            placeholder="请输入密码"
            autocomplete="current-password"
          />
        </div>
        <div class="grid grid-cols-2 gap-4">
          <div class="space-y-2">
            <Label for="login-api">API Base</Label>
            <Input id="login-api" v-model="form.apiBase" placeholder="/api 或 http://127.0.0.1:3030" />
          </div>
          <div class="space-y-2">
            <Label for="login-code">门店编码</Label>
            <Input id="login-code" v-model="form.workspaceCode" placeholder="workspace code" />
          </div>
        </div>
        <div
          v-if="error"
          role="alert"
          class="rounded-xl bg-[hsl(var(--danger))]/10 border border-[hsl(var(--danger))]/20 px-4 py-3 text-sm text-[hsl(var(--danger))] font-medium animate-scale-in"
        >
          {{ error }}
        </div>
        <Button type="submit" variant="brand" size="lg" :disabled="submitting" :aria-busy="submitting" class="w-full">
          {{ submitting ? "登录中..." : "登录" }}
        </Button>
      </form>

      <div class="mt-8 space-y-3">
        <p class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">快速登录（开发种子账号）</p>
        <div class="grid gap-2">
          <button
            v-for="acc in quickAccounts"
            :key="acc.account"
            type="button"
            class="flex items-center justify-between rounded-xl border border-border bg-background px-4 py-3 text-left text-sm transition-all duration-200 hover:bg-muted hover:border-muted-foreground/20 hover:shadow-sm"
            @click="pick(acc.account, acc.password)"
          >
            <span class="font-semibold">{{ acc.label }}</span>
            <span class="text-xs text-muted-foreground">{{ acc.account }} / {{ acc.password }}</span>
          </button>
        </div>
      </div>
    </Card>
  </div>
</template>
