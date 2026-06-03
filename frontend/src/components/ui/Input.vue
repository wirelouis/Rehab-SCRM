<script setup lang="ts">
import { computed, useAttrs } from "vue";
import { cn } from "@/lib/utils";

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue?: string | number;
  class?: string;
  error?: string;
  success?: boolean;
}>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const attrs = useAttrs();

const classes = computed(() =>
  cn(
    "flex h-10 w-full rounded-xl border bg-background px-3.5 py-2 text-sm transition-all duration-fast placeholder:text-muted-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
    !props.error &&
      !props.success &&
      "border-input hover:border-muted-foreground/30 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20",
    props.error && "border-danger focus-visible:border-danger focus-visible:ring-2 focus-visible:ring-danger/20",
    props.success && "border-ok focus-visible:border-ok focus-visible:ring-2 focus-visible:ring-ok/20",
    props.class
  )
);

function onInput(event: Event) {
  emit("update:modelValue", (event.target as HTMLInputElement).value);
}
</script>

<template>
  <div class="space-y-1.5">
    <input v-bind="attrs" :value="modelValue" :class="classes" @input="onInput" />
    <p v-if="error" class="text-xs text-danger animate-scale-in">{{ error }}</p>
  </div>
</template>
