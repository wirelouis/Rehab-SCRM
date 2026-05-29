<script setup lang="ts">
defineProps<{ title: string; description?: string }>();
</script>

<template>
  <div class="flex items-end justify-between gap-4 pb-4">
    <div class="min-w-0">
      <h2 class="text-lg font-semibold tracking-tight text-foreground">{{ title }}</h2>
      <p v-if="description" class="mt-1 text-xs text-muted-foreground">{{ description }}</p>
    </div>
    <div v-if="$slots.actions" class="flex shrink-0 items-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
