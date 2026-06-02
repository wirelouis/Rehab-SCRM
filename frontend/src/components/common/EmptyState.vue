<script setup lang="ts">
import { Inbox } from "lucide-vue-next";

defineProps<{ title?: string; description?: string }>();
</script>

<template>
  <div
    class="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border bg-muted/30 px-8 py-12 text-center animate-fade-in"
  >
    <div
      class="rounded-full bg-muted p-4 text-muted-foreground transition-all duration-300 hover:scale-110 animate-bounce-subtle"
    >
      <Inbox class="h-6 w-6" />
    </div>
    <div class="space-y-2">
      <p class="text-sm font-semibold text-foreground">{{ title || "暂无数据" }}</p>
      <p v-if="description" class="text-xs text-muted-foreground leading-relaxed max-w-xs">{{ description }}</p>
    </div>
    <slot />
  </div>
</template>
