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
        'group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all duration-fast',
        active
          ? 'bg-brand-soft text-brand shadow-sm'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground hover:translate-x-0.5',
        collapsed && 'justify-center px-2'
      )
    "
  >
    <span
      v-if="active && !collapsed"
      class="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-brand transition-all duration-fast"
    />
    <component :is="icon" :class="cn('h-4 w-4 shrink-0 transition-transform duration-fast', active && 'scale-110')" />
    <span v-if="!collapsed" class="truncate">{{ label }}</span>
  </RouterLink>
</template>
