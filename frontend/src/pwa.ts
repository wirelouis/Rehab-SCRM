/**
 * 注册 vite-plugin-pwa 生成的 service worker。
 * 在 dev 环境下 vite-plugin-pwa 已禁用，但保留 try/catch 以应对 SSR 或测试场景。
 */
import { registerSW } from "virtual:pwa-register";

export function registerPwa(opts: { onUpdate?: () => void; onOffline?: () => void } = {}) {
  if (typeof window === "undefined") return;
  try {
    registerSW({
      immediate: true,
      onNeedRefresh() {
        opts.onUpdate?.();
      },
      onOfflineReady() {
        opts.onOffline?.();
      },
    });
  } catch (err) {
    console.warn("[pwa] register failed", err);
  }
}
