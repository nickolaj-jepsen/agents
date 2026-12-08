import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { agentBin, pi } from "./harness.ts";

afterEach(() => vi.unstubAllEnvs());

test("Claude uses the supplied Nix binary", () => {
  vi.stubEnv("CLAUDE_BIN", "/nix/store/pinned-claude/bin/claude");
  expect(agentBin("claude")).toBe("/nix/store/pinned-claude/bin/claude");
  expect(agentBin("pi")).not.toBe(process.env.CLAUDE_BIN);
});

test("hermetic Claude requires an explicit binary, never PATH or stale npm", () => {
  vi.stubEnv("CLAUDE_BIN", undefined);
  expect(() => agentBin("claude")).toThrow("nix develop .#full");
});

test("a hermetic pi is kept from fd and rg, and a recording's finds them", () => {
  const tools = mkdtempSync(join(tmpdir(), "harness-path-"));
  const runDir = mkdtempSync(join(tmpdir(), "harness-run-"));
  try {
    for (const name of ["fd", "rg", "git"]) writeFileSync(join(tools, name), "", { mode: 0o755 });
    vi.stubEnv("PATH", tools);
    const start = { hermetic: true, turns: [] };
    const size = { cols: 80, rows: 24 };
    const run = { runDir, cwd: runDir };

    const hidden = pi.launch(run, start, size).env?.PATH ?? "";
    expect(hidden.split(":").flatMap((dir) => readdirSync(dir))).toEqual(["git"]);

    // No PATH of its own: the session keeps this process's, which is where the tools are.
    expect(pi.launch(run, { ...start, searchTools: true }, size).env?.PATH).toBeUndefined();
  } finally {
    rmSync(tools, { recursive: true, force: true });
    rmSync(runDir, { recursive: true, force: true });
  }
});
