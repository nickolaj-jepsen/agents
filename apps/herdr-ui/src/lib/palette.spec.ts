import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

// The command palette lists what a mod's `mod.json` says; an entry whose command the mod no longer
// handles would open nothing, so each one is held to a `case` of its mod's command loop.

const mods = join(__dirname, "..", "mods");
const entries = readdirSync(mods).flatMap((name) => {
  const json = JSON.parse(readFileSync(join(mods, name, "mod.json"), "utf8"));
  return ((json.palette ?? []) as { title: string; command: string }[]).map((e) => ({
    name,
    ...e,
  }));
});

describe("palette entries", () => {
  test("the four titles are listed", () => {
    expect(entries.map((e) => e.title).sort()).toEqual(
      ["New space", "Next agent that needs you", "Open from…", "Work queue"].sort(),
    );
  });

  test.each(entries)("$title names a command $name handles", ({ name, command }) => {
    expect(command.startsWith(`${name}.`)).toBe(true);
    const entry = ["main.ts", "main.js"].map((f) => join(mods, name, f)).find(existsSync)!;
    const source = readFileSync(entry, "utf8");
    expect(source).toContain(`case ${JSON.stringify(command.slice(name.length + 1))}:`);
  });
});
