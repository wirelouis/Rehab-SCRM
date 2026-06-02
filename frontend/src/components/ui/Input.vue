<script setup lang="ts">
import { computed, useAttrs } from "vue";
import { cn } from "@/lib/utils";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue?: string | number; class?: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const attrs = useAttrs();

const classes = computed(() =>
  cn(
    "flex h-10 w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm transition-all duration-200 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 hover:border-muted-foreground/30",
    props.class
  )
);

function onInput(event: Event) {
  emit("update:modelValue", (event.target as HTMLInputElement).value);
}
</script>

<template>
  <input v-bind="attrs" :value="modelValue" :class="classes" @input="onInput" />
</template>
