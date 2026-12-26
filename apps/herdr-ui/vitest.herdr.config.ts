// Live Herdr specs (`herdr-app check` + headless-sway GUI tests). Run via:
// `pnpm turbo run test:herdr --filter=@nickolaj-jepsen/herdr-ui`
export default {
  test: { include: ["src/e2e/**/*.e2e.ts"], testTimeout: 120_000 },
};
