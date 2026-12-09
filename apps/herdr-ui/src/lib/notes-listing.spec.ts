import { expect, test } from "vitest";
import { parseListing } from "../mods/notes/listing.js";

// The Notes tab's host lists a folder with one shell command, and this is how its output is read.
// The store's script, the walk and the shelf are `@agents/notes`, with their own specs.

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
