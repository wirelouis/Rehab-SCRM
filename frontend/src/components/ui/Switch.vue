<script setup lang="ts">
import { cn } from "@/lib/utils";

const props = withDefaults(defineProps<{ modelValue?: boolean; disabled?: boolean; class?: string }>(), {
  modelValue: false,
  disabled: false,
  class: "",
});
const emit = defineEmits<{ (e: "update:modelValue", value: boolean): void }>();

function toggle() {
  if (props.disabled) return;
  emit("update:modelValue", !props.modelValue);
}
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :disabled="disabled"
    :class="
      cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        modelValue ? 'bg-brand' : 'bg-muted-foreground/30',
        props.class
      )
    "
    @click="toggle"
  >
    <span
      :class="
        cn(
          'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ease-spring',
          modelValue ? 'translate-x-4' : 'translate-x-0.5'
        )
      "
    />
  </button>
</template>
