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
  <Card :class="cn('animate-fade-in-up relative overflow-hidden group', props.class)" hover>
    <div class="p-10">
      <div class="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">{{ label }}</div>
      <div class="mt-8 font-heading text-6xl font-extralight tracking-tight text-foreground">
        {{ value }}
      </div>
      <div v-if="hint" class="mt-6 text-xs text-muted-foreground leading-relaxed">{{ hint }}</div>
    </div>
    <div
      :class="[
        'absolute bottom-0 left-0 h-1 w-full transition-all duration-normal origin-bottom',
        accentBar,
        'opacity-40 scale-y-50 group-hover:opacity-100 group-hover:scale-y-100',
      ]"
    />
  </Card>
</template>
