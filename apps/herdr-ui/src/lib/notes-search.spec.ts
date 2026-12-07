import { expect, test } from "vitest";
import { MAX_READ_BYTES } from "../mods/notes/hand.js";
import { matchRanges } from "../mods/notes/mark.js";
import { shelve } from "../mods/notes/shelf.js";
import { MAX_SCAN, pathOf, searchNotes } from "../mods/notes/work.js";

// The search over a repository's store: a note is found by its path without being read, and by its
// text otherwise — with a bound on how many notes are read, and one read at all, since a store is
// shared by every worktree and can hold thousands of files.

// What this spec reads of a store's shelf, and what it hands the steps: they are plain JavaScript,
// which Herdr loads as it is, so the shapes are named here rather than inferred.
type Entry = { path: string; mtimeMs: number };
type Note = { id: string; name: string; file: string; kind: "markdown" | "html"; at: number };
type Group = { label: string; notes: Note[]; artefacts: number; isMemory?: boolean };
const shelfOf = shelve as unknown as (root: string, entries: Entry[]) => Group[];
const search = searchNotes as unknown as (input: {
  groups: Group[];
  query: string;
  read: (note: Note) => Promise<string | undefined>;
  maxScan?: number;
}) => Promise<{
  hits: { note: Note; group: Group; path: string; where: "name" | "content"; snippet?: string }[];
  scanned: number;
  held: boolean;
}>;

const STORE = "/data/agents/store/shop-1a2b3c4d";
const now = 10_000_000;
const at = (path: string, ago = 0): Entry => ({ path, mtimeMs: now - ago });

const groups = (entries: Entry[]) => shelfOf(STORE, entries);

const reader = (texts: Record<string, string>) => {
  const read: string[] = [];
  const fn = async (note: { file: string }) => {
    read.push(note.file);
    if (!(note.file in texts)) throw new Error("gone");
    return texts[note.file];
  };
  return { read, fn };
};

test("a note is found by its name, and found in its text when the name does not hold it", async () => {
  const shelf = groups([
    at("plans/retry-after.md"),
    at("plans/budget.md", 1000),
    at("reports/audit.md", 2000),
  ]);
  const texts = {
    [`${STORE}/plans/retry-after.md`]: "# Retry\n\nExponential backoff, up to five tries.\n",
    [`${STORE}/plans/budget.md`]: "# Budget\n\nNothing to see.\n",
    [`${STORE}/reports/audit.md`]: "# Audit\n\nThe backoff is the problem.\n",
  };
  const { fn, read } = reader(texts);
  const found = await search({ groups: shelf, query: "BACKOFF", read: fn });

  expect(found.hits.map((hit) => [hit.path, hit.where])).toEqual([
    ["plans/retry-after.md", "content"],
    ["reports/audit.md", "content"],
  ]);
  expect(found.hits[0]?.snippet).toBe("Exponential backoff, up to five tries.");
  // Every note was read once: a name match needs nothing, and a text match is the read itself.
  expect(read).toHaveLength(3);

  const named = await search({ groups: shelf, query: "budget", read: reader(texts).fn });
  expect(named.hits.map((hit) => [hit.path, hit.where])).toEqual([["plans/budget.md", "name"]]);
});

test("the match in a long line is kept in view, cut to a snippet", async () => {
  const shelf = groups([at("reports/long.md")]);
  const row = `${"a".repeat(400)} the answer is 42 ${"b".repeat(400)}`;
  const { fn } = reader({ [`${STORE}/reports/long.md`]: `${row}\n` });
  const found = await search({ groups: shelf, query: "answer", read: fn });
  const snippet = found.hits[0]?.snippet ?? "";
  expect(snippet).toContain("the answer is 42");
  expect(snippet.startsWith("…")).toBe(true);
  expect(snippet.endsWith("…")).toBe(true);
  expect(snippet.length).toBeLessThan(160);
});

test("a match in an indented line is shown with its indent taken off and its own words", async () => {
  const shelf = groups([at("plans/step.md")]);
  // An indented list item: the row drawn is the trimmed one.
  const { fn } = reader({ [`${STORE}/plans/step.md`]: "  1. Retry with backoff at once.\n" });
  expect((await search({ groups: shelf, query: "backoff", read: fn })).hits[0]?.snippet).toBe(
    "1. Retry with backoff at once.",
  );
  // A line indented deeper than a snippet is long: the window is measured on the drawn row, so the
  // match is in it — where the file's own columns would have put the window 200 characters later.
  const deep = reader({
    [`${STORE}/plans/step.md`]: `${" ".repeat(200)}backoff ${"z".repeat(400)}\n`,
  });
  const snippet = (await search({ groups: shelf, query: "backoff", read: deep.fn })).hits[0]
    ?.snippet as string;
  expect(snippet.startsWith("backoff")).toBe(true);
  expect(snippet.endsWith("…")).toBe(true);
  // And a match well into a long row is centred, as before.
  const far = reader({
    [`${STORE}/plans/step.md`]: `${"z".repeat(300)} backoff ${"z".repeat(300)}\n`,
  });
  const middle = (await search({ groups: shelf, query: "backoff", read: far.fn })).hits[0]
    ?.snippet as string;
  expect(middle.startsWith("…")).toBe(true);
  expect(middle.endsWith("…")).toBe(true);
  expect(Math.abs(middle.indexOf("backoff") - middle.length / 2)).toBeLessThan(12);
});

test("only so many notes are read, and one too large is left to its name", async () => {
  const entries = Array.from({ length: MAX_SCAN + 3 }, (_, i) => at(`plans/n${i}.md`, i));
  const shelf = groups(entries);
  const texts: Record<string, string> = {};
  for (const entry of entries) texts[`${STORE}/${entry.path}`] = "nothing here\n";
  // One huge note among them: the reader would not show it, so the search does not read it.
  const huge = `${STORE}/plans/n0.md`;
  texts[huge] = "x".repeat(MAX_READ_BYTES + 1);
  const { fn, read } = reader(texts);
  const found = await search({ groups: shelf, query: "zzz", read: fn });
  expect(found.hits).toEqual([]);
  expect(found.scanned).toBe(MAX_SCAN);
  // The huge note was read to be looked at, and its text was not searched: the reader would not
  // show it either.
  expect(read).toHaveLength(MAX_SCAN);
  expect(read).toContain(huge);
  // The rest were matched by name only, and the search says so.
  expect(found.held).toBe(true);
  const big = await search({ groups: shelf, query: "xxx", read: fn });
  expect(big.hits).toEqual([]);
});

test("an empty query finds nothing and reads nothing", async () => {
  const shelf = groups([at("plans/retry-after.md")]);
  const { fn, read } = reader({});
  expect(await search({ groups: shelf, query: "   ", read: fn })).toEqual({
    hits: [],
    scanned: 0,
    held: false,
  });
  expect(read).toEqual([]);
});

test("a note's path in the list is under its folder, or bare when it is in none", () => {
  const shelf = groups([at("plans/retry-after.md"), at("loose.md")]);
  const [plans, loose] = shelf;
  expect(pathOf(shelf, plans?.notes[0])).toBe("plans/retry-after.md");
  expect(pathOf(shelf, loose?.notes[0])).toBe("loose.md");
});

// The words a search found, painted in the note that is read: where they sit in its text.
const ranges = matchRanges as unknown as (
  text: string,
  query: string,
) => { start: number; end: number }[];

test("a query's ranges in a text are found without regard to case, over lines, and side by side", () => {
  const text = "Backoff here\nand BACKOFF there,\nbackoffBackOff";
  const spans = ranges(text, "  backoff ");
  expect(spans.map((r) => text.slice(r.start, r.end))).toEqual([
    "Backoff",
    "BACKOFF",
    "backoff",
    "BackOff",
  ]);
  // Adjacent matches do not overlap or merge: the last two touch.
  expect(spans[3]?.start).toBe(spans[2]?.end);
  expect(ranges("aaaa", "aa")).toEqual([
    { start: 0, end: 2 },
    { start: 2, end: 4 },
  ]);
});

test("an empty query, or a text without it, has no ranges", () => {
  expect(ranges("some text", "")).toEqual([]);
  expect(ranges("some text", "   ")).toEqual([]);
  expect(ranges("some text", "absent")).toEqual([]);
  expect(ranges("", "x")).toEqual([]);
});
