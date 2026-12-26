import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CONFIG_ENV, LEGACY_CONFIG_ENV, NEUTRAL } from "../lib/config.ts";
import { loadConfig, reportConfig } from "./config.ts";

const dirs: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "footer-config-"));
  dirs.push(dir);
  return dir;
};

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("loadConfig", () => {
  it("returns the neutral config when neither env var is set", () => {
    expect(loadConfig({})).toEqual({ config: NEUTRAL, problems: [] });
  });

  it("loads $PI_FOOTER_CONFIG and prefers it over $PI_CHROME_CONFIG", () => {
    const dir = tempDir();
    const primary = join(dir, "footer.json");
    const legacy = join(dir, "chrome.json");
    writeFileSync(primary, JSON.stringify({ roles: { effort: "warning" }, watched: ["openai"] }));
    writeFileSync(legacy, JSON.stringify({ roles: { effort: "error" } }));

    const loaded = loadConfig({ [CONFIG_ENV]: primary, [LEGACY_CONFIG_ENV]: legacy });
    expect(loaded.source).toBe(primary);
    expect(loaded.variable).toBe(CONFIG_ENV);
    expect(loaded.problems).toEqual([]);
    expect(loaded.config.roles.effort).toBe("warning");
    expect(loaded.config.watched).toEqual(["openai"]);
  });

  it("falls back to $PI_CHROME_CONFIG when $PI_FOOTER_CONFIG is unset", () => {
    const dir = tempDir();
    const legacy = join(dir, "chrome.json");
    writeFileSync(legacy, JSON.stringify({ names: { "claude-sonnet": "sonnet" } }));

    const loaded = loadConfig({ [LEGACY_CONFIG_ENV]: legacy });
    expect(loaded.source).toBe(legacy);
    expect(loaded.variable).toBe(LEGACY_CONFIG_ENV);
    expect(loaded.problems).toEqual([]);
    expect(loaded.config.names).toEqual({ "claude-sonnet": "sonnet" });
  });

  it("falls back to NEUTRAL and records a problem when the file cannot be read", () => {
    const missing = join(tempDir(), "missing.json");
    const loaded = loadConfig({ [CONFIG_ENV]: missing });
    expect(loaded.config).toEqual(NEUTRAL);
    expect(loaded.source).toBe(missing);
    expect(loaded.variable).toBe(CONFIG_ENV);
    expect(loaded.problems).toHaveLength(1);
    expect(loaded.problems[0]?.where).toBe("");
    expect(loaded.problems[0]?.problem).toContain("cannot be read:");
  });
});

describe("reportConfig", () => {
  it("formats each problem using source, variable, or CONFIG_ENV fallback", () => {
    const seen: { text: string; kind: string }[] = [];
    const ctx = {
      ui: { notify: (text: string, kind: string) => seen.push({ text, kind }) },
    } as unknown as ExtensionContext;

    reportConfig(ctx, {
      config: NEUTRAL,
      source: "/etc/footer.json",
      variable: CONFIG_ENV,
      problems: [
        { where: "roles.effort", problem: "invalid role" },
        { where: "", problem: "cannot be read: ENOENT" },
      ],
    });
    reportConfig(ctx, {
      config: NEUTRAL,
      problems: [{ where: "watched", problem: "expected a list of words" }],
    });

    expect(seen).toEqual([
      { text: "footer: /etc/footer.json roles.effort: invalid role", kind: "warning" },
      { text: "footer: /etc/footer.json cannot be read: ENOENT", kind: "warning" },
      { text: `footer: ${CONFIG_ENV} watched: expected a list of words`, kind: "warning" },
    ]);
  });
});
