// Pure unit check of `scripts/instance.sh` argument validation (no Herdr needed).
// Live instance tests live in `src/e2e/instance.e2e.ts`.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const script = fileURLToPath(new URL("../../scripts/instance.sh", import.meta.url));
const linux = process.platform === "linux";

describe.skipIf(!linux)("instance.sh and its folder's name", () => {
  // `down` matches processes by a line of their environment, so a second line in the name would
  // be a second pattern. This one names a folder nothing runs in.
  test.each(["up", "down", "run"])("%s refuses a name that holds a newline", (command) => {
    let status = 0;
    let out = "";
    try {
      execFileSync(script, [command, "true"], {
        encoding: "utf8",
        stdio: "pipe",
        timeout: 20_000,
        env: { ...process.env, HERDR_INSTANCE: "/tmp/herdr-instance-nobody\nrun" },
      });
    } catch (error) {
      const failed = error as { status?: number; stderr?: string };
      status = failed.status ?? -1;
      out = failed.stderr ?? "";
    }
    expect(status).toBe(1);
    expect(out).toMatch(/must not hold a newline/);
  });
});
