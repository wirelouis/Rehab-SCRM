<script setup lang="ts">
import { cn } from "@/lib/utils";
import { computed } from "vue";
const props = defineProps<{ class?: string }>();
const classes = computed(() => cn("h-px w-full bg-border", props.class));
</script>

<template>
  <div role="separator" :class="classes" />
</template>
