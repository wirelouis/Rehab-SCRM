<script setup lang="ts">
import { computed } from "vue";
import { cn } from "@/lib/utils";

const props = withDefaults(
  defineProps<{
    class?: string;
    hover?: boolean;
    interactive?: boolean;
  }>(),
  {
    class: "",
    hover: false,
    interactive: false,
  }
);

const classes = computed(() =>
  cn(
    "min-w-0 shadow-[var(--shadow-card)] rounded-2xl border border-border bg-card text-card-foreground transition-colors duration-normal",
    props.hover && "hover:border-foreground/10",
    props.interactive && "cursor-pointer hover:border-foreground/20",
    props.class
  )
);
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
