import { defineConfig } from "vitest/config";
export default defineConfig({
  // Database-backed tests (catalog, genres, palettes) run close to vitest's 5s default on the CI runner, and a different
  // one tips over on each run; 20s keeps a slow runner from blocking the deploy without hiding a hung test.
  test: { include: ["tests/**/*.test.ts"], environment: "node", pool: "forks", testTimeout: 20_000 },
});
