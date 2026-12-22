import { expect, test } from "vitest";
import { dropIndex } from "../shared/drop.js";
import {
  activeChild,
  afterFailedCheck,
  agentLine,
  all,
  atOnce,
  dropGone,
  dropWatches,
  foldedLast,
  foldedParts,
  isArray,
  isObject,
  isObjectOfObjects,
  landed,
  leftBehind,
  machineHues,
  mix,
  readJSON,
  repoName,
  shellName,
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

test("the active space's child of the list is its repo, after the machines' notices", () => {
  const repos = [{ spaces: ["a"] }, { spaces: ["b", "c"] }, { spaces: ["d"] }];
  expect(activeChild(repos, "a")).toBe(0);
  expect(activeChild(repos, "c")).toBe(1);
  expect(activeChild(repos, "d", 2)).toBe(4);
  expect(activeChild(repos, "gone", 2)).toBe(-1);
});

test("a color laid over another is solid, and one that is not #rrggbb stays as it is", () => {
  expect(mix("#ffffff", "#000000", 0.5)).toBe("#808080");
  expect(mix("#7F9A96", "#1C1B1A", 0)).toBe("#1c1b1a");
  expect(mix("red", "#000000", 0.5)).toBe("red");
  expect(mix("#ffffff", undefined, 0.5)).toBe("#ffffff");
});

const MIN = 60000,
  HOUR = 60 * MIN;

test("an agent's second line is its state and since when", () => {
  const at = (status: string, label: string, ms: number | null, msg = "") =>
    agentLine({ status, label, msg, since: ms === null ? null : 1e12 - ms, now: 1e12 });
  expect(at("idle", "Idle", 24 * MIN)).toBe("Idle · 24 min ago");
  expect(at("idle", "Idle", HOUR)).toBe("Idle · 1 hour ago");
  expect(at("done", "Finished", 49 * HOUR)).toBe("Finished · 2 days ago");
  expect(at("done", "Finished", 5000)).toBe("Finished · just now");
  expect(at("working", "Working", 3 * MIN)).toBe("Working · 3 min");
  expect(at("working", "Working", 5000)).toBe("Working");
  expect(at("idle", "Idle", null)).toBe("Idle");
});

test("what an agent says replaces the line only while it works or waits", () => {
  const says = (status: string) =>
    agentLine({ status, label: "L", msg: "Running the tests", since: 0, now: MIN });
  expect(says("working")).toBe("Running the tests");
  expect(says("blocked")).toBe("Running the tests");
  expect(says("done")).toBe("L · 1 min ago");
  expect(says("idle")).toBe("L · 1 min ago");
});

test("folded repos go below the open ones, each kind in its own order", () => {
  const repo = (id: string, folded: boolean) => ({ id, folded });
  const list = [repo("a", true), repo("b", false), repo("c", true), repo("d", false)];
  expect(foldedLast(list).map((r: { id: string }) => r.id)).toEqual(["b", "d", "a", "c"]);
  expect(list.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
});

test("a folded repo says who wants something, else how much it holds", () => {
  expect(foldedParts({ blocked: 1, working: 2, idle: 4 }, 1, 0)).toEqual([
    { state: "blocked", text: "1 needs you" },
    { state: "working", text: "2 working" },
  ]);
  expect(foldedParts({ blocked: 2 }, 0, 0)).toEqual([{ state: "blocked", text: "2 need you" }]);
  expect(foldedParts({ idle: 4 }, 1, 2)).toEqual([
    { state: null, text: "4 idle, 1 shell, 2 settled" },
  ]);
  expect(foldedParts({}, 0, 0)).toEqual([]);
});

test("a shell is named by its command, not by the folder after it", () => {
  expect(shellName("ds tilt up · ~/d/d/p/vvsshop")).toBe("ds tilt up");
  expect(shellName("~/nixos")).toBe("");
  expect(shellName("me@box: ~/dev/shop")).toBe("");
  expect(shellName("dev/t8")).toBe("");
  expect(shellName("a · b")).toBe("a · b");
});

test("a worktree counts as left behind once it is landed, clean, idle and not shown", () => {
  const w = (path: string, o = {}) => ({
    path,
    open: true,
    landed: true,
    dirty: false,
    idleSeconds: 90000,
    ...o,
  });
  const worktrees = [
    w("/done"),
    w("/shown"),
    w("/new", { idleSeconds: 60 }),
    w("/dirty", { dirty: true }),
    w("/unknown", { dirty: null }),
    w("/ahead", { landed: false }),
    w("/closed", { open: false }),
  ];
  const out = JSON.stringify({ version: 4, repos: [{ worktrees }, { worktrees: [w("/other")] }] });
  expect(leftBehind(out, new Set(["/shown"]))).toBe(2);
  expect(leftBehind("wt: command not found", new Set())).toBe(null);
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

test("a machine wears the color its file gives it, and the rest share out what is left", () => {
  const auto = ["#000001", "#000002", "#000003"];
  const none = machineHues(["a", "b", "c"], {}, auto);
  expect([null, "a", "b", "c"].map(none)).toEqual(["#000001", "#000002", "#000003", "#000001"]);
  const some = machineHues(["a", "b"], { a: "#000001", "": "#FFFFFF" }, auto);
  expect([null, "a", "b"].map(some)).toEqual(["#FFFFFF", "#000001", "#000002"]);
  const all = machineHues(["a"], { a: "#000001", b: "#000002", c: "#000003" }, auto);
  expect([null, "a"].map(all)).toEqual(["#000001", "#000001"]);
  expect(machineHues(["constructor"], {}, auto)("constructor")).toBe("#000002");
});
