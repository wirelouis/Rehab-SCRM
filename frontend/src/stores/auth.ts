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
  const token = ref<string>(""); // Keep for backward compatibility, but unused

  const isAuthenticated = computed(() => Boolean(user.value));
  const role = computed<Role | null>(() => user.value?.role ?? null);

  function setSession(nextUser: SessionUser | null, nextToken: string) {
    user.value = nextUser;
    token.value = nextToken; // Store token for backward compatibility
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
      if (parsed && parsed.user) {
        user.value = parsed.user;
        // Token no longer stored in localStorage - now in HttpOnly cookie
      }
    } catch {
      /* ignore */
    }
  }

  watch(
    user,
    () => {
      try {
        if (user.value) {
          // Only store user info, not token
          localStorage.setItem(AUTH_KEY, JSON.stringify({ user: user.value }));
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
