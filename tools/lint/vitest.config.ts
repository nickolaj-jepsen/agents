import { defineConfig } from "vitest/config";

// A string `tsconfigRaw` keeps esbuild off the nearest tsconfig.json; tsc owns those.
export default defineConfig({
  esbuild: { tsconfigRaw: "{}" },
  // Each case starts an oxlint process, and turbo runs every package's tasks at once.
  test: { include: ["**/*.spec.ts"], testTimeout: 20_000 },
});
