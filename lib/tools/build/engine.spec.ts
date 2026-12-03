import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { CLAUDE_CODE } from "./engine.ts";

const bin = process.env.CLAUDE_BIN;

// Only `nix develop .#full` holds Claude Code; the default shell has none to ask. CI's gate runs
// in `.#full`, so there a missing `CLAUDE_BIN` fails rather than skipping the pin's only guard.
it.skipIf(!bin && !process.env.CI)("asks for the Claude Code the flake pins", () => {
  expect(bin, "CLAUDE_BIN is unset: run the gate in `nix develop .#full`").toBeTruthy();
  const config = mkdtempSync(join(tmpdir(), "engine-spec-"));
  try {
    const out = execFileSync(bin!, ["--version"], {
      encoding: "utf8",
      env: { ...process.env, CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_NO_FLICKER: "1" },
    });
    expect(out.trim().split(" ")[0]).toBe(CLAUDE_CODE);
  } finally {
    rmSync(config, { recursive: true, force: true });
  }
});
