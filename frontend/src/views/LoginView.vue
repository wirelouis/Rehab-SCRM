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
  apiBase: workspace.sync.apiBase || "http://127.0.0.1:3030",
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
  <div class="grid w-full max-w-5xl gap-6 lg:grid-cols-[1.2fr_1fr]">
    <div class="hidden flex-col justify-between rounded-2xl border bg-card p-10 lg:flex">
      <div class="flex items-center gap-2">
        <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-brand-foreground font-semibold">
          R
        </div>
        <span class="text-sm font-semibold tracking-tight">Rehab SCRM</span>
      </div>
      <div class="space-y-4">
        <h1 class="text-3xl font-semibold leading-tight tracking-tight">康复门店的客户管理后台</h1>
        <p class="text-sm leading-relaxed text-muted-foreground">
          覆盖建档、跟进、续费、风险预警全流程。多角色协作，端到端记录治疗师/运营动作，沉淀客户关系资产。
        </p>
        <ul class="space-y-2 text-sm text-muted-foreground">
          <li class="flex items-start gap-2">
            <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span>客户档案：症状、目标、阶段、风险一站可见</span>
          </li>
          <li class="flex items-start gap-2">
            <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span>任务系统：完成即生成下一任务，跟进不断流</span>
          </li>
          <li class="flex items-start gap-2">
            <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span>权限矩阵：老板/运营/治疗师各看各的画面</span>
          </li>
        </ul>
      </div>
      <p class="text-xs text-muted-foreground">© 2026 Rehab SCRM</p>
    </div>

    <Card class="p-8">
      <div class="space-y-1">
        <h2 class="text-xl font-semibold tracking-tight">登录</h2>
        <p class="text-xs text-muted-foreground">使用门店账号登录工作台</p>
      </div>

      <form class="mt-6 space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="login-account">账号</Label>
          <Input id="login-account" v-model="form.account" placeholder="请输入账号" autocomplete="username" />
        </div>
        <div class="space-y-1.5">
          <Label for="login-password">密码</Label>
          <Input
            id="login-password"
            v-model="form.password"
            type="password"
            placeholder="请输入密码"
            autocomplete="current-password"
          />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label for="login-api">API Base</Label>
            <Input id="login-api" v-model="form.apiBase" placeholder="http://127.0.0.1:3030" />
          </div>
          <div class="space-y-1.5">
            <Label for="login-code">门店编码</Label>
            <Input id="login-code" v-model="form.workspaceCode" placeholder="workspace code" />
          </div>
        </div>
        <p
          v-if="error"
          role="alert"
          class="rounded-lg bg-[hsl(var(--danger))]/10 px-3 py-2 text-xs text-[hsl(var(--danger))]"
        >
          {{ error }}
        </p>
        <Button type="submit" variant="brand" :disabled="submitting" :aria-busy="submitting" class="w-full">
          {{ submitting ? "登录中..." : "登录" }}
        </Button>
      </form>

      <div class="mt-6 space-y-2">
        <p class="text-[11px] uppercase tracking-wider text-muted-foreground">快速登录（开发种子账号）</p>
        <div class="grid gap-2">
          <button
            v-for="acc in quickAccounts"
            :key="acc.account"
            type="button"
            class="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
            @click="pick(acc.account, acc.password)"
          >
            <span class="font-medium">{{ acc.label }}</span>
            <span class="text-xs text-muted-foreground">{{ acc.account }} / {{ acc.password }}</span>
          </button>
        </div>
      </div>
    </Card>
  </div>
</template>
