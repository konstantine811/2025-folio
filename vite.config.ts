import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";
import glsl from "vite-plugin-glsl";
import { resolveAppVersion } from "./scripts/app-version.mjs";
import { localKimodo } from "./scripts/kimodo/server.mjs";

const appVersion = resolveAppVersion();

// https://vite.dev/config/
export default defineConfig({
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(appVersion),
  },
  optimizeDeps: {
    include: ["simplex-noise"],
  },
  plugins: [
    localKimodo(),
    react(),
    tailwindcss(),
    glsl(),
    VitePWA({
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5MB
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Keep the lightweight portfolio from downloading every game and lab on install.
        globPatterns: ["logo.svg"],
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /^\/assets\/.+-[\w-]{8,}\.(js|css)$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "folio-bundles",
              expiration: { maxEntries: 180, maxAgeSeconds: 30 * 24 * 60 * 60 },
            },
          },
          {
            urlPattern: ({ request }) => request.mode === "navigate",
            handler: "NetworkOnly",
          },
        ],
        // Без мініфікації workbox-бандла через terser: у великих білдах інколи падає
        // «Unfinished hook action(s) on exit: (terser) renderChunk» при generateSW.
        mode: "development",
      },
      registerType: "autoUpdate",
      manifest: {
        name: "Костянтин Абрамкін · Обрій",
        short_name: "Обрій",
        description: "Інтерактивні карти та 3D-сайти Костянтина Абрамкіна",
        theme_color: "#080b10",
        background_color: "#080b10",
        display: "browser",
        scope: "/",
        start_url: "/?source=pwa",
        icons: [
          {
            src: "logo-3d.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "logo-3d.png",
            sizes: "512x512",
            type: "image/png",
          },
        ],
      },
    }),
  ],
  worker: {
    format: "es",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "@components": path.resolve(__dirname, "src/components"),
      "@assets": path.resolve(__dirname, "src/assets"),
      "@config": path.resolve(__dirname, "src/config"),
      "@hooks": path.resolve(__dirname, "src/hooks"),
      "@storage": path.resolve(__dirname, "src/storage"),
      "@services": path.resolve(__dirname, "src/services"),
      "@utils": path.resolve(__dirname, "src/utils"),
      "@custom-types": path.resolve(__dirname, "src/types"),
    },
  },
  server: {
    fs: {
      strict: false,
    },
    host: "0.0.0.0", // Listen on all network interfaces
    port: 5173, // Or any other available port
  },
  build: {
    rollupOptions: {
      input: "/index.html",
    },
  },
});
