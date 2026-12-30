<script setup lang="ts">
import { computed, useAttrs } from "vue";
import { cn } from "@/lib/utils";

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue?: string; class?: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const attrs = useAttrs();

const classes = computed(() =>
  cn(
    "flex min-h-[88px] w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm transition-colors placeholder:text-muted-foreground hover:border-muted-foreground/40 focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50",
    props.class
  )
);

function onInput(event: Event) {
  emit("update:modelValue", (event.target as HTMLTextAreaElement).value);
}
</script>

<template>
  <textarea v-bind="attrs" :value="modelValue" :class="classes" @input="onInput" />
</template>
