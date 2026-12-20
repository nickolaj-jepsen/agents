import { defineConfig } from "vitest/config";

// The driver's own specs: a module against scripted dependencies and real temporary folders, with
// no package built and no agent logged in. Screen tests (`e2e.spec.ts`) pass inline options via `lib/test.ts`.
export default defineConfig({
  test: {
    root: new URL(".", import.meta.url).pathname,
    include: ["lib/**/*.spec.ts"],
    testTimeout: 60_000,
  },
});
