<script setup lang="ts">
import { Check } from "lucide-vue-next";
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
    role="checkbox"
    :aria-checked="modelValue"
    :disabled="disabled"
    :class="
      cn(
        'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50',
        modelValue
          ? 'border-brand bg-brand text-brand-foreground'
          : 'border-slate-300 bg-background hover:border-brand/60 dark:border-slate-600',
        props.class
      )
    "
    @click="toggle"
  >
    <Check v-if="modelValue" class="h-3 w-3 animate-scale-in" stroke-width="3" />
  </button>
</template>
