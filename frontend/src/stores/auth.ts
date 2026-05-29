import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import type { Role } from "@/lib/seeds";

const AUTH_KEY = "rehab_scrm_auth_v1";

export interface SessionUser {
  id: string;
  account: string;
  name: string;
  title: string;
  role: Role;
}

export const useAuthStore = defineStore("auth", () => {
  const user = ref<SessionUser | null>(null);
  const token = ref<string>("");

  const isAuthenticated = computed(() => Boolean(user.value && token.value));
  const role = computed<Role | null>(() => user.value?.role ?? null);

  function setSession(nextUser: SessionUser | null, nextToken: string) {
    user.value = nextUser;
    token.value = nextToken;
  }

  function clear() {
    user.value = null;
    token.value = "";
  }

  function hydrate() {
    try {
      const cached = localStorage.getItem(AUTH_KEY);
      if (!cached) return;
      const parsed = JSON.parse(cached);
      if (parsed && parsed.user && parsed.token) {
        user.value = parsed.user;
        token.value = parsed.token;
      }
    } catch {
      /* ignore */
    }
  }

  watch(
    [user, token],
    () => {
      try {
        if (user.value && token.value) {
          localStorage.setItem(AUTH_KEY, JSON.stringify({ user: user.value, token: token.value }));
        } else {
          localStorage.removeItem(AUTH_KEY);
        }
      } catch {
        /* ignore */
      }
    },
    { deep: true }
  );

  return { user, token, role, isAuthenticated, setSession, clear, hydrate };
});
