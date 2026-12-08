import { expect, test } from "vitest";
import { claude, pi } from "./harness.ts";
import { machineConfigUnset } from "./setup.ts";

const parent = { CLAUDE_FOOTER_CONFIG: "/home/me/footer.json", PI_EXA_KEY_FILE: "/k", HOME: "/h" };

test("a session does not inherit the machine's plugin settings from the parent env", () => {
  expect(machineConfigUnset(undefined, parent).sort()).toEqual([
    "CLAUDE_FOOTER_CONFIG",
    "PI_EXA_KEY_FILE",
  ]);
});

test("a setting a scenario sets itself is kept", () => {
  expect(machineConfigUnset({ CLAUDE_FOOTER_CONFIG: "{run}/f.json" }, parent)).toEqual([
    "PI_EXA_KEY_FILE",
  ]);
});

test("the claude and pi launches unset the parent's footer config unless the scenario sets it", () => {
  process.env.CLAUDE_FOOTER_CONFIG = "/home/me/footer.json";
  try {
    const run = { runDir: "/tmp/run", cwd: "/tmp/run/cwd" } as never;
    const size = { cols: 80, rows: 24 };
    for (const harness of [claude, pi]) {
      const bare = harness.launch(run, {} as never, size);
      expect(bare.unset).toContain("CLAUDE_FOOTER_CONFIG");
      const own = harness.launch(
        run,
        { env: { CLAUDE_FOOTER_CONFIG: "{run}/f.json" } } as never,
        size,
      );
      expect(own.unset).not.toContain("CLAUDE_FOOTER_CONFIG");
      expect(own.env.CLAUDE_FOOTER_CONFIG).toBe("/tmp/run/f.json");
    }
  } finally {
    delete process.env.CLAUDE_FOOTER_CONFIG;
  }
});
