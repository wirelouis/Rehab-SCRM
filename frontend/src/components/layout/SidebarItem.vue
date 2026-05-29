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
        'group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
        active ? 'bg-brand-soft text-brand' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        collapsed && 'justify-center'
      )
    "
  >
    <component :is="icon" class="h-4 w-4 shrink-0" />
    <span v-if="!collapsed" class="truncate">{{ label }}</span>
  </RouterLink>
</template>
