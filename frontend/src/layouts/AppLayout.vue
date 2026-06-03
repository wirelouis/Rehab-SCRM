<script setup lang="ts">
import { onMounted, watch } from "vue";
import { RouterView, useRoute } from "vue-router";
import Sidebar from "@/components/layout/Sidebar.vue";
import Topbar from "@/components/layout/Topbar.vue";
import ErrorBoundary from "@/components/common/ErrorBoundary.vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAuthStore } from "@/stores/auth";
import { useUIStore } from "@/stores/ui";

const workspace = useWorkspaceStore();
const auth = useAuthStore();
const ui = useUIStore();
const route = useRoute();

// 移动端：路由变化后收起侧栏
watch(
  () => route.fullPath,
  () => ui.closeMobileSidebar()
);

onMounted(async () => {
  workspace.load();
  auth.hydrate();
  if (auth.token) {
    try {
      const ok = await workspace.pullFromBackend();
      if (ok) ui.flash("已从服务器同步最新数据", "success");
    } catch {
      ui.flash("拉取服务器数据失败，已切换到本地模式", "danger");
    }
  }
});
</script>

<template>
  <div class="flex min-h-screen bg-background">
    <!-- 跳转到主内容（屏幕阅读器友好） -->
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-primary-foreground"
    >
      跳到主内容
    </a>

    <!-- 移动端遮罩 -->
    <Transition
      enter-active-class="transition-opacity duration-200"
      leave-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="ui.mobileSidebarOpen"
        class="fixed inset-0 z-40 bg-black/40 lg:hidden"
        aria-hidden="true"
        @click="ui.closeMobileSidebar()"
      />
    </Transition>

    <Sidebar />

    <div class="flex min-w-0 flex-1 flex-col">
      <Topbar />
      <main id="main-content" class="flex-1 px-4 py-4 sm:px-6 sm:py-6" tabindex="-1">
        <ErrorBoundary>
          <Transition
            mode="out-in"
            enter-active-class="transition-opacity duration-150"
            leave-active-class="transition-opacity duration-150"
            enter-from-class="opacity-0"
            leave-to-class="opacity-0"
          >
            <RouterView />
          </Transition>
        </ErrorBoundary>
      </main>
    </div>
  </div>
</template>
