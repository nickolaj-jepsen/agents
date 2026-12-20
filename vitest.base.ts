// Shared vitest config for packages whose specs live under `src/**/*.spec.ts`.
// Plain object with no imports so the root keeps turbo as its sole dependency.
export default {
  // Turbo runs every package's specs and type-checks at once: on a small runner a 1–4 s spec can pass 5 s.
  test: { include: ["src/**/*.spec.ts"], testTimeout: 20_000 },
};
