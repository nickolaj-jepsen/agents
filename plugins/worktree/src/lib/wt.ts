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
