import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { parseListing } from "../mods/notes/listing.js";

// What the Notes tab's own files are held to. The store's script, the walk and the shelf under
// `src/mods/notes/` are the notes plugin's code with its types stripped, written by
// `scripts/notes-core.js`: these say so is still true, and that the host's listing is read right.

const app = fileURLToPath(new URL("../..", import.meta.url));
const root = fileURLToPath(new URL("../../../..", import.meta.url));
const generator = join(app, "scripts", "notes-core.js");
/** The formatter the generator runs, which decides what the committed bytes are. */
const oxfmt = join(root, "lib", "tools", "lint", "node_modules", ".bin", "oxfmt");

describe.skipIf(!existsSync(oxfmt))("the notes plugin's code, as the tab ships it", () => {
  test("the files the mod ships are what the plugin's sources say", async () => {
    // The generator formats with oxfmt, the same formatter `pnpm fmt` runs, so a run that finds
    // nothing stale is also a run `fmt:check` agrees with.
    const { stale } = (await import(generator)) as { stale: () => string[] };
    expect(stale()).toEqual([]);
  });
});

test("a folder's listing is read as a walk's entries: kind, time and name", () => {
  const listing = parseListing(
    [
      "d\t1700000000\tplans",
      "f\t1700000000.75\tloose.md",
      "l\t1700000001\tlatest.md",
      "f\t1700000002\tname\twith a tab.md",
      "",
    ].join("\n"),
  );
  expect(listing).toEqual([
    { name: "plans", kind: "dir", mtimeMs: 1_700_000_000_000 },
    { name: "loose.md", kind: "file", mtimeMs: 1_700_000_000_750 },
    // A link is not followed by a walk, so it is neither a file nor a folder here.
    { name: "latest.md", kind: "other", mtimeMs: 1_700_000_001_000 },
    { name: "name\twith a tab.md", kind: "file", mtimeMs: 1_700_000_002_000 },
  ]);
});

test("a line with no name, and an empty listing, are no entries", () => {
  expect(parseListing("")).toEqual([]);
  expect(parseListing("d\t1700000000\n")).toEqual([]);
});
