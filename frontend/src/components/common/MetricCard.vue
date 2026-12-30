<script setup lang="ts">
import { computed } from "vue";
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

const isEmpty = computed(() => props.value === 0 || props.value === "0" || props.value === "—" || props.value === "");

const dotToneClass = computed(() => {
  if (isEmpty.value) return "is-muted";
  if (props.tone === "danger") return "is-danger";
  if (props.tone === "warn") return "is-warn";
  if (props.tone === "ok") return "is-ok";
  if (props.tone === "brand" || props.tone === "violet") return "is-brand";
  return "is-muted";
});

const tileToneClass = computed(() => {
  if (isEmpty.value) return "";
  if (props.tone === "danger") return "is-tone-danger";
  if (props.tone === "warn") return "is-tone-warn";
  if (props.tone === "ok") return "is-tone-ok";
  if (props.tone === "brand" || props.tone === "violet") return "is-tone-brand";
  return "";
});
</script>
<template>
  <div :class="cn('metric-tile', tileToneClass, props.class)">
    <div class="metric-label">
      <span>{{ label }}</span>
      <span class="metric-dot" :class="dotToneClass" aria-hidden="true" />
    </div>
    <div class="metric-value">
      {{ value }}<span v-if="unit" class="metric-unit">{{ unit }}</span>
    </div>
    <div v-if="hint" class="metric-hint">{{ hint }}</div>
  </div>
</template>
