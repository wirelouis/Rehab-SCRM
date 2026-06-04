<script setup lang="ts">
import { computed } from "vue";
import { cn } from "@/lib/utils";

const props = withDefaults(
  defineProps<{
    size?: "sm" | "md" | "lg";
    class?: string;
  }>(),
  {
    size: "md",
    class: "",
  }
);

const sizeClasses = {
  sm: "h-4 w-4 border-2",
  md: "h-6 w-6 border-2",
  lg: "h-8 w-8 border-[3px]",
};

const classes = computed(() =>
  cn(
    "inline-block animate-spin rounded-full border-solid border-current border-r-transparent",
    sizeClasses[props.size],
    props.class
  )
);
</script>

<template>
  <div :class="classes" role="status" aria-label="加载中">
    <span class="sr-only">加载中...</span>
  </div>
</template>
