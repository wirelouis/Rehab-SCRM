<script setup lang="ts">
import { cn } from "@/lib/utils";

const props = defineProps<{
  label: string;
  value: string | number;
  hint?: string;
  unit?: string;
  trend?: "up" | "down" | "flat";
  tone?: "brand" | "ok" | "warn" | "danger" | "violet" | "slate";
  class?: string;
}>();
</script>
<template>
  <div :class="cn('metric-tile', props.class)">
    <div class="metric-label">
      <span>{{ label }}</span
      ><span
        class="metric-dot"
        :class="{ 'is-today': tone === 'brand', 'is-overdue': unit ? label.includes('逾期') : tone === 'danger' }"
        aria-hidden="true"
      />
    </div>
    <div class="metric-value">
      {{ value }}<span v-if="unit" class="metric-unit">{{ unit }}</span>
    </div>
    <div v-if="hint" class="text-xs text-muted-foreground">{{ hint }}</div>
  </div>
</template>
