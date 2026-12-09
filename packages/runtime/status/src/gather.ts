/**
 * Asking git and `gh` for the checkout's state: the one gatherer the footer's two halves and open
 * share. Pure: a host hands in `run`, which starts a program and answers with how it ended, and the
 * files under `.git` as it can read them. The arguments, the timeouts and what each answer means
 * are here, so a spec with a fake `run` is the whole test.
 *
 * `run` answers `undefined` when the program could not be started or ran out of time. That is not
 * an answer: git is then reported apart from a folder that is no repository, and `gh` leaves the
 * last pull request in place.
 */
import {
  detectOperation,
  parsePrView,
  parseStatus,
  type GitFiles,
  type GitState,
  type PrRef,
} from "./git.ts";

/** How long git may take, and `gh`, which asks the network. */
export const GIT_TIMEOUT_MS = 3000;
export const GH_TIMEOUT_MS = 5000;

/** A program run to its end. */
export type Ran = { exitCode: number; stdout: string; stderr: string };

/** Starts a program in `cwd` when one is given; nothing when it could not start or ran out of time. */
export type Run = (
  argv: string[],
  options: { cwd?: string; timeoutMs: number },
) => Promise<Ran | undefined>;

/** The files under `.git`, as a host that can only read them asynchronously reaches them. */
export type GitFilesAsync = {
  exists(path: string): Promise<boolean>;
  /** The file's text, or empty when it cannot be read. */
  read(path: string): Promise<string>;
};

/** What git said of a folder. */
export type GitReading =
  /**
   * A repository. `gitDir` is its git directory when it was needed (for the operation): hand it
   * back on the next reading to spare asking git again.
   */
  | { kind: "repo"; state: GitState; gitDir?: string }
  /** Git itself said the folder is no repository: `rev-parse --git-dir` ran and exited non-zero. */
  | { kind: "none" }
  /**
   * Git did not say: it could not be started or ran out of time, or it failed in a folder it does
   * not say is no repository (a repository it cannot read, mid-gc, owned by another), or it
   * printed nothing. The last state stands.
   */
  | { kind: "silent" };

const MARKERS = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD"];

/** The operation under `gitDir`: the files `detectOperation` looks at, read first. */
async function operationIn(files: GitFilesAsync, gitDir: string) {
  const safe = async <T>(read: () => Promise<T>, fallback: T) => {
    try {
      return await read();
    } catch {
      return fallback;
    }
  };
  const present = new Set<string>();
  const text = new Map<string, string>();
  const has = async (name: string) => {
    const path = `${gitDir}/${name}`;
    if (await safe(() => files.exists(path), false)) present.add(path);
    return present.has(path);
  };
  const load = async (name: string) => {
    const path = `${gitDir}/${name}`;
    text.set(path, await safe(() => files.read(path), ""));
  };
  const found = await Promise.all(MARKERS.map(has));
  const [merging, applying] = found;
  await Promise.all([
    merging ? Promise.all([load("rebase-merge/msgnum"), load("rebase-merge/end")]) : undefined,
    applying
      ? Promise.all([
          has("rebase-apply/applying"),
          load("rebase-apply/next"),
          load("rebase-apply/last"),
        ])
      : undefined,
    found.some(Boolean) ? undefined : load("sequencer/todo"),
  ]);
  const read: GitFiles = {
    exists: (path) => present.has(path),
    read: (path) => text.get(path) ?? "",
  };
  return detectOperation(read, gitDir);
}

/**
 * The checkout's git state in `cwd`. With `files`, a rebase, merge or cherry-pick in progress is
 * the state's `operation`; without, there is none. `untracked: false` leaves untracked files out of
 * the count, which costs a big tree less. `gitDir` is the last reading's git directory: with it,
 * git is not asked for it again.
 *
 * A failing `status` is "no repository" only when `rev-parse --git-dir` also fails; the answer
 * never rests on git's words, which are translated.
 */
export async function gatherGit(
  run: Run,
  cwd: string,
  options: { files?: GitFilesAsync; untracked?: boolean; gitDir?: string } = {},
): Promise<GitReading> {
  // `--no-optional-locks`: a poll that refreshes the index would fight a commit for its lock.
  const git = (...args: string[]) =>
    run(["git", "--no-optional-locks", "-C", cwd, ...args], { timeoutMs: GIT_TIMEOUT_MS });
  const gitDirOf = (...flags: string[]) => git("rev-parse", ...flags, "--git-dir");
  const status = await git(
    "status",
    "--porcelain=v2",
    "--branch",
    ...(options.untracked === false ? ["--untracked-files=no"] : []),
  );
  if (!status) return { kind: "silent" };
  if (status.exitCode !== 0) {
    const probe = await gitDirOf();
    return probe && probe.exitCode !== 0 ? { kind: "none" } : { kind: "silent" };
  }
  // A repository's `--branch` header is never empty.
  if (!status.stdout.trim()) return { kind: "silent" };
  if (!options.files) return { kind: "repo", state: parseStatus(status.stdout) };
  let gitDir = options.gitDir;
  if (!gitDir) {
    const dir = await gitDirOf("--path-format=absolute");
    gitDir = dir?.exitCode === 0 ? dir.stdout.trim() : "";
    // Without the directory the operation is unknown, and a state without it would be wrong.
    if (!gitDir) return { kind: "silent" };
  }
  const operation = await operationIn(options.files, gitDir);
  return { kind: "repo", state: parseStatus(status.stdout, operation), gitDir };
}

/**
 * What a lookup knows, and what it was made for. A caller keeps the last one and hands it back, so
 * a lookup is made only when something that changes the answer has moved.
 */
export type PrLookup = {
  /** The branch the answer is for; null on a detached HEAD. */
  branch: string | null;
  /** The upstream it was made against: a first push, or a changed upstream, is a reason to ask. */
  upstreamRef: string | undefined;
  /** The pull request: null for none, or when the answer could not be had for a new branch. */
  pr: PrRef | null;
  /**
   * `answered`: gh said. `silent`: `run` answered nothing (gh is not installed, or it was too
   * slow). `failed`: gh ran and could not say (offline, not signed in, output that is no pull
   * request). The last two leave the last pull request of the same branch as it was.
   */
  status: "answered" | "silent" | "failed";
};

/** What a lookup is made for: the branch, and the upstream it is made against. */
const prKey = (state: GitState) => ({
  branch: state.detached ? null : state.branch,
  upstreamRef: state.upstreamRef ?? (state.upstream ? "" : undefined),
});

/**
 * Whether `lookup` is still for the checkout's `current` state: the same branch and upstream, and
 * the folder still a repository (`current` is null or undefined when it is not). An answer that
 * comes back after the branch moved is dropped, not shown and not remembered.
 */
export function lookupIsCurrent(lookup: PrLookup, current: GitState | null | undefined): boolean {
  if (!current) return false;
  const key = prKey(current);
  return lookup.branch === key.branch && lookup.upstreamRef === key.upstreamRef;
}

/** The two answers `gh pr view` gives for a branch that has no pull request: they are answers. */
const NO_PR = /no pull requests found|no git remotes found/;

/**
 * The branch's pull request. A branch with no upstream has none and gh is not asked. With
 * `previous`, nothing is asked again for the same branch and upstream unless `force` (a `gh pr`
 * command or a push ran); a new branch drops the old one's pull request, a changed upstream does
 * not.
 */
export async function lookupPr(
  run: Run,
  cwd: string,
  state: GitState,
  previous?: PrLookup,
  options: { force?: boolean } = {},
): Promise<PrLookup> {
  const { branch, upstreamRef } = prKey(state);
  const base = { branch, upstreamRef };
  // A branch that was never pushed has no pull request yet, and that is an answer.
  if (!branch || !state.upstream) return { ...base, pr: null, status: "answered" };
  const same = previous?.branch === branch;
  if (previous && same && previous.upstreamRef === upstreamRef && !options.force) return previous;
  const kept = same ? (previous?.pr ?? null) : null;
  const ran = await run(["gh", "pr", "view", "--json", "url,number,state,isDraft"], {
    cwd,
    timeoutMs: GH_TIMEOUT_MS,
  });
  if (!ran) return { ...base, pr: kept, status: "silent" };
  if (ran.exitCode !== 0)
    return NO_PR.test(ran.stderr)
      ? { ...base, pr: null, status: "answered" }
      : { ...base, pr: kept, status: "failed" };
  const pr = parsePrView(ran.stdout);
  return pr ? { ...base, pr, status: "answered" } : { ...base, pr: kept, status: "failed" };
}
