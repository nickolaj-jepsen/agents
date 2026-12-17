import { expect, test } from "vitest";
import { parseListing, parseTree } from "../mods/notes/listing.js";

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

test("a tree's listing is each folder's entries by its path, for the folders it went through", () => {
  // Two levels listed: the root's entries, and those of the folders one level down.
  const folders = parseTree(
    [
      "d\t1700000000\tplans",
      "f\t1700000001\tloose.md",
      "d\t1700000002\tempty",
      "f\t1700000003\tplans/a.md",
      "d\t1700000004\tplans/deep",
      "",
    ].join("\n"),
    "/s",
    2,
  );
  expect(folders.get("/s")?.map((e) => e.name)).toEqual(["plans", "loose.md", "empty"]);
  expect(folders.get("/s/plans")).toEqual([
    { name: "a.md", kind: "file", mtimeMs: 1_700_000_003_000 },
    { name: "deep", kind: "dir", mtimeMs: 1_700_000_004_000 },
  ]);
  // A folder the listing went through that holds nothing is empty.
  expect(folders.get("/s/empty")).toEqual([]);
  // One at the depth was not gone into: it is not empty, and a walk lists it itself.
  expect(folders.has("/s/plans/deep")).toBe(false);
});
