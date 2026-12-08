/**
 * Claude's adapter for `wt`: a working copy Claude asks for (`--worktree <name>`, EnterWorktree, a
 * subagent's `isolation: "worktree"`) is made by `wt new`, so it sits where `wt` keeps its
 * worktrees and `wt list`, `wt land` and `wt close` know it. `wt` ships with the system config,
 * not with this plugin: where it is missing, fails, or the folder is no git repository, the hook
 * hands the ask to Claude's own behaviour (`next(e)`), which makes a Git worktree as it would
 * without this plugin.
 *
 * A copy this plugin answered is its own to the end: Claude reads no version control there, so
 * `vcs.status` says what the copy holds (without it every copy reads as unknown and is kept) and
 * `vcs.release` closes it with `wt close`.
 */
import type {
  EngineInterface,
  Register,
  VcsChange,
  VcsIsolateInput,
  VcsReleaseInput,
  VcsStatusInput,
  VcsStatusResult,
} from "claude-code";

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

/** A failure's `exitCode` is the program's own; none when it could not run or ran out of time. */
type Ran = { ok: true; stdout: string } | { ok: false; stderr: string; exitCode?: number };

/** Runs a program with an argv and no shell; a missing program or a timeout is a failure, not a throw. */
async function run($: EngineInterface, argv: string[], cwd?: string): Promise<Ran> {
  try {
    const ran = await $.process.run(argv, { ...(cwd ? { cwd } : {}), timeoutMs: WT_TIMEOUT });
    return ran.exitCode === 0
      ? { ok: true, stdout: ran.stdout }
      : { ok: false, stderr: ran.stderr, exitCode: ran.exitCode };
  } catch {
    return { ok: false, stderr: "" };
  }
}

/** The folder `wt new` printed: its last line on stdout (its progress goes to stderr). */
const printedPath = (stdout: string) => {
  const path = stdout.trim().split("\n").at(-1)?.trim();
  return path && path.startsWith("/") ? path : undefined;
};

/** A whole commit id (SHA-1 or SHA-256), the only kind remembered or handed to `update-ref`. */
const isCommit = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(id);

/**
 * Opens the copy `name` with `wt new`, or the one already open under it. `head` starts a new branch
 * from the commit `from` has checked out (`wt` resolves a base in the primary checkout, so `HEAD`
 * would name that one's); `fresh` takes `wt`'s own default, the latest default branch. `wt` takes a
 * base only for a new branch and refuses it for one already open or already there, which is the
 * same copy asked for again: that copy is opened without one.
 *
 * `start` is the commit a branch `wt` made just now starts at, and only then: a branch that was
 * already there may hold commits of its own, so a copy opened again has none.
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
  if (made.ok) {
    const path = printedPath(made.stdout);
    return path && { path, start: isCommit(base) ? base : undefined };
  }
  // Only a refusal of the base itself (the copy or branch is there already) is the same copy asked
  // for again; any other failure must not become a new branch off `wt`'s default base.
  if (!base || !made.stderr.includes("a base applies only to a new branch")) return undefined;
  const opened = await run($, ["wt", "new", e.name], e.from);
  const path = opened.ok ? printedPath(opened.stdout) : undefined;
  return path && { path, start: undefined };
}

/**
 * Where the plugin's store keeps the commit a copy started at: under the copy's folder, links
 * resolved, which one repository's copy holds at a time. The entry also names the branch, so a
 * folder reused for another name (`feat/x` and `feat-x` share one) reads nothing.
 */
const startKey = (folder: string) => `start:${folder}`;
type Start = { name: string; commit: string };

/** The commit the copy at `folder` on branch `name` started at, if this plugin made its branch. */
async function startOf($: EngineInterface, folder: string, name: string) {
  try {
    const kept = (await $.store.get(startKey(folder))) as Partial<Start> | undefined;
    return kept?.name === name && isCommit(kept.commit) ? kept.commit : undefined;
  } catch {
    return undefined;
  }
}

/** Forgets a copy's start; a store that cannot be written leaves an entry the tip check still guards. */
async function forget($: EngineInterface, folder: string) {
  try {
    await $.store.delete(startKey(folder));
  } catch {
    // Read again only for the same folder and name, and acted on only while the tip is that commit.
  }
}

/**
 * Reads `refs/heads/<name>` in the primary checkout: the commit it points at, `missing` only where
 * git says there is no such branch (`--verify --quiet` exits 1), and undefined where it cannot tell.
 */
async function tipOf($: EngineInterface, main: string, name: string) {
  const tip = await run($, ["git", "rev-parse", "--verify", "--quiet", `refs/heads/${name}`], main);
  if (!tip.ok) return tip.exitCode === 1 ? ("missing" as const) : undefined;
  const id = tip.stdout.trim();
  return isCommit(id) ? id : undefined;
}

/**
 * Whether the branch never moved since it was made at `start`: its reflog is that one entry. A
 * commit made and reset away leaves the tip at `start` again, and the reflog is its only way back.
 */
async function neverMoved($: EngineInterface, main: string, name: string, start: string) {
  const log = await run($, ["git", "reflog", "show", "--format=%H", `refs/heads/${name}`], main);
  if (!log.ok) return false;
  const entries = log.stdout.split("\n").filter((line) => line.trim() !== "");
  return entries.length === 1 && entries[0]!.trim() === start;
}

/**
 * Whether the copy on branch `name` holds nothing of its own though `wt` counts it ahead: it was
 * made from a commit outside the default branch (a feature branch's HEAD), it is clean, it has no
 * wip commit, its branch never moved from the commit it started at, and another local branch holds
 * that commit, so deleting this one loses nothing.
 */
async function holdsOnlyItsStart($: EngineInterface, main: string, row: Row, start?: string) {
  if (!start || row.dirty !== false || row.wip !== false || !row.branch) return false;
  if ((await tipOf($, main, row.branch)) !== start) return false;
  if (!(await neverMoved($, main, row.branch, start))) return false;
  const holders = await run(
    $,
    ["git", "for-each-ref", "--contains", start, "--format=%(refname)", "refs/heads"],
    main,
  );
  return (
    holders.ok &&
    holders.stdout
      .split("\n")
      .some((ref) => ref.trim() !== "" && ref.trim() !== `refs/heads/${row.branch}`)
  );
}

/** A worktree row of `wt list --json`, the fields the hooks read; a value git could not answer is null. */
type Row = {
  name: string;
  branch: string | null;
  path: string | null;
  open: boolean;
  ahead: number | null;
  landed: boolean | null;
  dirty: boolean | null;
  wip: boolean | null;
};
type Repo = { main: string; worktrees: Row[] };

/**
 * The repositories `wt list --json` printed, or undefined for output that is not that. A
 * repository `wt` could not find (a `.wt-repo` naming one that was deleted) has no `main` and is
 * left out.
 */
function parseList(stdout: string): Repo[] | undefined {
  try {
    const repos = (JSON.parse(stdout) as { repos?: unknown }).repos;
    if (!Array.isArray(repos)) return undefined;
    return repos.filter(
      (r): r is Repo =>
        typeof r?.main === "string" && Array.isArray(r.worktrees) && r.worktrees.every(Boolean),
    );
  } catch {
    return undefined;
  }
}

/**
 * What `wt list --json` printed, whatever it exited with: it prints every row it could read and
 * then exits 1 when anything could not be inspected, which one stale repository under the root is
 * enough for. A value it could not read is null in its row, and null is never read as safe to
 * close. Undefined where `wt` is missing or printed no list (outside a repository).
 */
async function wtList($: EngineInterface, flags: string[], cwd?: string) {
  try {
    const ran = await $.process.run(["wt", "list", "--json", ...flags], {
      ...(cwd ? { cwd } : {}),
      timeoutMs: WT_TIMEOUT,
    });
    return parseList(ran.stdout);
  } catch {
    return undefined;
  }
}

/** Nothing a release could lose: no uncommitted change, no wip commit, no commit outside the default branch. */
const holdsNothing = (r: Row) =>
  r.dirty === false && r.wip === false && (r.ahead === 0 || r.landed === true);

/** Where a path lands, links resolved; the path as spelled when it cannot be resolved. */
async function resolved($: EngineInterface, path: string) {
  try {
    return (await $.fs.stat(path, { resolve: true })).realPath ?? path;
  } catch {
    return path;
  }
}

/**
 * The copy Claude asked to release: the open row on the branch `name` (the row's own `name` is its
 * folder's, `feat-login` for `feat/login`) whose folder is `path`, both resolved, as `wt` may spell
 * the row's through a link. Never the primary checkout, never another repository's worktree or a
 * person's own on the same branch name.
 */
async function findCopy($: EngineInterface, repos: Repo[], name: string, path: string) {
  const here = await resolved($, path);
  for (const repo of repos) {
    for (const row of repo.worktrees) {
      if (!row.open || row.branch !== name || !row.path || row.path === repo.main) continue;
      if ((await resolved($, row.path)) === here) return { repo, row: { ...row, path: row.path } };
    }
  }
  return undefined;
}

async function release($: EngineInterface, e: VcsReleaseInput) {
  // Every repository under the root, from wherever Claude is: the copy's own folder may be gone.
  const repos = await wtList($, ["--all"]);
  if (!repos) return undefined;
  const folder = await resolved($, e.path);
  const found = await findCopy($, repos, e.name, e.path);
  if (!found) {
    // No open row at the path: a copy already gone is released. A folder still there is not `wt`'s
    // (Claude made it itself when `wt` could not), so it is Claude's to release.
    const there = await run($, ["test", "-e", e.path]);
    if (there.ok) return undefined;
    await forget($, folder);
    return { isReleased: true as const };
  }
  const answer = await releaseRow($, e, found.repo, found.row, folder);
  if (answer.isReleased) await forget($, folder);
  return answer;
}

async function releaseRow(
  $: EngineInterface,
  e: VcsReleaseInput,
  repo: Repo,
  row: Row & { path: string },
  folder: string,
) {
  // Both calls name the vetted row's folder, not the name, and run from the primary checkout:
  // `wt close` refuses from inside the folder it removes. A failing `close` stays `kept`, never
  // `next(e)`: Claude's own removal is for a `wt` that is missing or unreadable, not for one that
  // refused (mid-rebase, mid-merge, unsaved work in a submodule), whose copy it must not remove.
  const start = holdsNothing(row) ? undefined : await startOf($, folder, e.name);
  if (start && (await holdsOnlyItsStart($, repo.main, row, start))) {
    // `wt close` keeps a branch with commits outside the default branch; this one's are its
    // start's. It goes only while it still points there: work `close` saved as a wip commit, or a
    // commit made since, moves the tip and keeps the branch.
    const closed = await run($, ["wt", "close", "--", row.path], repo.main);
    if (!closed.ok)
      return { kept: `wt could not close ${e.name}: ${closed.stderr.trim() || "it failed"}` };
    const ref = `refs/heads/${e.name}`;
    const deleted = await run($, ["git", "update-ref", "--no-deref", "-d", ref, start], repo.main);
    // Without the note only where the branch is known gone: a check that fails cannot say so.
    if (deleted.ok || (await tipOf($, repo.main, e.name)) === "missing")
      return { isReleased: true as const };
    return {
      isReleased: true as const,
      note: `the branch ${e.name} is kept: wt new ${e.name} reopens it`,
    };
  }
  if (holdsNothing(row)) {
    // `wt close` also deletes the branch once all its commits are in the default branch, and keeps
    // any work the copy gained since the list, where `wt drop` would delete it landed or not.
    const closed = await run($, ["wt", "close", "--", row.path], repo.main);
    return closed.ok
      ? { isReleased: true as const }
      : { kept: `wt could not close ${e.name}: ${closed.stderr.trim() || "it failed"}` };
  }
  if (!e.isDiscard) return { kept: `${e.name} holds changes that were not discarded` };
  const closed = await run($, ["wt", "close", "--", row.path], repo.main);
  return closed.ok
    ? { isReleased: true as const, note: `wt new ${e.name} brings its changes back` }
    : { kept: `wt could not close ${e.name}: ${closed.stderr.trim() || "it failed"}` };
}

/**
 * `git status --porcelain -z` as the engine's changes. A record is `XY path`, and a rename or a
 * copy is followed by the name it came from: a rename is that name deleted and the new one added.
 */
function parseChanges(stdout: string): VcsChange[] {
  const changes: VcsChange[] = [];
  const records = stdout.split("\0");
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    if (record.length < 4) continue;
    const x = record[0]!;
    const y = record[1]!;
    const path = record.slice(3);
    const moved = x === "R" || y === "R";
    const from = moved || x === "C" || y === "C" ? records[++i] : undefined;
    if (x === "?") changes.push({ path, state: "untracked" });
    else if (x === "U" || y === "U" || (x === y && (x === "A" || x === "D")))
      changes.push({ path, state: "conflict" });
    else if (from !== undefined) {
      if (moved && from) changes.push({ path: from, state: "deleted" });
      changes.push({ path, state: "added" });
    } else if (x === "D" || y === "D") changes.push({ path, state: "deleted" });
    else if (x === "A") changes.push({ path, state: "added" });
    else changes.push({ path, state: "modified" });
  }
  return changes;
}

/**
 * What a copy `wt` made holds, or undefined where the folder is not one (Claude's own worktree,
 * a copy of another repository's `wt`): the uncommitted changes as git lists them, and the commits
 * `wt` counts outside the default branch. It reads as holding nothing exactly where `release`
 * closes it without a discard, so a copy that read clean is not then kept: nothing ahead or all
 * of it landed, or still at the commit of the feature branch it started from. Anything `wt` or git
 * could not read is unknown, which keeps the copy.
 */
async function status(
  $: EngineInterface,
  e: VcsStatusInput & { name: string },
): Promise<VcsStatusResult | undefined> {
  const repos = await wtList($, ["."], e.path);
  const found = repos && (await findCopy($, repos, e.name, e.path));
  if (!found) return undefined;
  const { repo, row } = found;
  const read = await run(
    $,
    ["git", "status", "--porcelain", "-z", "--untracked-files=all"],
    row.path,
  );
  if (!read.ok) return { unknown: `git could not read ${e.name}` };
  const changes = parseChanges(read.stdout);
  if (row.dirty === null || row.wip === null || (row.ahead === null && row.landed !== true))
    return { unknown: `wt could not read ${e.name}` };
  if (holdsNothing(row)) return { changes, unpublished: 0 };
  const start = await startOf($, await resolved($, e.path), e.name);
  if (await holdsOnlyItsStart($, repo.main, row, start)) return { changes, unpublished: 0 };
  // A wip commit is a commit `wt close` made of uncommitted work: one at least, whatever is counted.
  const ahead = row.landed === true ? 0 : (row.ahead ?? 0);
  const unpublished = Math.max(ahead, row.wip ? 1 : 0);
  // `wt` read the copy as changed and git lists nothing: it moved between the two readings.
  if (changes.length === 0 && unpublished === 0) return { unknown: `${e.name} is changing` };
  return { changes, unpublished };
}

export const register: Register = (on) => {
  on("vcs.isolate", async ($, e, next) => {
    if (!isPlainName(e.name)) return next(e);
    const made = await wtNew($, e);
    if (!made) return next(e);
    const { path, start } = made;
    // `wt new <name>` also prints a registered worktree whose folder is merely called `<name>`;
    // work only in a folder that is on the branch `<name>`. A detached HEAD fails `symbolic-ref`.
    const checked = await run($, ["git", "symbolic-ref", "--short", "HEAD"], path);
    if (!checked.ok || checked.stdout.trim() !== e.name) return next(e);
    if (start) {
      const entry: Start = { name: e.name, commit: start };
      try {
        await $.store.set(startKey(await resolved($, path)), entry);
      } catch {
        // Not remembered, the copy is released as any other: kept while `wt` counts it ahead.
      }
    }
    return { path, vcs: "git", branch: e.name };
  });

  // Claude's own list first: it holds the primary checkout and the worktrees with no branch, which
  // `wt list` has no row for, and EnterWorktree refuses a path that is not listed. `wt`'s open
  // copies are added where that list lacks them.
  on("vcs.list", async ($, e, next) => {
    const theirs = await next(e);
    const repos = await wtList($, [], e.path);
    if (!repos) return theirs;
    const listed = new Set(theirs.map((copy) => copy.path));
    const ours = repos.flatMap((repo) =>
      repo.worktrees.flatMap((r) =>
        r.open && r.path && r.branch && !listed.has(r.path)
          ? [{ path: r.path, vcs: "git", branch: r.branch }]
          : [],
      ),
    );
    return [...theirs, ...ours];
  });

  on("vcs.status", async ($, e, next) => {
    const { name } = e;
    if (e.vcs !== "git" || !name || !isPlainName(name)) return next(e);
    return (await status($, { ...e, name })) ?? next(e);
  });

  on("vcs.release", async ($, e, next) => {
    if (e.vcs !== "git" || !isPlainName(e.name)) return next(e);
    return (await release($, e)) ?? next(e);
  });
};
