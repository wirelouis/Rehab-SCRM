<script setup lang="ts">
import { RouterLink } from "vue-router";
import { cn } from "@/lib/utils";

defineProps<{
  to: string;
  label: string;
  icon: any;
  active?: boolean;
  collapsed?: boolean;
}>();
</script>

<template>
  <RouterLink
    :to="to"
    :title="collapsed ? label : undefined"
    :class="
      cn(
        'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-normal transition-all duration-normal hover:translate-x-1',
        active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
        collapsed && 'justify-center px-2'
      )
    "
  >
    <span
      class="absolute left-0 h-full w-1 bg-brand rounded-r-full transition-transform duration-200"
      :class="active ? 'scale-y-100' : 'scale-y-0'"
    />
    <component :is="icon" class="h-4 w-4 shrink-0" aria-hidden="true" />
    <span v-if="!collapsed" class="truncate">{{ label }}</span>
  </RouterLink>
</template>
