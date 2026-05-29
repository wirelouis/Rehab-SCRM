import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { router } from "./router";
import { i18n } from "./locales";
import { useUIStore } from "./stores/ui";
import { registerPwa } from "./pwa";
import { permission } from "./directives/permission";
import "./styles/globals.css";

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.use(i18n);
app.directive("permission", permission);

const ui = useUIStore();
ui.bootstrapTheme();

app.mount("#app");

registerPwa({
  onUpdate: () => ui.flash("发现新版本，刷新页面即可启用", "info"),
  onOffline: () => ui.flash("已具备离线使用能力", "success"),
});
