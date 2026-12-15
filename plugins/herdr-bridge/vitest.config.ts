import { defineConfig } from "vitest/config";

// The labels and what goes in them in the lib, and the pi extension's wiring, over a stand-in `hc`:
// the real one never runs. `test:claude` runs the Claude half's own tests. A string `tsconfigRaw` keeps
// esbuild off the nearest tsconfig.json; tsc owns that.
export default defineConfig({
  esbuild: { tsconfigRaw: "{}" },
  // Turbo runs every package's specs and type-checks at once: on a small runner a 1–4 s spec can pass 5 s.
  test: {
    include: ["src/lib/**/*.spec.ts", "src/pi/**/*.spec.ts"],
    testTimeout: 20_000,
  },
});
