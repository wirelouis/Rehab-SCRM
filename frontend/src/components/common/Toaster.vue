<script setup lang="ts">
import { useUIStore } from "@/stores/ui";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-vue-next";

const ui = useUIStore();

const icons = {
  success: CheckCircle2,
  danger: AlertCircle,
  info: Info,
};
const tones = {
  success: "border-[hsl(var(--ok))]/30 bg-[hsl(var(--ok))]/12 text-[hsl(var(--ok))]",
  danger: "border-[hsl(var(--danger))]/30 bg-[hsl(var(--danger))]/12 text-[hsl(var(--danger))]",
  info: "border-brand/30 bg-brand-soft text-brand",
};
</script>

<template>
  <div
    class="pointer-events-none fixed right-4 top-4 z-[100] flex w-80 max-w-[90vw] flex-col gap-3"
    role="region"
    aria-label="通知"
    aria-live="polite"
  >
    <TransitionGroup
      enter-active-class="transition-all duration-200 ease-out"
      leave-active-class="transition-all duration-150 ease-out"
      enter-from-class="translate-x-full opacity-0 scale-95"
      leave-to-class="translate-x-full opacity-0 scale-95"
    >
      <div
        v-for="flash in ui.flashes"
        :key="flash.id"
        :class="[
          'pointer-events-auto flex items-start gap-3 rounded-xl border bg-card px-4 py-3.5 backdrop-blur-sm transition-all duration-normal',
          tones[flash.type],
        ]"
        :role="flash.type === 'danger' ? 'alert' : 'status'"
      >
        <component :is="icons[flash.type]" class="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
        <p class="flex-1 text-sm font-medium leading-relaxed text-foreground">{{ flash.text }}</p>
        <button
          type="button"
          class="rounded-lg p-1 text-muted-foreground transition-all duration-fast hover:bg-muted-foreground/10 hover:text-foreground hover:scale-110"
          aria-label="关闭通知"
          @click="ui.dismissFlash(flash.id)"
        >
          <X class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
@media (prefers-reduced-motion: reduce) {
  .transition-all {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
