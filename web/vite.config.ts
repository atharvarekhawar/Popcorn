import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  envDir: "..", // single .env.local at the repo root
  server: { port: 5173, strictPort: true },
  // The main chunk is React + Firebase (~520 kB, needed at once); the Daily SDK and emoji picker load on demand.
  build: { outDir: "dist", target: "chrome116", chunkSizeWarningLimit: 600 },
});
