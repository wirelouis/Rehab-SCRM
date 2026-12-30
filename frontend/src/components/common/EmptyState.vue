<script setup lang="ts">
import { Inbox } from "lucide-vue-next";

defineProps<{ title?: string; description?: string }>();
</script>

<template>
  <div
    class="animate-fade-in-up flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/90 bg-muted/25 px-6 py-10 text-center"
  >
    <div
      class="flex h-11 w-11 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground shadow-sm"
    >
      <Inbox class="h-5 w-5" aria-hidden="true" />
    </div>
    <div class="space-y-1">
      <p class="text-sm font-medium text-foreground">{{ title || "暂无数据" }}</p>
      <p v-if="description" class="mx-auto max-w-sm text-xs leading-relaxed text-muted-foreground">{{ description }}</p>
    </div>
    <slot />
  </div>
</template>
