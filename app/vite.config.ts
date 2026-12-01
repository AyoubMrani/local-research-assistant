declare const process: { env: Record<string, string | undefined> }; // Node global (no @types/node needed)
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      // PHD_API_PORT lets a development engine run next to an installed copy of the app (which uses 47821)
      "/api": { target: `http://127.0.0.1:${process.env.PHD_API_PORT ?? 47821}`, changeOrigin: true },
    },
  },
});
