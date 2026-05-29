<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from "vue";
import { X } from "lucide-vue-next";
import { cn } from "@/lib/utils";

const props = withDefaults(
  defineProps<{
    open: boolean;
    title?: string;
    description?: string;
    width?: string;
    class?: string;
  }>(),
  { width: "min(560px, calc(100vw - 32px))" }
);

const emit = defineEmits<{ (e: "update:open", value: boolean): void }>();

function close() {
  emit("update:open", false);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape" && props.open) close();
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));

watch(
  () => props.open,
  (value) => {
    document.body.style.overflow = value ? "hidden" : "";
  }
);

const panelClass = computed(() =>
  cn(
    "fixed top-0 right-0 bottom-0 z-50 flex flex-col bg-card border-l border-border shadow-xl",
    "transition-transform duration-200 ease-out",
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
      <div v-if="open" class="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" @click="close" />
    </Transition>
    <Transition
      enter-active-class="transition-transform duration-200 ease-out"
      leave-active-class="transition-transform duration-200 ease-out"
      enter-from-class="translate-x-full"
      leave-to-class="translate-x-full"
    >
      <aside v-if="open" :class="panelClass" :style="{ width }" role="dialog" aria-modal="true">
        <header class="flex items-start justify-between gap-3 border-b border-border px-6 py-4">
          <div class="min-w-0">
            <h3 v-if="title" class="text-base font-semibold leading-tight">{{ title }}</h3>
            <p v-if="description" class="mt-1 text-xs text-muted-foreground">{{ description }}</p>
          </div>
          <button
            type="button"
            class="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            @click="close"
          >
            <X class="h-4 w-4" />
            <span class="sr-only">关闭</span>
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
