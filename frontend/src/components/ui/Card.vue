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
    hover: false,
    interactive: false,
  }
);

const classes = computed(() =>
  cn(
    "rounded-2xl border border-border bg-card text-card-foreground shadow-md transition-all duration-fast",
    props.hover && "hover:shadow-lg hover:-translate-y-1",
    props.interactive && "cursor-pointer hover:border-brand/40 hover:shadow-brand/10",
    props.class
  )
);
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
