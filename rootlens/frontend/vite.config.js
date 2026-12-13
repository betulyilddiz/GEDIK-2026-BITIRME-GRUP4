import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Development only: with VITE_ANALYZER_URL=/api the dev server forwards /api/* to the analyzer,
// so a second dev port works even though the analyzer's CORS list only allows :5173.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: process.env.ROOTLENS_PROXY_TARGET || "http://localhost:8002",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
