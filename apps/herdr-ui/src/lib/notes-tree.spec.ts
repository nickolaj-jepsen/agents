import { expect, test } from "vitest";
import {
  folderIds,
  forestOf,
  isOpen,
  openByDefault,
  rowIdOf,
  rowsOf,
  stepRow,
  titleAfter,
  toggleFold,
} from "../mods/notes/tree.js";

// The store as a tree, without drawing it: a group's notes under the folders their names give, the
// count each folder holds, folders before files, the default folds, a search's kept rows, and the
// keyboard's step. Plain JavaScript, so the shapes are named here.

type Note = { id: string; name: string; file: string; kind: "markdown" | "html"; at: number };
type Group = { label: string; notes: Note[]; artefacts: number; isMemory?: boolean };

const note = (name: string, at = 0): Note => ({
  id: `plans:${name}`,
  name,
  file: `/s/plans/${name}`,
  kind: "markdown",
  at,
});
const group = (label: string, names: string[], artefacts = 0, isMemory = false): Group => ({
  label,
  notes: names.map((name) => note(name)),
  artefacts,
  isMemory,
});

/** The tree is plain JavaScript, so what a test hands it and reads back is named here. */
type Fold = { opened: string[] };
type Row = {
  id: string;
  node: { id: string; name: string; kind: string; memory?: boolean; notes: number };
  parent: string | null;
  depth: number;
  open: boolean;
};
const rowsIn = (
  forest: unknown,
  options?: { state?: Fold; keep?: (node: { id: string; kind: string }) => boolean },
) => rowsOf(forest as never, options as never) as Row[];
const toggled = (state: Fold, node: unknown) => toggleFold(state as never, node as never) as Fold;

const none: Fold = { opened: [] };
const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
const names = (nodes: { name: string; kind: string }[]) =>
  nodes.map((node) => `${node.kind === "dir" ? "d" : "f"}:${node.name}`);

test("a deep path is a chain of folders, each counting the one note under it", () => {
  const [plans] = forestOf([group("plans", ["api/v2/design/budget.md", "top.md"])]);
  expect(plans.notes).toBe(2);
  const api = plans.children[0] as (typeof plans.children)[number];
  expect(api).toMatchObject({
    id: "store:plans/api",
    name: "api",
    kind: "dir",
    depth: 1,
    notes: 1,
  });
  const v2 = api.children[0];
  expect(v2).toMatchObject({ id: "store:plans/api/v2", depth: 2, notes: 1 });
  expect(v2.children[0].children[0]).toMatchObject({
    id: "store:plans/api/v2/design/budget.md",
    name: "budget.md",
    kind: "file",
    depth: 4,
  });

  // No folder opens itself: the first look is the root and its count.
  const rows = rowsIn([plans], { state: none });
  expect(ids(rows)).toEqual(["store:plans"]);
  expect(rows.map((row) => row.open)).toEqual([false]);
  expect(openByDefault()).toBe(false);
  // Opened by hand, it shows its immediate children: a folder with its own count, and nothing of it.
  expect(ids(rowsIn([plans], { state: { opened: ["store:plans"] } }))).toEqual([
    "store:plans",
    "store:plans/api",
    "store:plans/top.md",
  ]);
});

test("a folder lists its own folders before its files, and the store keeps loose files at its root", () => {
  const [plans] = forestOf([
    group("plans", ["zeta.md", "beta.md", "web/index.html", "api/notes.md"]),
  ]);
  expect(names(plans.children as never)).toEqual(["d:api", "d:web", "f:beta.md", "f:zeta.md"]);
  // Two folders, then two files: the count is every note under the group.
  expect(plans.notes).toBe(4);
  // A loose file sits in the store's own root, which starts closed like every folder.
  const loose = forestOf([group("store", ["loose.md"])]);
  expect(ids(rowsIn(loose, { state: none }))).toEqual(["store:store"]);
  expect(ids(rowsIn(loose, { state: { opened: ["store:store"] } }))).toEqual([
    "store:store",
    "store:store/loose.md",
  ]);
});

test("the same file name in two folders is two rows, and a store folder named memory is not the memory", () => {
  const groups = [
    group("plans", ["api/REQUIREMENTS.md", "web/REQUIREMENTS.md"]),
    group("memory", ["MEMORY.md"], 0, true),
  ];
  const forest = forestOf(groups);
  const rows = rowsIn(forest, {
    state: { opened: ["store:plans", "store:plans/api", "store:plans/web"] },
  });
  const files = ids(rows).filter((id) => id.endsWith("REQUIREMENTS.md"));
  expect(files).toEqual(["store:plans/api/REQUIREMENTS.md", "store:plans/web/REQUIREMENTS.md"]);
  // A store folder literally called `memory` still has its own root id.
  const named = forestOf([group("memory", ["x.md"])]);
  expect(ids(rowsIn(named, { state: { opened: ["store:memory"] } }))).toEqual([
    "store:memory",
    "store:memory/x.md",
  ]);
  // And the memory itself is `memory`, read-only.
  const memory = rows.filter((row) => row.node.memory === true);
  expect(memory.map((row) => row.id)).toEqual(["memory"]);
  expect(rowIdOf(groups as never, groups[1]?.notes[0] as never)).toBe("memory/MEMORY.md");
});

test("a folder that only leads to one folder is one row with it, and opens and closes as one", () => {
  const groups = [
    group("workflows", ["age/a.md", "age/b.md"]),
    group("docs", ["x/y/z/deep.md", "x/y/other.md"]),
    group("plain", ["one.md", "sub/two.md"]),
  ];
  const forest = forestOf(groups);
  const rows = (opened: string[]) => rowsIn(forest, { state: { opened } });
  expect(ids(rows([]))).toEqual(["store:workflows/age", "store:docs/x/y", "store:plain"]);
  const [joined] = forest;
  expect(joined).toMatchObject({ name: "workflows/age", depth: 0, notes: 2 });
  expect(ids(rows(["store:workflows/age"])).slice(0, 3)).toEqual([
    "store:workflows/age",
    "store:workflows/age/a.md",
    "store:workflows/age/b.md",
  ]);
  expect(rows(["store:workflows/age"])[1]?.parent).toBe("store:workflows/age");
  expect(rows(["store:workflows/age"])[1]?.depth).toBe(1);
  // The chain goes down to the first folder that holds more than one thing.
  expect(ids(rows(["store:docs/x/y"]))).toEqual([
    "store:workflows/age",
    "store:docs/x/y",
    "store:docs/x/y/z",
    "store:docs/x/y/other.md",
    "store:plain",
  ]);
  // The id of a file is still what `rowIdOf` says.
  expect(rowIdOf(groups as never, groups[0]?.notes[0] as never)).toBe("store:workflows/age/a.md");
});

test("every folder starts closed, and what is opened is remembered — one call opens or closes them all", () => {
  const groups = [group("plans", ["api/v2/budget.md", "retry.md"])];
  const forest = forestOf(groups);
  const [plans] = forest;
  expect(ids(rowsIn(forest, { state: none }))).toEqual(["store:plans"]);

  const openedPlans = toggled(none, plans);
  expect(openedPlans).toEqual({ opened: ["store:plans"] });
  expect(isOpen(openedPlans, plans as never)).toBe(true);
  expect(ids(rowsIn(forest, { state: openedPlans }))).toEqual([
    "store:plans",
    "store:plans/api",
    "store:plans/retry.md",
  ]);
  // Closing it is the same click again, and the tree is its root once more.
  expect(toggled(openedPlans, plans)).toEqual({ opened: [] });
  expect(ids(rowsIn(forest, { state: toggled(openedPlans, plans) }))).toEqual(["store:plans"]);

  // Every folder at once: the ids of the whole tree, roots included.
  expect(folderIds(forest)).toEqual(["store:plans", "store:plans/api", "store:plans/api/v2"]);
  const all = { opened: folderIds(forest) };
  expect(ids(rowsIn(forest, { state: all }))).toContain("store:plans/api/v2/budget.md");
  expect(ids(rowsIn(forest, { state: { opened: [] } }))).toEqual(["store:plans"]);
});

test("a search keeps the matches and the folders above them, open, without touching a fold", () => {
  const groups = [group("plans", ["api/v2/budget.md", "api/other.md", "web/index.md", "top.md"])];
  const forest = forestOf(groups);
  const keep = new Set([
    "store:plans",
    "store:plans/api",
    "store:plans/api/v2",
    "store:plans/api/v2/budget.md",
  ]);
  const state = { opened: [] };
  const rows = rowsIn(forest, {
    state,
    keep: (node) => keep.has(node.id as string),
  });
  expect(ids(rows)).toEqual([
    "store:plans",
    "store:plans/api",
    "store:plans/api/v2",
    "store:plans/api/v2/budget.md",
  ]);
  expect(rows.every((row) => row.node.kind === "file" || row.open)).toBe(true);
  // The saved folds are exactly as they were: the search expanded nothing of its own.
  expect(state).toEqual({ opened: [] });
  // With the search gone, the tree is the tree again — and the closed root is closed.
  expect(ids(rowsIn(forest, { state }))).toEqual(["store:plans"]);
});

test("the keyboard steps over folders and files alike, and stays at the ends", () => {
  const rows = rowsIn(forestOf([group("plans", ["api/v2/budget.md", "retry.md"])]), {
    state: { opened: ["store:plans", "store:plans/api", "store:plans/api/v2"] },
  });
  expect(ids(rows)).toEqual([
    "store:plans",
    "store:plans/api",
    "store:plans/api/v2",
    "store:plans/api/v2/budget.md",
    "store:plans/retry.md",
  ]);
  expect(stepRow(rows, "", 1)).toBe("store:plans");
  expect(stepRow(rows, "store:plans", 1)).toBe("store:plans/api");
  expect(stepRow(rows, "store:plans/retry.md", 1)).toBe("store:plans/retry.md");
  expect(stepRow(rows, "store:plans", -1)).toBe("store:plans");
  // A row a fold took away starts again at the end it was going to.
  expect(stepRow(rows, "store:plans/web/index.md", 1)).toBe("store:plans");
  expect(stepRow(rows, "store:plans/web/index.md", -1)).toBe("store:plans/retry.md");
  expect(stepRow([], "store:plans", 1)).toBeNull();
});

test("a note's title follows its file name, unless it only says the name again", () => {
  expect(titleAfter("deploy.md", "Homelab security deployment")).toBe(
    "Homelab security deployment",
  );
  expect(titleAfter("a/b/triage.md", "Triage")).toBeNull();
  expect(titleAfter("plan.md", "plan")).toBeNull();
  expect(titleAfter("plan.md", "")).toBeNull();
});
