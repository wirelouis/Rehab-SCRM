<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { X } from "lucide-vue-next";
import { cn } from "@/lib/utils";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    description?: string;
    width?: string;
    closeOnOutside?: boolean;
    closeOnEscape?: boolean;
    class?: string;
  }>(),
  {
    title: "",
    description: "",
    width: "min(560px, calc(100vw - 32px))",
    closeOnOutside: true,
    closeOnEscape: true,
    class: "",
  }
);

const emit = defineEmits<{ (e: "update:open", value: boolean): void }>();

const panelRef = ref<HTMLElement | null>(null);
const previouslyFocused = ref<HTMLElement | null>(null);

function close() {
  emit("update:open", false);
}

function onKeydown(event: KeyboardEvent) {
  if (!props.open) return;
  if (event.key === "Escape" && props.closeOnEscape) {
    close();
    return;
  }
  if (event.key === "Tab" && panelRef.value) {
    // 简易焦点陷阱：Tab 到尾后回到首，Shift+Tab 到首后回到尾
    const focusables = panelRef.value.querySelectorAll<HTMLElement>(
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
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  document.body.style.overflow = "";
});

watch(
  () => props.open,
  async (value) => {
    document.body.style.overflow = value ? "hidden" : "";
    if (value) {
      previouslyFocused.value = document.activeElement as HTMLElement | null;
      await nextTick();
      panelRef.value?.focus();
    } else if (previouslyFocused.value) {
      previouslyFocused.value.focus();
      previouslyFocused.value = null;
    }
  }
);

const panelClass = computed(() =>
  cn(
    "fixed top-0 right-0 bottom-0 z-50 flex flex-col bg-card border-l border-border shadow-xl",
    "transition-transform duration-200 ease-out",
    "focus:outline-none",
    props.class
  )
);
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-opacity duration-200"
      leave-active-class="transition-opacity duration-200"
      enter-from-class="opacity-0"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm"
        aria-hidden="true"
        @click="closeOnOutside && close()"
      />
    </Transition>
    <Transition
      enter-active-class="transition-transform duration-200 ease-out"
      leave-active-class="transition-transform duration-200 ease-out"
      enter-from-class="translate-x-full"
      leave-to-class="translate-x-full"
    >
      <aside
        v-if="open"
        ref="panelRef"
        :class="panelClass"
        :style="{ width }"
        role="dialog"
        aria-modal="true"
        :aria-label="title || '侧边面板'"
        tabindex="-1"
      >
        <header class="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
          <div class="min-w-0">
            <h3 v-if="title" class="text-base font-medium leading-tight">{{ title }}</h3>
            <p v-if="description" class="mt-1 text-xs text-muted-foreground">{{ description }}</p>
          </div>
          <button
            type="button"
            class="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            aria-label="关闭"
            @click="close"
          >
            <X class="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div class="flex-1 overflow-y-auto px-6 py-5">
          <slot />
        </div>
        <footer v-if="$slots.footer" class="border-t border-border px-6 py-4">
          <slot name="footer" />
        </footer>
      </aside>
    </Transition>
  </Teleport>
</template>
