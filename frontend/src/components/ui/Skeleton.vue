<script setup lang="ts">
import { computed } from "vue";
import { cn } from "@/lib/utils";

const props = withDefaults(
  defineProps<{
    class?: string;
    variant?: "default" | "circle" | "text";
  }>(),
  {
    class: "",
    variant: "default",
  }
);

const classes = computed(() =>
  cn(
    "animate-pulse bg-muted",
    props.variant === "default" && "rounded-lg",
    props.variant === "circle" && "rounded-full",
    props.variant === "text" && "h-4 rounded",
    props.class
  )
);
</script>

<template>
  <div :class="classes" />
</template>
