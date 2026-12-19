import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// API requests go through the dev proxy so the browser keeps one origin;
// in production the SPA is served by the same host that fronts the API.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        // Keep the browser's Host so the API's tenant guard resolves the brand
        // (changeOrigin would rewrite Host to the API target and break it).
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});