<script setup lang="ts">
import { Inbox } from "lucide-vue-next";

defineProps<{ title?: string; description?: string }>();
</script>

<template>
  <div
    class="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-muted/30 px-6 py-10 text-center"
  >
    <div class="rounded-full bg-muted p-3 text-muted-foreground">
      <Inbox class="h-5 w-5" />
    </div>
    <div class="space-y-1">
      <p class="text-sm font-medium text-foreground">{{ title || "暂无数据" }}</p>
      <p v-if="description" class="text-xs text-muted-foreground">{{ description }}</p>
    </div>
    <slot />
  </div>
</template>
