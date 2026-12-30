<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { Menu, Sun, Moon } from "lucide-vue-next";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";
import { useUIStore } from "@/stores/ui";
import { roleMeta } from "@/lib/seeds";
import ThemeToggle from "./ThemeToggle.vue";
const themeOpen = ref(false);

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const ui = useUIStore();

const pageTitle = computed(() => (route.meta.title as string) || "");
</script>

<template>
  <header class="topbar">
    <div class="topbar-left">
      <button class="menu-toggle" aria-label="打开导航菜单" @click="ui.toggleMobileSidebar()">
        <Menu :size="18" />
      </button>
      <span class="topbar-title">{{ pageTitle }}</span>
      <span v-if="!workspace.sync.backendConnected" class="status-pill">本地</span>
    </div>
    <div class="topbar-right">
      <div
        class="relative"
        @keydown.esc="themeOpen = false"
        @focusout="!($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) && (themeOpen = false)"
      >
        <button class="theme-btn" :aria-expanded="themeOpen" aria-label="切换主题" @click="themeOpen = !themeOpen">
          <component :is="ui.resolvedTheme === 'dark' ? Sun : Moon" /><span class="theme-label"
            >{{ ui.resolvedTheme === "dark" ? "浅色" : "深色" }}主题</span
          >
        </button>
        <ThemeToggle v-if="themeOpen" class="absolute right-0 top-full mt-1 z-20" @click="themeOpen = false" />
      </div>
      <div class="role-badge" :title="auth.user?.name">
        <span class="role-avatar">{{ auth.role === "owner" ? "管" : auth.user?.name?.slice(0, 1) }}</span>
        <span class="role-text">{{
          auth.role === "owner" ? "管理员" : auth.role ? roleMeta[auth.role].label : ""
        }}</span>
      </div>
    </div>
  </header>
</template>
