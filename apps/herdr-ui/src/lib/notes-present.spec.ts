import { expect, test } from "vitest";
import {
  baseName,
  groupFacts,
  headingOf,
  moveCursor,
  noteIds,
  notesLabel,
  searchState,
  splitPath,
  visibleRows,
} from "../mods/notes/present.js";

// How the tab presents what the steps read, without drawing it: a repository's name, a note as a
// file and the folders above it, the rows a folder puts on screen, the keyboard's walk over them,
// and what the search area says. Plain JavaScript, so the shapes are named here.

type Note = { id: string; name: string; file: string; kind: "markdown" | "html"; at: number };
type Group = { label: string; notes: Note[]; artefacts: number; isMemory?: boolean };

const note = (name: string, at = 0): Note => ({
  id: `plans:${name}`,
  name,
  file: `/s/plans/${name}`,
  kind: "markdown",
  at,
});
const group = (label: string, names: string[], artefacts = 0): Group => ({
  label,
  notes: names.map((name) => note(name)),
  artefacts,
});

test("a repository's name is its own folder's, and a path with none is itself", () => {
  expect(baseName("/home/n/repos/shop-api")).toBe("shop-api");
  expect(baseName("/home/n/repos/shop-api/")).toBe("shop-api");
  expect(baseName("/")).toBe("/");
  expect(baseName("")).toBe("");
  expect(baseName(undefined as unknown as string)).toBe("");
});

test("a note is drawn as its file, and the folders above it", () => {
  expect(splitPath("retry-after.md")).toEqual({ base: "retry-after.md", parent: undefined });
  expect(splitPath("plans/retry-after.md")).toEqual({
    base: "retry-after.md",
    parent: "plans/",
  });
  // Under its group's heading, only the folders below that folder are named.
  expect(splitPath("api/deep/retry-after.md")).toEqual({
    base: "retry-after.md",
    parent: "api/deep/",
  });
});

test("a folder's heading counts its notes, and keeps its other files for the tooltip", () => {
  expect(groupFacts(group("plans", ["a.md", "b.md"]))).toEqual({
    count: 2,
    others: 0,
    tooltip: "2 notes",
  });
  expect(groupFacts(group("plans", ["a.md"], 3))).toEqual({
    count: 1,
    others: 3,
    tooltip: "1 note · 3 other files",
  });
  expect(groupFacts(group("empty", [])).tooltip).toBe("0 notes");
  expect(notesLabel(1)).toBe("1 note");
  expect(notesLabel(0)).toBe("0 notes");
});

test("the heading names the repository, not the worktree it is being read through", () => {
  const shown = {
    repoName: "shop-api",
    cwd: "/home/n/shop-api-feature",
    groups: [group("plans", ["a.md", "b.md"]), group("memory", ["MEMORY.md"])],
  };
  expect(headingOf(shown as never)).toEqual({ title: "shop-api", count: "3 notes" });
  // A folder with no repository of it (in none, or on another machine): the folder's own name.
  expect(headingOf({ cwd: "/srv/api", groups: [] } as never)).toEqual({
    title: "api",
    count: "",
  });
  expect(headingOf(null)).toEqual({ title: "Notes", count: "" });
});

test("a folded folder keeps its heading and loses its rows", () => {
  const groups = [group("plans", ["a.md", "b.md"]), group("reports", ["c.md"])];
  expect(visibleRows(groups).map((row) => row.kind)).toEqual([
    "group",
    "note",
    "note",
    "group",
    "note",
  ]);
  const folded = visibleRows(groups, ["plans"]);
  expect(folded).toHaveLength(3);
  expect(folded[0]).toMatchObject({ kind: "group", label: "plans", folded: true });
  expect(folded[1]).toMatchObject({ kind: "group", label: "reports", folded: false });
  expect(noteIds(groups, ["plans"])).toEqual(["plans:c.md"]);
});

test("the keyboard walks the notes it can see, and stays at either end", () => {
  const groups = [group("plans", ["a.md", "b.md"]), group("reports", ["c.md"])];
  const ids = noteIds(groups);
  expect(ids).toEqual(["plans:a.md", "plans:b.md", "plans:c.md"]);
  // From nothing: the first note down, the last one up.
  expect(moveCursor(ids, "", 1)).toBe("plans:a.md");
  expect(moveCursor(ids, "", -1)).toBe("plans:c.md");
  expect(moveCursor(ids, "plans:a.md", 1)).toBe("plans:b.md");
  expect(moveCursor(ids, "plans:a.md", -1)).toBe("plans:a.md");
  expect(moveCursor(ids, "plans:c.md", 1)).toBe("plans:c.md");
  // A cursor a fold took away starts again from the end it was going to.
  expect(moveCursor(ids, "plans:a.md", 1)).toBe("plans:b.md");
  expect(moveCursor([], "plans:a.md", 1)).toBeUndefined();
  // A folded folder's notes are not walked.
  expect(moveCursor(noteIds(groups, ["reports"]), "plans:b.md", 1)).toBe("plans:b.md");
});

test("the search area says what it is doing, and never shows another list's answer", () => {
  const shown = { key: "/repo", rev: "r1", groups: [group("plans", ["a.md"])] };
  const panel = (over: Record<string, unknown> = {}) => ({
    query: "",
    hits: null,
    asked: null,
    reader: null,
    said: null,
    folded: [] as string[],
    cursor: null,
    repo: undefined,
    ...over,
  });
  expect(searchState(panel() as never, shown as never)).toEqual({ state: "idle", query: "" });
  // Typed, but there is no list to search yet.
  expect(searchState(panel({ query: "x" }) as never, null)).toEqual({
    state: "waiting",
    query: "x",
  });
  // Typed, and no answer yet.
  expect(searchState(panel({ query: "x" }) as never, shown as never)).toEqual({
    state: "looking",
    query: "x",
  });
  // An answer about another revision of the store is not this list's answer.
  const stale = panel({
    query: "x",
    hits: { key: "/repo", rev: "r0", hits: [{}, {}], scanned: 2 },
  });
  expect(searchState(stale as never, shown as never).state).toBe("looking");
  const none = panel({
    query: "x",
    hits: { key: "/repo", rev: "r1", hits: [], scanned: 300, held: true },
  });
  expect(searchState(none as never, shown as never)).toEqual({
    state: "none",
    query: "x",
    held: true,
    scanned: 300,
  });
  const found = panel({
    query: "x",
    hits: { key: "/repo", rev: "r1", hits: [{}, {}], scanned: 2 },
  });
  expect(searchState(found as never, shown as never)).toMatchObject({ state: "found" });
});
