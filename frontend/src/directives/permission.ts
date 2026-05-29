import type { Directive, DirectiveBinding } from "vue";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceStore } from "@/stores/workspace";

type Mode = "hide" | "disable";

interface PermissionValue {
  perm: string | string[];
  mode?: Mode;
  any?: boolean;
}

function normalize(binding: DirectiveBinding): PermissionValue | null {
  const v = binding.value;
  if (!v) return null;
  if (typeof v === "string") return { perm: v, mode: "hide", any: false };
  if (Array.isArray(v)) return { perm: v, mode: "hide", any: false };
  if (typeof v === "object") return { perm: v.perm, mode: v.mode || "hide", any: !!v.any };
  return null;
}

function hasPermission(perms: string | string[], any: boolean): boolean {
  const auth = useAuthStore();
  const workspace = useWorkspaceStore();
  if (!auth.role) return false;
  if (auth.role === "owner") return true;
  const list = workspace.permissions[auth.role] || [];
  const required = Array.isArray(perms) ? perms : [perms];
  return any ? required.some((p) => list.includes(p)) : required.every((p) => list.includes(p));
}

function apply(el: HTMLElement, binding: DirectiveBinding) {
  const cfg = normalize(binding);
  if (!cfg) return;
  const allowed = hasPermission(cfg.perm, cfg.any || false);
  if (allowed) {
    el.style.removeProperty("display");
    el.removeAttribute("aria-disabled");
    if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) {
      el.disabled = false;
    }
    return;
  }
  if (cfg.mode === "disable") {
    el.setAttribute("aria-disabled", "true");
    el.style.opacity = "0.5";
    el.style.cursor = "not-allowed";
    if (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) {
      el.disabled = true;
    }
  } else {
    el.style.display = "none";
  }
}

export const permission: Directive<HTMLElement> = {
  mounted: apply,
  updated: apply,
};
