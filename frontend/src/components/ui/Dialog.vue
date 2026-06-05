<script setup lang="ts">
import { watch, ref, onMounted, onUnmounted, nextTick } from "vue";
import { X } from "lucide-vue-next";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    closeOnOutside?: boolean;
    closeOnEscape?: boolean;
  }>(),
  {
    title: "",
    closeOnOutside: true,
    closeOnEscape: true,
  }
);

const emit = defineEmits<{
  (e: "update:open", value: boolean): void;
}>();

const dialogRef = ref<HTMLElement | null>(null);
const previouslyFocused = ref<HTMLElement | null>(null);

function close() {
  emit("update:open", false);
}

// Focus trap logic similar to Sheet.vue
function onKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key === "Escape") {
    if (props.closeOnEscape) close();
    return;
  }
  if (event.key === "Tab" && dialogRef.value) {
    const focusables = dialogRef.value.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));

// 阻止背景滚动 + 保存/恢复焦点
watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      previouslyFocused.value = document.activeElement as HTMLElement | null;
      document.body.style.overflow = "hidden";
      await nextTick();
      dialogRef.value?.focus();
    } else {
      document.body.style.overflow = "";
      if (previouslyFocused.value) {
        previouslyFocused.value.focus();
        previouslyFocused.value = null;
      }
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
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        @click.self="props.closeOnOutside && close()"
      >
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
            ref="dialogRef"
            class="relative max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-card p-6 shadow-2xl focus:outline-none"
            role="dialog"
            aria-modal="true"
            :aria-labelledby="title ? 'dialog-title' : undefined"
            tabindex="-1"
            @click.stop
          >
            <button
              type="button"
              class="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label="关闭对话框"
              @click="close"
            >
              <X class="h-4 w-4" aria-hidden="true" />
            </button>
            <h2 v-if="title" id="dialog-title" class="mb-4 text-lg font-medium">{{ title }}</h2>
            <slot />
          </div>
        </Transition>
      </div>
    </Transition>
  </Teleport>
</template>
