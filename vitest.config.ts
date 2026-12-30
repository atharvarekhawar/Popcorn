import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Emulator tests need `npm run test:rules`; keep plain `npm test` fast and offline.
    exclude: ["**/node_modules/**", "tests/emulator/**"],
  },
});
