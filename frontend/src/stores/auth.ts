import { defineStore } from "pinia";
import { ref, computed, watch } from "vue";
import type { Role } from "@/lib/seeds";
import * as authApi from "@/api/auth";

export const AUTH_KEY = "rehab_scrm_auth_v1";
type SessionStatus = "idle" | "checking" | "authenticated" | "anonymous";

export interface SessionUser {
  id: string;
  account: string;
  name: string;
  title: string;
  role: Role;
}

export const useAuthStore = defineStore("auth", () => {
  const user = ref<SessionUser | null>(null);
  const status = ref<SessionStatus>("idle");
  let sessionCheck: Promise<boolean> | null = null;

  const isChecking = computed(() => status.value === "checking");
  const isAuthenticated = computed(() => Boolean(user.value) && status.value === "authenticated");
  const role = computed<Role | null>(() => user.value?.role ?? null);

  function setSession(nextUser: SessionUser | null) {
    user.value = nextUser;
    status.value = nextUser ? "authenticated" : "anonymous";
  }

  function clear() {
    user.value = null;
    status.value = "anonymous";
  }

  function hydrate() {
    try {
      const cached = localStorage.getItem(AUTH_KEY);
      if (!cached) return;
      const parsed = JSON.parse(cached);
      if (parsed && parsed.user) {
        user.value = parsed.user;
      }
    } catch {
      /* ignore */
    }
  }

  async function verifySession() {
    if (sessionCheck) return sessionCheck;
    status.value = "checking";
    sessionCheck = authApi
      .session()
      .then((result) => {
        setSession(result.user);
        return true;
      })
      .catch(() => {
        clear();
        return false;
      })
      .finally(() => {
        sessionCheck = null;
      });
    return sessionCheck;
  }

  async function ensureSession() {
    hydrate();
    if (status.value === "authenticated") return true;
    return verifySession();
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

  return { user, status, role, isChecking, isAuthenticated, setSession, clear, hydrate, verifySession, ensureSession };
});
