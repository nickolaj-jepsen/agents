/**
 * Claude's adapter for `wt`: a working copy Claude asks for (`--worktree <name>`, EnterWorktree, a
 * subagent's `isolation: "worktree"`) is made by `wt new`, so it sits where `wt` keeps its
 * worktrees and `wt list`, `wt land` and `wt close` know it. `wt` ships with the system config,
 * not with this plugin: where it is missing, fails, or the folder is no git repository, the hook
 * hands the ask to Claude's own behaviour (`next(e)`), which makes a Git worktree as it would
 * without this plugin.
 */
import type { EngineInterface, Register, VcsIsolateInput } from "claude-code";

/** How long `wt new` may take: it may fetch origin and copy `.worktreeinclude` paths. */
const WT_TIMEOUT = 120_000;

/**
 * Whether a name can reach `wt` as its `name` argument and mean only that: every `/`-separated part
 * made of letters, digits, `.`, `_` and `-`, none empty, `.` or `..`, and none starting with `-`.
 * The engine promises the same of the names it hands a hook; this holds without that promise, so
 * a name the model shaped is never read as an option (`--help`, `-h`) or split into a second
 * argument (a space or a newline: the argv has no shell, but `wt` would still get a name that
 * names no branch).
 */
const isPlainName = (name: string) =>
  name.length > 0 &&
  name
    .split("/")
    .every((part) => /^[A-Za-z0-9._][A-Za-z0-9._-]*$/.test(part) && part !== "." && part !== "..");

type Ran = { ok: true; stdout: string } | { ok: false; stderr: string };

/** Runs a program with an argv and no shell; a missing program or a timeout is a failure, not a throw. */
async function run($: EngineInterface, argv: string[], cwd: string): Promise<Ran> {
  try {
    const ran = await $.process.run(argv, { cwd, timeoutMs: WT_TIMEOUT });
    return ran.exitCode === 0
      ? { ok: true, stdout: ran.stdout }
      : { ok: false, stderr: ran.stderr };
  } catch {
    return { ok: false, stderr: "" };
  }
}

/** The folder `wt new` printed: its last line on stdout (its progress goes to stderr). */
const printedPath = (stdout: string) => {
  const path = stdout.trim().split("\n").at(-1)?.trim();
  return path && path.startsWith("/") ? path : undefined;
};

/**
 * Opens the copy `name` with `wt new`, or the one already open under it. `head` starts a new branch
 * from the commit `from` has checked out (`wt` resolves a base in the primary checkout, so `HEAD`
 * would name that one's); `fresh` takes `wt`'s own default, the latest default branch. `wt` takes a
 * base only for a new branch and refuses it for one already open or already there, which is the
 * same copy asked for again: that copy is opened without one.
 */
async function wtNew($: EngineInterface, e: VcsIsolateInput) {
  let base: string | undefined;
  if (e.base === "head") {
    const head = await run($, ["git", "rev-parse", "--verify", "HEAD"], e.from);
    if (!head.ok) return undefined;
    base = head.stdout.trim();
    // A commit id, never an option: anything else is not what `rev-parse --verify` prints.
    if (!/^[0-9a-f]{7,64}$/.test(base)) return undefined;
  }
  const made = await run($, ["wt", "new", e.name, ...(base ? [base] : [])], e.from);
  if (made.ok) return printedPath(made.stdout);
  // Only a refusal of the base itself (the copy or branch is there already) is the same copy asked
  // for again; any other failure must not become a new branch off `wt`'s default base.
  if (!base || !made.stderr.includes("a base applies only to a new branch")) return undefined;
  const opened = await run($, ["wt", "new", e.name], e.from);
  return opened.ok ? printedPath(opened.stdout) : undefined;
}

export const register: Register = (on) => {
  on("vcs.isolate", async ($, e, next) => {
    if (!isPlainName(e.name)) return next(e);
    const path = await wtNew($, e);
    if (!path) return next(e);
    // `wt new <name>` also prints a registered worktree whose folder is merely called `<name>`;
    // work only in a folder that is on the branch `<name>`. A detached HEAD fails `symbolic-ref`.
    const checked = await run($, ["git", "symbolic-ref", "--short", "HEAD"], path);
    if (!checked.ok || checked.stdout.trim() !== e.name) return next(e);
    return { path, vcs: "git", branch: e.name };
  });
};
