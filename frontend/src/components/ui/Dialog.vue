<script setup lang="ts">
import { watch } from "vue";
import { X } from "lucide-vue-next";

const props = defineProps<{
  open: boolean;
  title?: string;
}>();

const emit = defineEmits<{
  (e: "update:open", value: boolean): void;
}>();

function close() {
  emit("update:open", false);
}

// 阻止背景滚动
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
  }
);
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition-opacity duration-200"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @click.self="close">
        <Transition
          enter-active-class="transition-all duration-200"
          enter-from-class="scale-95 opacity-0"
          enter-to-class="scale-100 opacity-100"
          leave-active-class="transition-all duration-150"
          leave-from-class="scale-100 opacity-100"
          leave-to-class="scale-95 opacity-0"
        >
          <div
            v-if="open"
            class="relative w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl"
            @click.stop
          >
            <button
              type="button"
              class="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              @click="close"
            >
              <X class="h-4 w-4" />
            </button>
            <h2 v-if="title" class="mb-4 text-lg font-semibold">{{ title }}</h2>
            <slot />
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>
