<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vue-router";
import { Menu } from "lucide-vue-next";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { roleMeta } from "@/lib/seeds";
import ThemeToggle from "./ThemeToggle.vue";
import Badge from "@/components/ui/Badge.vue";

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const ui = useUIStore();

const pageTitle = computed(() => (route.meta.title as string) || "");

const syncIndicator = computed(() => {
  if (workspace.sync.backendConnected) return { tone: "ok" as const, label: "已同步" };
  return { tone: "slate" as const, label: "本地" };
});
</script>

<template>
  <header
    class="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/80 px-4 backdrop-blur sm:px-6"
    role="banner"
  >
    <div class="flex min-w-0 items-center gap-2">
      <button
        type="button"
        class="-ml-1 rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
        aria-label="打开菜单"
        @click="ui.toggleMobileSidebar()"
      >
        <Menu class="h-5 w-5" aria-hidden="true" />
      </button>
      <div class="min-w-0">
        <h1 class="truncate text-base font-semibold tracking-tight text-foreground">{{ pageTitle }}</h1>
        <p v-if="auth.role" class="hidden text-[11px] text-muted-foreground sm:block">
          {{ roleMeta[auth.role].label }} · {{ auth.user?.name }}
        </p>
      </div>
    </div>
    <div class="flex shrink-0 items-center gap-2 sm:gap-3" role="toolbar" aria-label="状态与设置">
      <Badge :tone="syncIndicator.tone" :aria-label="`同步状态：${syncIndicator.label}`">
        <span
          class="mr-1 inline-block h-1.5 w-1.5 rounded-full"
          :class="syncIndicator.tone === 'ok' ? 'bg-[hsl(var(--ok))]' : 'bg-muted-foreground'"
          aria-hidden="true"
        />
        {{ syncIndicator.label }}
      </Badge>
      <ThemeToggle />
    </div>
  </header>
</template>
