import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// A string `tsconfigRaw` keeps esbuild off the nearest tsconfig.json; tsc owns those.
export default defineConfig({
  esbuild: { tsconfigRaw: "{}" },
  // Turbo runs every package's specs and type-checks at once: on a small runner a 1–4 s spec can pass 5 s.
  // The kit paints with JSX the engine runs; a spec reads the elements, so it needs no React.
  resolve: {
    alias: {
      "react/jsx-dev-runtime": fileURLToPath(new URL("./src/jsx-stub.ts", import.meta.url)),
    },
  },
  test: { include: ["src/**/*.spec.ts"], testTimeout: 20_000 },
});
