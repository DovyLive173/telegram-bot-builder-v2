import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import mkcert from "vite-plugin-mkcert";
import tailwindcss from "@tailwindcss/vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // mkcert provides HTTPS for local Telegram preview via cloudflared/ngrok
    mkcert(),
  ],
  base: "/",
  server: {
    https: true,
    host: true,
    port: 5173,
  },
  build: {
    target: "es2020",
    sourcemap: true, // for Sentry sourcemap upload
    rollupOptions: {
      output: {
        manualChunks: {
          "telegram-ui": ["@telegram-apps/telegram-ui"],
          "react-vendor": ["react", "react-dom"],
        },
      },
    },
  },
});
