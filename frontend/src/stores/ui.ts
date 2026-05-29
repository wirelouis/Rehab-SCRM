import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import type { ThemeMode } from "@/lib/seeds";

export interface FlashMessage {
  id: string;
  text: string;
  type: "info" | "success" | "danger";
}

const UI_KEY = "rehab_scrm_ui_v1";

function preferredSystemTheme(): "light" | "dark" {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolveTheme(mode: ThemeMode): "light" | "dark" {
  return mode === "system" ? preferredSystemTheme() : mode;
}

function applyTheme(theme: "light" | "dark") {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
}

export const useUIStore = defineStore("ui", () => {
  const themeMode = ref<ThemeMode>("system");
  const sidebarCollapsed = ref(false);
  const mobileSidebarOpen = ref(false);
  const flashes = ref<FlashMessage[]>([]);

  const resolvedTheme = computed(() => resolveTheme(themeMode.value));

  function setThemeMode(mode: ThemeMode) {
    themeMode.value = mode;
    applyTheme(resolveTheme(mode));
  }

  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value;
  }

  function toggleMobileSidebar() {
    mobileSidebarOpen.value = !mobileSidebarOpen.value;
  }

  function closeMobileSidebar() {
    mobileSidebarOpen.value = false;
  }

  function flash(text: string, type: FlashMessage["type"] = "info") {
    const id = Math.random().toString(36).slice(2, 10);
    flashes.value.push({ id, text, type });
    setTimeout(() => {
      flashes.value = flashes.value.filter((item) => item.id !== id);
    }, 3200);
  }

  function dismissFlash(id: string) {
    flashes.value = flashes.value.filter((item) => item.id !== id);
  }

  function bootstrapTheme() {
    try {
      const cached = localStorage.getItem(UI_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.themeMode === "light" || parsed.themeMode === "dark" || parsed.themeMode === "system") {
          themeMode.value = parsed.themeMode;
        }
        if (typeof parsed.sidebarCollapsed === "boolean") {
          sidebarCollapsed.value = parsed.sidebarCollapsed;
        }
      }
    } catch {
      /* ignore */
    }
    applyTheme(resolveTheme(themeMode.value));

    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (media) {
      media.addEventListener("change", () => {
        if (themeMode.value === "system") applyTheme(resolveTheme("system"));
      });
    }
  }

  watch(
    [themeMode, sidebarCollapsed],
    () => {
      try {
        localStorage.setItem(
          UI_KEY,
          JSON.stringify({ themeMode: themeMode.value, sidebarCollapsed: sidebarCollapsed.value })
        );
      } catch {
        /* ignore */
      }
    },
    { deep: false }
  );

  return {
    themeMode,
    sidebarCollapsed,
    mobileSidebarOpen,
    flashes,
    resolvedTheme,
    setThemeMode,
    toggleSidebar,
    toggleMobileSidebar,
    closeMobileSidebar,
    flash,
    dismissFlash,
    bootstrapTheme,
  };
});
