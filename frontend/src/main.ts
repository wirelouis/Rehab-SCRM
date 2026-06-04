import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { router } from "./router";
import { i18n } from "./locales";
import { useUIStore } from "./stores/ui";
import { useAuthStore } from "./stores/auth";
import { useWorkspaceStore } from "./stores/workspace";
import { registerPwa } from "./pwa";
import { permission } from "./directives/permission";
import "./styles/globals.css";

async function bootstrap() {
  const app = createApp(App);
  const pinia = createPinia();
  app.use(pinia);

  const workspace = useWorkspaceStore();
  workspace.load();

  const ui = useUIStore();
  ui.bootstrapTheme();

  const auth = useAuthStore();
  auth.hydrate();
  const hasSession = await auth.verifySession();
  if (hasSession) {
    try {
      await workspace.pullFromBackend();
    } catch {
      workspace.data.sync.backendConnected = true;
      ui.flash("远程数据加载失败，请刷新页面或联系管理员", "danger");
    }
  }

  app.use(router);
  app.use(i18n);
  app.directive("permission", permission);
  app.mount("#app");

  registerPwa({
    onUpdate: () => ui.flash("发现新版本，刷新页面即可启用", "info"),
    onOffline: () => ui.flash("已具备离线使用能力", "success"),
  });
}

void bootstrap();
