<script setup lang="ts">
import { computed } from "vue";
import { Sun, Moon, MonitorSmartphone } from "lucide-vue-next";
import { useUIStore } from "@/stores/ui";
import type { ThemeMode } from "@/lib/seeds";
import { cn } from "@/lib/utils";

const ui = useUIStore();

const options: { mode: ThemeMode; icon: any; label: string }[] = [
  { mode: "light", icon: Sun, label: "浅色" },
  { mode: "dark", icon: Moon, label: "深色" },
  { mode: "system", icon: MonitorSmartphone, label: "跟随系统" },
];

const current = computed(() => ui.themeMode);
</script>

<template>
  <div
    class="inline-flex items-center gap-0.5 rounded-lg border border-border bg-card p-0.5"
    role="radiogroup"
    aria-label="主题切换"
  >
    <button
      v-for="opt in options"
      :key="opt.mode"
      type="button"
      role="radio"
      :aria-checked="current === opt.mode"
      :aria-label="opt.label"
      :title="opt.label"
      :class="
        cn(
          'flex h-7 w-7 items-center justify-center rounded-md transition-colors active:scale-95',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          current === opt.mode ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
        )
      "
      @click="ui.setThemeMode(opt.mode)"
    >
      <component :is="opt.icon" class="h-3.5 w-3.5 transition-transform duration-fast" aria-hidden="true" />
    </button>
  </div>
</template>
