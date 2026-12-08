/**
 * The `vcs.isolate` hook against a `wt` and a `git` the test answers for: the copy `wt new`
 * printed, the same copy asked for twice, and Claude's own worktree (`next(e)`) wherever `wt`
 * cannot make one. The session that sits in the copy is the `isolate` scenario's.
 */
import type { On, VcsIsolateInput } from "claude-code";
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
