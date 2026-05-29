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
    class="pointer-events-none fixed right-4 top-4 z-[100] flex w-80 max-w-[90vw] flex-col gap-2"
    role="region"
    aria-label="通知"
    aria-live="polite"
  >
    <TransitionGroup
      enter-active-class="transition duration-200"
      leave-active-class="transition duration-200"
      enter-from-class="-translate-y-2 opacity-0"
      leave-to-class="-translate-y-2 opacity-0"
    >
      <div
        v-for="flash in ui.flashes"
        :key="flash.id"
        :class="[
          'pointer-events-auto flex items-start gap-3 rounded-xl border bg-card px-4 py-3 shadow-md',
          tones[flash.type],
        ]"
        :role="flash.type === 'danger' ? 'alert' : 'status'"
      >
        <component :is="icons[flash.type]" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p class="flex-1 text-sm leading-snug text-foreground">{{ flash.text }}</p>
        <button
          type="button"
          class="rounded p-0.5 text-muted-foreground hover:text-foreground"
          aria-label="关闭通知"
          @click="ui.dismissFlash(flash.id)"
        >
          <X class="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>
