<script setup lang="ts">
import { computed } from "vue";
import Card from "@/components/ui/Card.vue";
import { cn } from "@/lib/utils";

const props = defineProps<{
  label: string;
  value: string | number;
  hint?: string;
  trend?: "up" | "down" | "flat";
  tone?: "brand" | "ok" | "warn" | "danger" | "violet" | "slate";
  class?: string;
}>();

const accentBar = computed(() => {
  switch (props.tone) {
    case "ok":
      return "bg-[hsl(var(--ok))]";
    case "warn":
      return "bg-[hsl(var(--warn))]";
    case "danger":
      return "bg-[hsl(var(--danger))]";
    case "violet":
      return "bg-[hsl(262_75%_60%)]";
    case "slate":
      return "bg-muted-foreground/40";
    case "brand":
    default:
      return "bg-brand";
  }
});
</script>

<template>
  <Card :class="cn('relative overflow-hidden', props.class)">
    <span :class="['absolute left-0 top-0 h-1 w-full', accentBar]" />
    <div class="p-5">
      <div class="text-xs font-medium uppercase tracking-wide text-muted-foreground">{{ label }}</div>
      <div class="mt-3 text-2xl font-semibold tracking-tight text-foreground">{{ value }}</div>
      <div v-if="hint" class="mt-2 text-xs text-muted-foreground leading-relaxed">{{ hint }}</div>
    </div>
  </Card>
</template>
