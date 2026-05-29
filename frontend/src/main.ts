import { createApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { router } from "./router";
import { useUIStore } from "./stores/ui";
import "./styles/globals.css";

const app = createApp(App);
app.use(createPinia());
app.use(router);

const ui = useUIStore();
ui.bootstrapTheme();

app.mount("#app");
