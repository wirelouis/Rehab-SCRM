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
  <Card :class="cn('relative overflow-hidden group', props.class)" hover>
    <span :class="['absolute left-0 top-0 h-1.5 w-full transition-all duration-normal group-hover:h-2', accentBar]" />
    <div class="p-8">
      <div class="text-xs font-bold uppercase tracking-widest text-muted-foreground">{{ label }}</div>
      <div
        class="mt-5 font-heading text-4xl font-black tracking-tight text-foreground transition-transform duration-fast group-hover:scale-110"
      >
        {{ value }}
      </div>
      <div v-if="hint" class="mt-4 text-xs text-muted-foreground leading-relaxed">{{ hint }}</div>
    </div>
  </Card>
</template>
