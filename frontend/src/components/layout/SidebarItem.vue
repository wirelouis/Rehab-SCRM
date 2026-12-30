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
    :aria-label="label"
    :class="cn('nav-item', active && 'is-active', collapsed && 'justify-center')"
  >
    <span v-if="active" class="nav-active-bar" aria-hidden="true" />
    <component :is="icon" aria-hidden="true" />
    <span v-if="!collapsed" class="truncate">{{ label }}</span>
  </RouterLink>
</template>
