<script setup lang="ts">
import { computed, useAttrs } from "vue";
import { cn } from "@/lib/utils";

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue?: string | number;
  options: { value: string | number; label: string }[];
  placeholder?: string;
  class?: string;
}>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const attrs = useAttrs();

const classes = computed(() =>
  cn(
    "h-10 w-full rounded-lg border border-input bg-background pl-3 pr-9 text-sm appearance-none bg-no-repeat bg-[length:14px_14px] bg-[position:right_12px_center] hover:border-muted-foreground/40 transition-colors duration-normal focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50",
    props.class
  )
);

const arrowStyle = {
  backgroundImage:
    "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polyline points='6 9 12 15 18 9'/></svg>\")",
};

function onChange(event: Event) {
  emit("update:modelValue", (event.target as HTMLSelectElement).value);
}
</script>

<template>
  <select v-bind="attrs" :value="modelValue" :class="classes" :style="arrowStyle" @change="onChange">
    <option v-if="placeholder" value="" disabled>{{ placeholder }}</option>
    <option v-for="opt in options" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
  </select>
</template>
