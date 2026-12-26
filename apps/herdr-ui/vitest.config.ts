// Fast unit and artifact specs only. Live Herdr GUI specs (`src/e2e/**/*.e2e.ts`) run through
// `vitest.herdr.config.ts` (`pnpm turbo run test:herdr --filter=@nickolaj-jepsen/herdr-ui`).
export default {
  test: { include: ["src/lib/**/*.spec.ts"], testTimeout: 20_000 },
};
