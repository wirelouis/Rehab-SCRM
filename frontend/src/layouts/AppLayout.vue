<script setup lang="ts">
import { watch } from "vue";
import { RouterView, useRoute } from "vue-router";
import Sidebar from "@/components/layout/Sidebar.vue";
import Topbar from "@/components/layout/Topbar.vue";
import ErrorBoundary from "@/components/common/ErrorBoundary.vue";
import { useUIStore } from "@/stores/ui";

const ui = useUIStore();
const route = useRoute();

// 移动端：路由变化后收起侧栏
watch(
  () => route.fullPath,
  () => ui.closeMobileSidebar()
);
</script>

<template>
  <div class="app-shell">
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
        class="drawer-backdrop is-open"
        aria-hidden="true"
        @click="ui.closeMobileSidebar()"
      />
    </Transition>

    <Sidebar />

    <div class="main-wrap">
      <Topbar />
      <main id="main-content" class="workspace" tabindex="-1">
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
