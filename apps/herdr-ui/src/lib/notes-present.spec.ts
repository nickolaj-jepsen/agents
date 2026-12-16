import { expect, test } from "vitest";
import { baseName, headingOf, searchState } from "../mods/notes/present.js";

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

test("the search area says what it is doing, and never shows another list's answer", () => {
  const shown = { key: "/repo", rev: "r1", groups: [group("plans", ["a.md"])] };
  const panel = (over: Record<string, unknown> = {}) => ({
    query: "",
    hits: null,
    asked: null,
    reader: null,
    said: null,
    opened: [] as string[],
    closed: [] as string[],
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
    hits: { query: "x", key: "/repo", rev: "r0", hits: [{}, {}], scanned: 2 },
  });
  expect(searchState(stale as never, shown as never).state).toBe("looking");
  const none = panel({
    query: "x",
    hits: { query: "x", key: "/repo", rev: "r1", hits: [], scanned: 300, held: true },
  });
  expect(searchState(none as never, shown as never)).toEqual({
    state: "none",
    query: "x",
    held: true,
    scanned: 300,
  });
  const found = panel({
    query: "x",
    hits: { query: "x", key: "/repo", rev: "r1", hits: [{}, {}], scanned: 2 },
  });
  expect(searchState(found as never, shown as never)).toMatchObject({ state: "found" });
  // An answer for the words before the last letter is not drawn for the new ones.
  const older = panel({
    query: "xy",
    hits: { query: "x", key: "/repo", rev: "r1", hits: [{}], scanned: 1 },
  });
  expect(searchState(older as never, shown as never).state).toBe("looking");
  // Still reading, with nothing found yet, is looking and not "no note matches".
  const running = panel({
    query: "x",
    hits: { query: "x", key: "/repo", rev: "r1", hits: [], scanned: 1, done: false },
  });
  expect(searchState(running as never, shown as never).state).toBe("looking");
});
