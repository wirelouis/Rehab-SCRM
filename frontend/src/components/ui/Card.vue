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
    "rounded-2xl border bg-card text-card-foreground shadow-sm transition-all duration-200",
    props.hover && "hover:shadow-md hover:-translate-y-0.5",
    props.interactive && "cursor-pointer hover:border-muted-foreground/20",
    props.class
  )
);
</script>

<template>
  <div :class="classes"><slot /></div>
</template>
