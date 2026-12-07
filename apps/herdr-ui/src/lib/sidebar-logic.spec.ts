import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { dropIndex } from "../mods/nested-spaces/drop.js";
import {
  activeChild,
  afterFailedCheck,
  all,
  atOnce,
  dropGone,
  dropWatches,
  isArray,
  isObject,
  isObjectOfObjects,
  landed,
  readJSON,
  repoName,
  waitingSince,
} from "../mods/nested-spaces/sidebar-logic.js";

const store = (v: Record<string, string>) => ({ getItem: (k: string) => v[k] ?? null });

test("waiting time comes from Herdr's since, the stored clock only when it is null", () => {
  expect(waitingSince({ since: 50 }, { s: "blocked", at: 10 })).toBe(50);
  expect(waitingSince({ since: null }, { s: "blocked", at: 10 })).toBe(10);
  expect(waitingSince({ since: null }, undefined)).toBe(null);
});

test("a corrupt or misshapen stored value falls back to its default", () => {
  const s = store({ a: "{oops", b: "[1]", c: "null", d: '{"x":1}', e: '{"x":{"y":1}}' });
  expect(readJSON(s, "a", {}, isObject)).toEqual({});
  expect(readJSON(s, "b", {}, isObject)).toEqual({});
  expect(readJSON(s, "c", [], isArray)).toEqual([]);
  expect(readJSON(s, "missing", [], isArray)).toEqual([]);
  expect(readJSON(s, "d", {}, isObjectOfObjects)).toEqual({});
  expect(readJSON(s, "e", {}, isObjectOfObjects)).toEqual({ x: { y: 1 } });
  expect(readJSON(s, "b", [], isArray)).toEqual([1]);
});

test("a .bare checkout is named after its parent folder", () => {
  expect(repoName("/home/me/code/agents/.bare")).toBe("agents");
  expect(repoName("/home/me/code/agents/.git")).toBe("agents");
  expect(repoName("/srv/git/tool.git")).toBe("tool");
});

test("at most N run at once and all get run", async () => {
  let live = 0,
    peak = 0;
  const seen: number[] = [];
  await atOnce([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 6, async (n: number) => {
    peak = Math.max(peak, ++live);
    await new Promise((r) => setTimeout(r, 5));
    seen.push(n);
    live--;
  });
  expect(peak).toBe(6);
  expect(seen).toHaveLength(10);
});

test("all waits for every run before it throws the first failure", async () => {
  let finished = false;
  const slow = new Promise<void>((r) =>
    setTimeout(() => {
      finished = true;
      r();
    }, 20),
  );
  await expect(all([Promise.reject(new Error("no")), slow])).rejects.toThrow("no");
  expect(finished).toBe(true);
});

test("a failed check keeps the last facts, git's own no does not", () => {
  const facts = { branch: "main" };
  expect(afterFailedCheck(facts, false)).toEqual({ facts, unsure: true });
  expect(afterFailedCheck(undefined, false)).toEqual({ facts: null, unsure: true });
  expect(afterFailedCheck(facts, true)).toEqual({ facts: null, unsure: false });
});

test("facts of places that are gone are dropped", () => {
  const git: Record<string, unknown> = { a: 1, b: 2 };
  const checked: Record<string, number> = { a: 1, b: 2 };
  const unsure = new Set(["a", "b"]);
  dropGone(new Set(["a"]), git, checked, unsure);
  expect(Object.keys(git)).toEqual(["a"]);
  expect(Object.keys(checked)).toEqual(["a"]);
  expect([...unsure]).toEqual(["a"]);
});

test("a watch of a repo no longer shown is removed and handed back to cancel", () => {
  const w = (n: string) => ({ n, cancel: () => {} });
  const watching = new Map<string, { n: string; cancel(): void } | null>([
    ["/a", w("a")],
    ["/b", w("b")],
    ["/c", null],
  ]);
  const dropped = dropWatches(watching, new Set(["/a"]));
  expect(dropped).toHaveLength(2);
  expect(dropped[0]).toMatchObject({ n: "b" });
  expect([...watching.keys()]).toEqual(["/a"]);
});

test("the active space's child of the list counts New space, headers, notes and repos", () => {
  const hosts = [
    { folded: false, note: false, repos: [{ spaces: ["a"] }, { spaces: ["b", "c"] }] },
    { folded: false, note: true, loading: false, repos: [{ spaces: ["d"] }] },
    { folded: true, note: false, repos: [{ spaces: ["e"] }] },
    { folded: false, note: false, loading: true, repos: [] },
    { folded: false, note: false, repos: [{ spaces: ["f"] }] },
  ];
  // 0 New space, 1 header, 2 a, 3 b+c, 4 header, 5 note, 6 d, 7 header (folded, shows e),
  // 8 header, 9 Loading, 10 header, 11 f
  expect(activeChild(hosts, "a")).toBe(2);
  expect(activeChild(hosts, "c")).toBe(3);
  expect(activeChild(hosts, "d")).toBe(6);
  expect(activeChild(hosts, "e")).toBe(7);
  expect(activeChild(hosts, "f")).toBe(11);
  expect(activeChild(hosts, "gone")).toBe(-1);
});

test("the sidebar's drag helper is the tab strip's, with y where the strip has x", () => {
  const read = (mod: string) => readFileSync(join(__dirname, "..", "mods", mod, "drop.js"), "utf8");
  expect(read("nested-spaces")).toBe(read("nested-header"));
});

test("a held agent row lands where the pointer is, by the heights of the blocks", () => {
  // Blocks 28, 53 (a row with a sub-agent) and 28 high, 1 apart; the first is held at y 100.
  const base = { sizes: [28, 53, 28], gap: 1, from: 0, fromStart: 100 };
  expect(dropIndex({ ...base, pointer: 110 })).toBe(0);
  expect(dropIndex({ ...base, pointer: 130 })).toBe(1);
  expect(dropIndex({ ...base, pointer: 182 })).toBe(1);
  expect(dropIndex({ ...base, pointer: 183 })).toBe(2);
  // The last, held, dragged above the first.
  expect(dropIndex({ sizes: [28, 53, 28], gap: 1, from: 2, fromStart: 183, pointer: 90 })).toBe(0);
});

test("a drop keeps the order of rows that are not shown", () => {
  expect(landed(["x", "a", "b"], ["a", "b"], 1, 0)).toEqual(["b", "a", "x"]);
  expect(landed([], ["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
});
