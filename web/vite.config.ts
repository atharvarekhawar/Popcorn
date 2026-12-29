import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: "..", // single .env.local at the repo root
  server: { port: 5173, strictPort: true },
  build: { outDir: "dist", target: "chrome116" },
});
