/**
 * The `vcs.isolate`, `vcs.list`, `vcs.status` and `vcs.release` hooks against a `wt` and a `git` the test answers for: the copy `wt new`
 * printed, the same copy asked for twice, and Claude's own worktree (`next(e)`) wherever `wt`
 * cannot make one. The session that sits in the copy is the `isolate` scenario's.
 */
import type { On, VcsIsolateInput, VcsReleaseInput, VcsStatusInput } from "claude-code";
import { expect, test } from "claude-code/testing";

const FROM = "/repo";
const ROOT = "/wt/repo";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
/** What `next(e)` answers: Claude's own Git worktree, as the engine would make it unhooked. */
const OWN = { path: "/repo/.claude/worktrees/own", vcs: "git" };

const ask = (name: string, base: VcsIsolateInput["base"] = "fresh"): VcsIsolateInput => ({
  name,
  from: FROM,
  for: "session",
  base,
});

const exited = (exitCode: number, stdout = "", stderr = "") => ({
  value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false },
});

/** The plugin's own store, in memory: the test reads what the hooks wrote. */
function remember(on: On, entries: Record<string, unknown> = {}) {
  const kept = new Map(Object.entries(entries));
  on("store.get", (_$, e) => ({ value: kept.get(e.key) }));
  on("store.set", (_$, e) => {
    kept.set(e.key, e.value);
    return { value: undefined };
  });
  on("store.delete", (_$, e) => {
    kept.delete(e.key);
    return { value: undefined };
  });
  on("store.keys", () => ({ value: [...kept.keys()] }));
  return kept;
}

type Wt = "wt" | "missing" | "fails" | "no-repo" | "base-fails" | "other-branch";

/**
 * A `wt` that keeps its open copies as the real one does: a new name gets a folder (a base is
 * taken only then), an open name prints its folder again and refuses a base. Every argv is kept.
 */
function world(on: On, wt: Wt = "wt") {
  const runs: { argv: readonly string[]; cwd?: string }[] = [];
  const open = new Set<string>();
  const branches = new Map<string, string>();
  const handed: VcsIsolateInput[] = [];
  on("vcs.isolate", (_$, e) => {
    handed.push(e);
    return OWN;
  });
  on("process.run", (_$, e) => {
    runs.push({ argv: e.argv, cwd: e.init?.cwd });
    const [program, verb, name, base] = e.argv;
    if (wt === "no-repo") return exited(128, "", "fatal: not a git repository");
    if (program === "git" && verb === "symbolic-ref") {
      const branch = branches.get(e.init?.cwd ?? "");
      return branch
        ? exited(0, `${branch}\n`)
        : exited(128, "", "fatal: ref HEAD is not a symbolic ref");
    }
    if (program === "git") return exited(0, `${HEAD}\n`);
    if (wt === "missing") return { deny: "spawn wt ENOENT" };
    if (wt === "fails") return exited(1, "", "wt: no base: neither origin/main nor main exists");
    if (verb !== "new" || !name) return exited(2, "", `wt: ${verb} is not supported`);
    if (open.has(name)) {
      if (base)
        return exited(1, "", `wt: '${name}' is already open; a base applies only to a new branch`);
      return exited(0, `${ROOT}/${name.replaceAll("/", "-")}\n`);
    }
    if (base && wt === "base-fails") return exited(1, "", `wt: base '${base}' not found`);
    open.add(name);
    const folder = `${ROOT}/${name.replaceAll("/", "-")}`;
    branches.set(folder, wt === "other-branch" ? "other" : name);
    return exited(0, `${folder}\n`, `creating '${name}'\n`);
  });
  const wts = () => runs.filter((r) => r.argv[0] === "wt");
  return { runs, wts, handed };
}

test("a working copy is the folder `wt new` printed, a Git one on the branch named after it", async ($, on) => {
  const w = world(on);
  const made = await $.vcs.isolate(ask("feat/login"));
  expect(made).toEqual({ path: `${ROOT}/feat-login`, vcs: "git", branch: "feat/login" });
  expect(w.wts()).toEqual([{ argv: ["wt", "new", "feat/login"], cwd: FROM }]);
  expect(w.handed).toEqual([]);
});

test("a copy from what the folder has checked out starts its branch at that commit, not at `HEAD`", async ($, on) => {
  const w = world(on);
  const made = await $.vcs.isolate(ask("spike", "head"));
  expect(made).toEqual({ path: `${ROOT}/spike`, vcs: "git", branch: "spike" });
  expect(w.wts().map((r) => r.argv)).toEqual([["wt", "new", "spike", HEAD]]);
  expect(w.runs[0]).toEqual({ argv: ["git", "rev-parse", "--verify", "HEAD"], cwd: FROM });
});

test("the same name asked for twice is the same copy, from either base", async ($, on) => {
  world(on);
  const first = await $.vcs.isolate(ask("feat", "head"));
  const again = await $.vcs.isolate(ask("feat", "head"));
  const fresh = await $.vcs.isolate(ask("feat"));
  expect(again).toEqual(first);
  expect(fresh).toEqual(first);
  expect("path" in first && first.path).toBe(`${ROOT}/feat`);
});

test("without `wt` the copy is Claude's own", async ($, on) => {
  const w = world(on, "missing");
  expect(await $.vcs.isolate(ask("feat"))).toEqual(OWN);
  expect(await $.vcs.isolate(ask("feat", "head"))).toEqual(OWN);
  expect(w.handed.map((e) => e.name)).toEqual(["feat", "feat"]);
});

test("a copy from what the folder has checked out remembers the commit its new branch starts at, and only then", async ($, on) => {
  const kept = remember(on);
  world(on);
  await $.vcs.isolate(ask("spike", "head"));
  expect(kept.get(`start:${ROOT}/spike`)).toEqual({ name: "spike", commit: HEAD });
  // A fresh copy, and a branch already there reopened under a base, remember nothing.
  await $.vcs.isolate(ask("feat"));
  await $.vcs.isolate(ask("feat", "head"));
  expect([...kept.keys()]).toEqual([`start:${ROOT}/spike`]);
});

test("a `wt` that fails leaves the copy to Claude", async ($, on) => {
  const w = world(on, "fails");
  expect(await $.vcs.isolate(ask("feat"))).toEqual(OWN);
  expect(w.handed).toHaveLength(1);
});

test("outside a git repository the copy is Claude's to make or refuse", async ($, on) => {
  const w = world(on, "no-repo");
  expect(await $.vcs.isolate(ask("feat"))).toEqual(OWN);
  expect(await $.vcs.isolate(ask("feat", "head"))).toEqual(OWN);
  expect(w.handed).toHaveLength(2);
});

test("a name `wt` could read as an option, or as more than a name, never reaches it", async ($, on) => {
  const w = world(on);
  for (const name of ["-h", "--help", "feat/-x", "a b", "a\nb", "..", "feat/../x", ""]) {
    // A session's engine hears no name with a part that starts with a dash; a test's hears them all.
    expect(await $.vcs.isolate(ask(name))).toEqual(OWN);
  }
  expect(w.wts()).toEqual([]);
});

test("a base `wt` fails on for any other reason is not retried as a new branch off its default base", async ($, on) => {
  const w = world(on, "base-fails");
  expect(await $.vcs.isolate(ask("feat", "head"))).toEqual(OWN);
  expect(w.wts().map((r) => r.argv)).toEqual([["wt", "new", "feat", HEAD]]);
  expect(w.handed).toHaveLength(1);
});

test("a folder `wt` prints that is on another branch is not Claude's working copy", async ($, on) => {
  const w = world(on, "other-branch");
  expect(await $.vcs.isolate(ask("feat"))).toEqual(OWN);
  expect(w.handed).toHaveLength(1);
});

// vcs.list and vcs.release

const MAIN = "/repo";
type Row = Partial<{
  name: string;
  branch: string | null;
  path: string | null;
  open: boolean;
  ahead: number | null;
  landed: boolean | null;
  dirty: boolean | null;
  wip: boolean | null;
}>;
const row = (branch: string, over: Row = {}) => ({
  name: branch.replaceAll("/", "-"),
  branch,
  path: `${ROOT}/${branch.replaceAll("/", "-")}`,
  open: true,
  ahead: 0,
  behind: 0,
  landed: true,
  dirty: false,
  wip: false,
  ...over,
});
const listing = (...repos: { main: string; worktrees: ReturnType<typeof row>[] }[]) =>
  JSON.stringify({ version: 4, repos });

type Mode = {
  list?: string | "missing" | "fails";
  /** What a `wt list` that printed its rows exits with: 1 when it could not inspect one of them. */
  listExit?: number;
  /** What `git status --porcelain -z` prints in the copy, or git failing there; left out, nothing. */
  status?: string | "fails";
  close?: "fails";
  there?: boolean;
  /** Paths that lead through a link: spelled key, lands at value. */
  links?: Record<string, string>;
  /** Where `refs/heads/<name>` points; none, no such branch. */
  tip?: string;
  /** The local branches that hold a commit, as `for-each-ref --contains` prints them. */
  holders?: string[];
  /** The branch's reflog, newest first, or git failing on it; left out, the one entry `tip`. */
  reflog?: string[] | "fails";
  /** `update-ref -d` refuses (the branch moved under it). */
  deleteFails?: boolean;
  /** What reading the branch answers after a refused delete: gone, or git failing; else `tip`. */
  afterDelete?: "missing" | "fails";
};

/** A `wt` that lists what it is given and answers `drop` and `close`; every argv is kept. */
function copies(on: On, first: Mode = {}) {
  let mode = first;
  const runs: { argv: readonly string[]; cwd?: string }[] = [];
  const handed: VcsReleaseInput[] = [];
  const OWN_RELEASE = { isReleased: true as const, note: "claude's own" };
  on("vcs.release", (_$, e) => {
    handed.push(e);
    return OWN_RELEASE;
  });
  on("vcs.list", () => [{ path: "/own", vcs: "git" }]);
  const OWN_STATUS = { unknown: "claude's own" };
  on("vcs.status", () => OWN_STATUS);
  on("fs.stat", (_$, e) => ({
    value: {
      kind: "dir",
      size: 0,
      mtimeMs: 0,
      isLink: false,
      realPath: mode.links?.[e.path] ?? e.path,
    },
  }));
  on("process.run", (_$, e) => {
    runs.push({ argv: e.argv, cwd: e.init?.cwd });
    const [program, verb] = e.argv;
    if (program === "test") return exited(mode.there ? 0 : 1);
    const deleting = runs.some((r) => r.argv[1] === "update-ref");
    if (program === "git" && verb === "rev-parse" && deleting && mode.afterDelete)
      return mode.afterDelete === "missing" ? exited(1) : exited(128, "", "fatal: bad object");
    if (program === "git" && verb === "rev-parse")
      return mode.tip ? exited(0, `${mode.tip}\n`) : exited(1);
    if (program === "git" && verb === "reflog") {
      if (mode.reflog === "fails") return exited(128, "", "fatal: bad revision");
      return exited(0, (mode.reflog ?? (mode.tip ? [mode.tip] : [])).map((h) => `${h}\n`).join(""));
    }
    if (program === "git" && verb === "for-each-ref")
      return exited(0, (mode.holders ?? []).map((r) => `${r}\n`).join(""));
    if (program === "git" && verb === "update-ref")
      return mode.deleteFails ? exited(1, "", "error: cannot lock ref") : exited(0);
    if (program === "git" && verb === "status")
      return mode.status === "fails"
        ? exited(128, "", "fatal: bad object HEAD")
        : exited(0, mode.status ?? "");
    if (program === "git") return exited(2);
    if (mode.list === "missing") return { deny: "spawn wt ENOENT" };
    if (verb === "list") {
      if (mode.list === "fails") return exited(1, "", "wt: not inside a git repository");
      return exited(mode.listExit ?? 0, mode.list ?? listing({ main: MAIN, worktrees: [] }));
    }
    if (verb === "drop") return exited(0, "", "dropped");
    if (verb === "close") return mode.close ? exited(1, "", "mid-rebase") : exited(0, "", "closed");
    return exited(2);
  });
  /** The next ask is answered by `next`: its argv are kept from empty. */
  const use = (next: Mode) => {
    mode = next;
    runs.length = 0;
    handed.length = 0;
  };
  const mutations = () =>
    runs.filter(
      (r) =>
        (r.argv[0] === "wt" && ["drop", "close"].includes(r.argv[1]!)) ||
        (r.argv[0] === "git" && ["update-ref", "branch"].includes(r.argv[1]!)),
    );
  return { runs, mutations, handed, OWN_RELEASE, OWN_STATUS, use, mode: () => mode };
}

const holds = (name: string): VcsStatusInput => ({
  path: `${ROOT}/${name.replaceAll("/", "-")}`,
  name,
  vcs: "git",
});

const release = (name: string, isDiscard: boolean): VcsReleaseInput => ({
  path: `${ROOT}/${name.replaceAll("/", "-")}`,
  name,
  vcs: "git",
  isDiscard,
  reason: "the session ended",
});

test("`vcs.list` is Claude's own list, with the open copies `wt list` shows added by branch", async ($, on) => {
  const w = copies(on, {
    list: listing({
      main: MAIN,
      worktrees: [
        row("feat/login"),
        row("old", { open: false, path: null }),
        row("b", { path: null }),
        // Already on Claude's list: not listed twice.
        row("own", { path: "/own" }),
      ],
    }),
  });
  // Claude's rows stay: the primary checkout and a detached worktree have no row in `wt list`.
  expect(await $.vcs.list({ path: FROM })).toEqual([
    { path: "/own", vcs: "git" },
    { path: `${ROOT}/feat-login`, vcs: "git", branch: "feat/login" },
  ]);
  expect(w.runs).toEqual([{ argv: ["wt", "list", "--json"], cwd: FROM }]);
});

test("`vcs.list` reads the rows of a `wt list` that exits 1 over one it could not inspect", async ($, on) => {
  copies(on, { list: listing({ main: MAIN, worktrees: [row("feat")] }), listExit: 1 });
  expect(await $.vcs.list({ path: FROM })).toEqual([
    { path: "/own", vcs: "git" },
    { path: `${ROOT}/feat`, vcs: "git", branch: "feat" },
  ]);
});

test("`vcs.list` without `wt` is Claude's own list", async ($, on) => {
  copies(on, { list: "missing" });
  expect(await $.vcs.list({ path: FROM })).toEqual([{ path: "/own", vcs: "git" }]);
});

test("`vcs.list` over a `wt` that fails, or prints no list, is Claude's own", async ($, on) => {
  copies(on, { list: "fails" });
  expect(await $.vcs.list({ path: FROM })).toEqual([{ path: "/own", vcs: "git" }]);
});

test("release, a copy with nothing to lose: `wt close` on its folder, discard or not", async ($, on) => {
  const w = copies(on);
  for (const isDiscard of [false, true]) {
    for (const over of [
      { ahead: 0, landed: false },
      { ahead: 3, landed: true },
    ]) {
      w.use({ list: listing({ main: MAIN, worktrees: [row("feat", over)] }) });
      expect(await $.vcs.release(release("feat", isDiscard))).toEqual({ isReleased: true });
      expect(w.mutations()).toEqual([{ argv: ["wt", "close", "--", `${ROOT}/feat`], cwd: MAIN }]);
    }
  }
});

test("release, a `wt list` that exits 1 over another repository still finds the copy", async ($, on) => {
  // One `.wt-repo` naming a deleted repository: its row has no `main`, the listing is whole, exit 1.
  const stale = { name: "gone", main: null, defaultBranch: null, error: "no longer exists" };
  const list = JSON.stringify({
    version: 4,
    repos: [
      { ...stale, worktrees: [] },
      { main: MAIN, worktrees: [row("feat")] },
    ],
  });
  const w = copies(on, { list, listExit: 1 });
  expect(await $.vcs.release(release("feat", false))).toEqual({ isReleased: true });
  expect(w.mutations()).toEqual([{ argv: ["wt", "close", "--", `${ROOT}/feat`], cwd: MAIN }]);
  expect(w.handed).toEqual([]);
  // A value it could not read in the copy's own row is still never safe to close.
  w.use({ list: listing({ main: MAIN, worktrees: [row("feat", { dirty: null })] }), listExit: 1 });
  expect(await $.vcs.release(release("feat", false))).toHaveProperty("kept");
  expect(w.mutations()).toEqual([]);
});

test("release, a discard of a copy with changes: `wt close`, with the way back", async ($, on) => {
  const w = copies(on);
  for (const over of [{ dirty: true }, { wip: true }, { ahead: 2, landed: false }]) {
    w.use({ list: listing({ main: MAIN, worktrees: [row("feat", over)] }) });
    expect(await $.vcs.release(release("feat", true))).toEqual({
      isReleased: true,
      note: "wt new feat brings its changes back",
    });
    expect(w.mutations()).toEqual([{ argv: ["wt", "close", "--", `${ROOT}/feat`], cwd: MAIN }]);
  }
});

test("release, a copy with changes that was not discarded is kept, and nothing is run on it", async ($, on) => {
  const w = copies(on);
  for (const over of [{ dirty: true }, { wip: true }, { ahead: 2, landed: false }]) {
    w.use({ list: listing({ main: MAIN, worktrees: [row("feat", over)] }) });
    const kept = await $.vcs.release(release("feat", false));
    expect(kept).toMatchObject({ kept: expect.stringContaining("not discarded") });
    expect(w.mutations()).toEqual([]);
  }
});

test("release, a copy whose state `wt` could not read is never dropped", async ($, on) => {
  const w = copies(on);
  for (const over of [{ dirty: null }, { wip: null }, { ahead: null, landed: null }]) {
    w.use({ list: listing({ main: MAIN, worktrees: [row("feat", over)] }) });
    expect(await $.vcs.release(release("feat", false))).toHaveProperty("kept");
    expect(w.mutations()).toEqual([]);
  }
});

test("release, a copy already gone is released without an error", async ($, on) => {
  const w = copies(on);
  // No row at all, and a closed row: the folder is gone, the work (if any) is on the branch.
  for (const worktrees of [[], [row("feat", { open: false, path: null, wip: true })]]) {
    w.use({ list: listing({ main: MAIN, worktrees }) });
    expect(await $.vcs.release(release("feat", false))).toEqual({ isReleased: true });
    expect(w.mutations()).toEqual([]);
  }
});

test("release, a folder `wt` does not know is Claude's to release", async ($, on) => {
  const w = copies(on, { there: true });
  expect(await $.vcs.release(release("feat", true))).toEqual(w.OWN_RELEASE);
  expect(w.handed).toHaveLength(1);
  expect(w.mutations()).toEqual([]);
});

test("release, a `close` that `wt` refuses keeps the copy, never Claude's own removal", async ($, on) => {
  const clean = listing({ main: MAIN, worktrees: [row("feat")] });
  const w = copies(on, { list: clean, close: "fails" });
  expect(await $.vcs.release(release("feat", false))).toMatchObject({ kept: expect.any(String) });
  expect(w.handed).toEqual([]);
  const dirty = listing({ main: MAIN, worktrees: [row("feat", { dirty: true })] });
  w.use({ list: dirty, close: "fails" });
  expect(await $.vcs.release(release("feat", true))).toMatchObject({ kept: expect.any(String) });
});

test("release, the copy is the open row on the branch at the path, in whichever repository", async ($, on) => {
  const a = { main: "/a", worktrees: [row("feat", { path: "/wt/a/feat" })] };
  const b = { main: "/b", worktrees: [row("feat", { path: "/wt/b/feat", dirty: true })] };
  const w = copies(on, { list: listing(a, b) });
  expect(await $.vcs.release({ ...release("feat", true), path: "/wt/a/feat" })).toEqual({
    isReleased: true,
  });
  expect(w.mutations()).toEqual([{ argv: ["wt", "close", "--", "/wt/a/feat"], cwd: "/a" }]);
});

test("release, a single row on the branch whose folder is another is nobody's to close: Claude's own", async ($, on) => {
  const other = { main: "/b", worktrees: [row("feat", { path: "/wt/b/feat" })] };
  const w = copies(on, { list: listing(other), there: true });
  expect(await $.vcs.release({ ...release("feat", true), path: "/own/feat" })).toEqual(
    w.OWN_RELEASE,
  );
  expect(w.mutations()).toEqual([]);
  // The folder gone too: released, still nothing closed.
  w.use({ list: listing(other) });
  expect(await $.vcs.release({ ...release("feat", true), path: "/own/feat" })).toEqual({
    isReleased: true,
  });
  expect(w.mutations()).toEqual([]);
});

test("release, the primary checkout is never the copy", async ($, on) => {
  const w = copies(on, {
    list: listing({ main: MAIN, worktrees: [row("main", { path: MAIN })] }),
    there: true,
  });
  expect(await $.vcs.release({ ...release("main", true), path: MAIN })).toEqual(w.OWN_RELEASE);
  expect(w.mutations()).toEqual([]);
});

test("release, a row spelled through a link to the folder is the copy, and is closed by its own spelling", async ($, on) => {
  const spelled = "/link/repo/feat";
  const w = copies(on, {
    list: listing({ main: MAIN, worktrees: [row("feat", { path: spelled })] }),
    links: { [spelled]: `${ROOT}/feat` },
  });
  expect(await $.vcs.release(release("feat", false))).toEqual({ isReleased: true });
  expect(w.mutations()).toEqual([{ argv: ["wt", "close", "--", spelled], cwd: MAIN }]);
});

test("release, without `wt`, a name `wt` could read as an option, or a copy of another system: Claude's own", async ($, on) => {
  const w = copies(on, { list: "missing" });
  expect(await $.vcs.release(release("feat", true))).toEqual(w.OWN_RELEASE);
  expect(await $.vcs.release(release("-h", true))).toEqual(w.OWN_RELEASE);
  expect(await $.vcs.release({ ...release("feat", true), vcs: "jj" })).toEqual(w.OWN_RELEASE);
  expect(w.runs.filter((r) => r.argv.includes("-h"))).toEqual([]);
});

// A copy made from a feature branch's HEAD: `wt` counts the feature's commits as its own.

const START = "fedcba9876543210fedcba9876543210fedcba98";
const MOVED = "1111111111111111111111111111111111111111";
const fromFeature = (branch: string, over: Row = {}) =>
  listing({ main: MAIN, worktrees: [row(branch, { ahead: 2, landed: false, ...over })] });
/** The feature branch holds the start; so does the copy's own branch. */
const held = (branch: string) => ["refs/heads/feature", `refs/heads/${branch}`];
const startAt = (branch: string, commit = START) => ({
  [`start:${ROOT}/${branch.replaceAll("/", "-")}`]: { name: branch, commit },
});

test("release, a clean copy still at the commit it started from: closed, its branch deleted only while it points there", async ($, on) => {
  const kept = remember(on);
  const w = copies(on);
  for (const name of ["feat", "feat/login"]) {
    for (const isDiscard of [false, true]) {
      for (const [key, value] of Object.entries(startAt(name))) kept.set(key, value);
      w.use({ list: fromFeature(name), tip: START, holders: held(name) });
      expect(await $.vcs.release(release(name, isDiscard))).toEqual({ isReleased: true });
      const folder = `${ROOT}/${name.replaceAll("/", "-")}`;
      expect(w.mutations()).toEqual([
        { argv: ["wt", "close", "--", folder], cwd: MAIN },
        {
          argv: ["git", "update-ref", "--no-deref", "-d", `refs/heads/${name}`, START],
          cwd: MAIN,
        },
      ]);
      // Released, the copy's start is forgotten.
      expect([...kept.keys()]).toEqual([]);
    }
  }
});

test("release, a copy from a feature branch whose tip moved, or that holds changes, is released as before", async ($, on) => {
  remember(on, startAt("feat"));
  const w = copies(on);
  for (const mode of [
    { list: fromFeature("feat"), tip: MOVED },
    { list: fromFeature("feat", { dirty: true }), tip: START },
    { list: fromFeature("feat", { wip: true }), tip: START },
    { list: fromFeature("feat", { dirty: null }), tip: START },
  ]) {
    w.use({ ...mode, holders: held("feat") });
    expect(await $.vcs.release(release("feat", false))).toHaveProperty("kept");
    expect(w.mutations()).toEqual([]);
  }
  // A discard closes it with the way back, and leaves its branch alone.
  w.use({ list: fromFeature("feat"), tip: MOVED, holders: held("feat") });
  expect(await $.vcs.release(release("feat", true))).toEqual({
    isReleased: true,
    note: "wt new feat brings its changes back",
  });
  expect(w.mutations()).toEqual([{ argv: ["wt", "close", "--", `${ROOT}/feat`], cwd: MAIN }]);
});

test("release, a copy from a feature branch with no start remembered for it is released as before", async ($, on) => {
  const kept = remember(on);
  const w = copies(on);
  for (const store of [
    {},
    // Another name in the same folder, a commit that is no whole id, a value of another shape.
    { [`start:${ROOT}/feat`]: { name: "feat-x", commit: START } },
    { [`start:${ROOT}/feat`]: { name: "feat", commit: "HEAD" } },
    { [`start:${ROOT}/feat`]: { name: "feat", commit: "--all" } },
    { [`start:${ROOT}/feat`]: START },
  ]) {
    kept.clear();
    for (const [key, value] of Object.entries(store)) kept.set(key, value);
    w.use({ list: fromFeature("feat"), tip: START, holders: held("feat") });
    expect(await $.vcs.release(release("feat", false))).toHaveProperty("kept");
    expect(w.mutations()).toEqual([]);
    expect(w.runs.filter((r) => r.argv.includes("--all") && r.argv[0] === "git")).toEqual([]);
  }
});

test("release, a start no other branch holds is the copy's own work: kept as before", async ($, on) => {
  remember(on, startAt("feat"));
  const w = copies(on, { list: fromFeature("feat"), tip: START, holders: ["refs/heads/feat"] });
  expect(await $.vcs.release(release("feat", false))).toHaveProperty("kept");
  expect(w.mutations()).toEqual([]);
});

test("release, a branch that moved between the close and the delete is kept, and the person told", async ($, on) => {
  const kept = remember(on, startAt("feat"));
  const again = () => Object.entries(startAt("feat")).forEach(([k, v]) => kept.set(k, v));
  const w = copies(on, {
    list: fromFeature("feat"),
    tip: START,
    holders: held("feat"),
    deleteFails: true,
  });
  expect(await $.vcs.release(release("feat", false))).toEqual({
    isReleased: true,
    note: "the branch feat is kept: wt new feat reopens it",
  });
  expect(w.mutations().map((r) => r.argv.slice(0, 2))).toEqual([
    ["wt", "close"],
    ["git", "update-ref"],
  ]);
  // A refused delete whose check then fails cannot say the branch is gone: the note stays.
  again();
  w.use({ ...w.mode(), afterDelete: "fails" });
  expect(await $.vcs.release(release("feat", false))).toEqual({
    isReleased: true,
    note: "the branch feat is kept: wt new feat reopens it",
  });
  // Only git's own "no such branch" drops it.
  again();
  w.use({ ...w.mode(), afterDelete: "missing" });
  expect(await $.vcs.release(release("feat", false))).toEqual({ isReleased: true });
});

test("release, a branch at its start again after it moved (a commit reset away) is kept as before", async ($, on) => {
  remember(on, startAt("feat"));
  const w = copies(on, { list: fromFeature("feat"), tip: START, holders: held("feat") });
  // Newest first: back at the start after a commit of its own; then an empty reflog, one that
  // names another commit, and one git could not read.
  for (const reflog of [[START, MOVED, START], [], [MOVED], "fails" as const]) {
    w.use({ ...w.mode(), reflog });
    expect(await $.vcs.release(release("feat", false))).toHaveProperty("kept");
    expect(w.mutations()).toEqual([]);
  }
});

test("release, a `close` that `wt` refuses keeps a copy at its start, branch and all", async ($, on) => {
  const kept = remember(on, startAt("feat"));
  const w = copies(on, {
    list: fromFeature("feat"),
    tip: START,
    holders: held("feat"),
    close: "fails",
  });
  expect(await $.vcs.release(release("feat", false))).toMatchObject({ kept: expect.any(String) });
  expect(w.mutations().map((r) => r.argv[1])).toEqual(["close"]);
  expect([...kept.keys()]).toEqual([`start:${ROOT}/feat`]);
});

test("release, a copy already gone forgets its start", async ($, on) => {
  const kept = remember(on, startAt("feat"));
  copies(on, { list: listing({ main: MAIN, worktrees: [] }) });
  expect(await $.vcs.release(release("feat", false))).toEqual({ isReleased: true });
  expect([...kept.keys()]).toEqual([]);
});

// vcs.status: what a copy `wt` made holds. Without an answer the engine reads it as unknown and keeps it.

test("status, a copy with nothing to lose reads clean, from its own row of `wt list`", async ($, on) => {
  const w = copies(on);
  for (const over of [
    { ahead: 0, landed: false },
    { ahead: 3, landed: true },
  ]) {
    w.use({ list: listing({ main: MAIN, worktrees: [row("feat/login", over)] }) });
    expect(await $.vcs.status(holds("feat/login"))).toEqual({ changes: [], unpublished: 0 });
    expect(w.runs).toEqual([
      { argv: ["wt", "list", "--json", "."], cwd: `${ROOT}/feat-login` },
      {
        argv: ["git", "status", "--porcelain", "-z", "--untracked-files=all"],
        cwd: `${ROOT}/feat-login`,
      },
    ]);
  }
});

test("status, what is uncommitted is listed as git has it: a rename is a delete and an add", async ($, on) => {
  const status = [
    " M src/a.ts",
    "A  src/new.ts",
    " D src/gone.ts",
    "?? notes.md",
    "UU src/both.ts",
    "AA src/twice.ts",
    "R  src/to.ts",
    "src/from.ts",
    "C  src/copy.ts",
    "src/a.ts",
    "",
  ].join("\0");
  copies(on, { list: listing({ main: MAIN, worktrees: [row("feat", { dirty: true })] }), status });
  expect(await $.vcs.status(holds("feat"))).toEqual({
    changes: [
      { path: "src/a.ts", state: "modified" },
      { path: "src/new.ts", state: "added" },
      { path: "src/gone.ts", state: "deleted" },
      { path: "notes.md", state: "untracked" },
      { path: "src/both.ts", state: "conflict" },
      { path: "src/twice.ts", state: "conflict" },
      { path: "src/from.ts", state: "deleted" },
      { path: "src/to.ts", state: "added" },
      { path: "src/copy.ts", state: "added" },
    ],
    unpublished: 0,
  });
});

test("status, commits outside the default branch and a wip commit are what a removal would lose", async ($, on) => {
  const w = copies(on);
  for (const [over, unpublished] of [
    [{ ahead: 2, landed: false }, 2],
    [{ ahead: 2, landed: false, wip: true }, 2],
    [{ ahead: 0, landed: false, wip: true }, 1],
    [{ ahead: 3, landed: true, wip: true }, 1],
  ] as const) {
    w.use({ list: listing({ main: MAIN, worktrees: [row("feat", over)] }) });
    expect(await $.vcs.status(holds("feat"))).toEqual({ changes: [], unpublished });
  }
});

test("status, a copy `wt` or git could not read is unknown, which keeps it", async ($, on) => {
  const w = copies(on);
  for (const over of [{ dirty: null }, { wip: null }, { ahead: null, landed: null }]) {
    w.use({ list: listing({ main: MAIN, worktrees: [row("feat", over)] }), listExit: 1 });
    expect(await $.vcs.status(holds("feat"))).toEqual({ unknown: "wt could not read feat" });
  }
  w.use({ list: listing({ main: MAIN, worktrees: [row("feat")] }), status: "fails" });
  expect(await $.vcs.status(holds("feat"))).toEqual({ unknown: "git could not read feat" });
  // `wt` read it as changed and git lists nothing: neither reading is taken for clean.
  w.use({ list: listing({ main: MAIN, worktrees: [row("feat", { dirty: true })] }) });
  expect(await $.vcs.status(holds("feat"))).toHaveProperty("unknown");
});

test("status, a clean copy still at the feature branch's commit it started from holds nothing", async ($, on) => {
  remember(on, startAt("feat"));
  const w = copies(on, { list: fromFeature("feat"), tip: START, holders: held("feat") });
  expect(await $.vcs.status(holds("feat"))).toEqual({ changes: [], unpublished: 0 });
  // Its branch moved, or no other branch holds the start: `wt`'s count stands, as at a release.
  w.use({ list: fromFeature("feat"), tip: MOVED, holders: held("feat") });
  expect(await $.vcs.status(holds("feat"))).toEqual({ changes: [], unpublished: 2 });
  w.use({ list: fromFeature("feat"), tip: START, holders: ["refs/heads/feat"] });
  expect(await $.vcs.status(holds("feat"))).toEqual({ changes: [], unpublished: 2 });
  expect(w.mutations()).toEqual([]);
});

test("status, a folder that is no copy of `wt`'s is Claude's to answer for", async ($, on) => {
  const w = copies(on, { list: "missing" });
  expect(await $.vcs.status(holds("feat"))).toEqual(w.OWN_STATUS);
  // No row on the branch at the path, the primary checkout, and a `wt` outside a repository.
  w.use({ list: listing({ main: MAIN, worktrees: [row("feat", { path: "/wt/b/feat" })] }) });
  expect(await $.vcs.status(holds("feat"))).toEqual(w.OWN_STATUS);
  w.use({ list: listing({ main: MAIN, worktrees: [row("main", { path: MAIN })] }) });
  expect(await $.vcs.status({ ...holds("main"), path: MAIN })).toEqual(w.OWN_STATUS);
  w.use({ list: "fails" });
  expect(await $.vcs.status(holds("feat"))).toEqual(w.OWN_STATUS);
});

test("status, with no name, a name `wt` could read as an option, or another system: Claude's own, and `wt` is not asked", async ($, on) => {
  const w = copies(on, { list: listing({ main: MAIN, worktrees: [row("feat")] }) });
  expect(await $.vcs.status({ path: `${ROOT}/feat`, vcs: "git" })).toEqual(w.OWN_STATUS);
  expect(await $.vcs.status(holds("-h"))).toEqual(w.OWN_STATUS);
  expect(await $.vcs.status({ ...holds("feat"), vcs: "jj" })).toEqual(w.OWN_STATUS);
  expect(w.runs).toEqual([]);
});
