import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { VitePWA } from "vite-plugin-pwa";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: projectRoot,
  plugins: [
    vue(),
    VitePWA({
      registerType: "autoUpdate",
      // 开发期不自动注册 SW，避免热更新时的缓存奇景
      devOptions: { enabled: false },
      includeAssets: ["brand-logo.svg", "brand-logo.png"],
      manifest: {
        name: "Rehab-SCRM",
        short_name: "Rehab-SCRM",
        description: "面向康复治疗诊所的多角色 SCRM 协同台",
        theme_color: "#2B5B84",
        background_color: "#f4f6f9",
        display: "standalone",
        start_url: "/",
        scope: "/",
        lang: "zh-CN",
        icons: [
          {
            src: "/brand-logo.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "/brand-logo.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === "image",
            handler: "CacheFirst",
            options: {
              cacheName: "rehab-img",
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3030",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  build: {
    target: "es2020",
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-vue": ["vue", "vue-router", "pinia"],
          "vendor-charts": ["chart.js", "vue-chartjs"],
          "vendor-pdf": ["jspdf", "html2canvas"],
          "vendor-ui": [
            "radix-vue",
            "lucide-vue-next",
            "@vueuse/core",
            "class-variance-authority",
            "clsx",
            "tailwind-merge",
          ],
          "vendor-i18n": ["vue-i18n"],
        },
      },
    },
  },
});
