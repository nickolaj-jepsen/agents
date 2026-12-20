/**
 * What both halves do to open a worktree with `wt new`, over a `run` each hands in: run it, read
 * the folder it printed, and check that folder holds the branch asked for. `wt new <name>` also
 * prints a registered worktree whose folder is merely called `<name>` (its HEAD moved to another
 * branch, or none), so a half works only in a folder on the branch `<name>`.
 */

/** Runs a program with an argv and no shell; undefined where it could not run or ran out of time. */
export type Run = (
  argv: string[],
  init?: { cwd?: string; timeoutMs?: number },
) => Promise<{ exitCode: number; stdout: string; stderr: string } | undefined>;

/** How long `wt new` may take: it may fetch origin and copy `.worktreeinclude` paths. */
export const WT_TIMEOUT = 120_000;

/** The folder `wt new` printed: its last line on stdout (its progress goes to stderr), absolute. */
export const printedPath = (stdout: string) => {
  const path = stdout.trim().split("\n").at(-1)?.trim();
  return path && path.startsWith("/") ? path : undefined;
};

/** Why a name or base that starts with `-` can't go to `wt` (it would be read as an option), if it does. */
export function leadingDash(name: string, base?: string): string | undefined {
  for (const [what, value] of [
    ["name", name],
    ["base", base],
  ] as const)
    if (value?.startsWith("-")) return `The worktree ${what} can't start with "-": ${value}`;
  return undefined;
}

/**
 * The answer of `newWorktree`: the folder on the branch asked for; a folder that holds another
 * branch (`branch`) or none (detached); or `wt` failing, with what it said on stderr and its exit
 * code (none when it could not run or ran out of time).
 */
export type Opened =
  | { path: string }
  | { mismatch: { path: string; branch: string | undefined } }
  | { failed: { stderr: string; exitCode?: number } };

/**
 * Opens the worktree `name` with `wt new <name> [base]` in `cwd`, then reads the branch the printed
 * folder holds. The branch is compared with `name` as asked: `wt new feat/x` makes the folder
 * `feat-x` on branch `feat/x`, which matches.
 */
export async function newWorktree(
  run: Run,
  { name, base, cwd }: { name: string; base?: string; cwd?: string },
): Promise<Opened> {
  const init = (at?: string) => ({ ...(at ? { cwd: at } : {}), timeoutMs: WT_TIMEOUT });
  const made = await run(["wt", "new", name, ...(base ? [base] : [])], init(cwd));
  if (!made) return { failed: { stderr: "" } };
  if (made.exitCode !== 0)
    return { failed: { stderr: made.stderr.trim(), exitCode: made.exitCode } };
  const path = printedPath(made.stdout);
  if (!path)
    return {
      failed: { stderr: `wt printed no absolute path: ${made.stdout.trim() || "(nothing)"}` },
    };
  // A detached HEAD fails `symbolic-ref`.
  const head = await run(["git", "symbolic-ref", "--short", "HEAD"], init(path));
  const branch = head?.exitCode === 0 ? head.stdout.trim() : undefined;
  return branch === name ? { path } : { mismatch: { path, branch: branch || undefined } };
}

/** A worktree row of `wt list --json`, the fields the hooks read; a value git could not answer is null. */
export type Row = {
  name: string;
  branch: string | null;
  path: string | null;
  open: boolean;
  ahead: number | null;
  landed: boolean | null;
  dirty: boolean | null;
  wip: boolean | null;
};
export type Repo = { main: string; worktrees: Row[] };

/**
 * The repositories `wt list --json` printed, or undefined for output that is not that. A
 * repository `wt` could not find (a `.wt-repo` naming one that was deleted) has no `main` and is
 * left out.
 */
export function parseList(stdout: string): Repo[] | undefined {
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

/** Nothing a release could lose: no uncommitted change, no wip commit, no commit outside the default branch. */
export const holdsNothing = (r: Row) =>
  r.dirty === false && r.wip === false && (r.ahead === 0 || r.landed === true);

export type ChangeState = "untracked" | "conflict" | "deleted" | "added" | "modified";

/**
 * `git status --porcelain -z` as changes. A record is `XY path`, and a rename or a copy is
 * followed by the name it came from: a rename is that name deleted and the new one added.
 */
export function parseChanges(stdout: string): { path: string; state: ChangeState }[] {
  const changes: { path: string; state: ChangeState }[] = [];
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
