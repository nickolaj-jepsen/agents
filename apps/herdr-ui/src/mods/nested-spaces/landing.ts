// Whether a checkout's branch is in the repo's local default branch yet, and if not how many of
// its commits are. It needs no app to run: `git(args)` answers { code, stdout } in the checkout.

// What the branch's own log calls an entry that made a commit, as `wt clean` reads it.
const COMMITTED = /^(commit|cherry-pick|revert|am:)/m;
// How long a comparison git failed at waits before it is tried again on the same commits.
const RETRY = 300000;

export interface GitRunResult {
  code: number;
  stdout: string;
  stderr?: string;
}

export type GitRunner = (args: string[]) => Promise<GitRunResult>;

export interface BranchTips {
  branch: string;
  into: string;
  tip: string;
  tree: string;
  base: string;
  ref: string;
}

export interface LandingCount {
  done: number;
  total: number;
}

export interface Landing {
  key: string;
  branch: string;
  into: string;
  count: LandingCount | null;
  failedAt: number | null;
}

export interface LandingChipData {
  text: string;
  whole: boolean;
  tip: string;
}

// The checked-out branch and the default one, as `wt` picks it: the branch origin/HEAD names,
// else main, else master. null on the default branch itself, a detached HEAD or an unborn branch.
export function tipsOf(stdout: string): BranchTips | null {
  const refs = stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", tree = "", ref = "", symref] = line.slice(2).split(" ");
      return { here: line[0] === "*", sha, tree, ref, symref };
    });
  const own = refs.find((r) => r.here);
  const named = refs
    .find((r) => r.ref === "refs/remotes/origin/HEAD")
    ?.symref?.replace("refs/remotes/origin/", "refs/heads/");
  const into = (named ? [named] : ["refs/heads/main", "refs/heads/master"])
    .map((name) => refs.find((r) => r.ref === name))
    .find(Boolean);
  if (!own || !into || own === into) return null;
  const short = (ref: string) => ref.slice("refs/heads/".length);
  return {
    branch: short(own.ref),
    into: short(into.ref),
    tip: own.sha,
    tree: own.tree,
    base: into.sha,
    ref: own.ref,
  };
}

// { done, total } of the branch's commits, done === total once all of it is in; null when there
// is nothing to say. Counted by change, so a rebased or cherry-picked commit is in too.
async function compare(
  git: GitRunner,
  { tip, tree, base, ref }: BranchTips,
): Promise<LandingCount | null> {
  const ask = async (...args: string[]): Promise<string> => {
    const r = await git(args);
    if (r.code !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
    return r.stdout;
  };
  const [merges, cherry] = await Promise.all([
    ask("rev-list", "--merges", "--max-count=1", `${base}..${tip}`, "--"),
    ask("cherry", base, tip),
  ]);
  const marks = cherry.split("\n").filter(Boolean);
  const total = marks.length;
  const done = marks.filter((line) => line.startsWith("-")).length;
  // `git cherry` leaves merges out, and one can hold changes of its own.
  const merged = Boolean(merges.trim());
  if (!merged && !total) {
    // A branch made a moment ago is in the default one as well: only one that was worked on counts.
    const log = await ask("reflog", "show", "--format=%gs", ref, "--");
    return COMMITTED.test(log) ? { done: 0, total: 0 } : null;
  }
  if (!merged && done === total) return { done, total };
  // Commits regrouped on their way in match no change of the branch, but end at the same files.
  const trees = await ask("log", "--format=%T", `${tip}..${base}`, "--");
  if (trees.split("\n").includes(tree)) return { done: total, total };
  return done > 0 && done < total ? { done, total } : null;
}

// A checkout's landing: { key, branch, into, count, failedAt }, `count` as `compare` gives it.
// `previous` is handed back while neither branch has moved. null: no branch to compare.
export async function landingOf(
  git: GitRunner,
  previous?: Landing | null,
  now = Date.now(),
): Promise<Landing | null> {
  const refs = await git([
    "for-each-ref",
    "--format=%(HEAD) %(objectname) %(tree) %(refname) %(symref)",
    "refs/heads",
    "refs/remotes/origin/HEAD",
  ]);
  if (refs.code !== 0) return previous ?? null;
  const tips = tipsOf(refs.stdout);
  if (!tips) return null;
  const { branch, into } = tips;
  const key = [branch, tips.tip, into, tips.base].join(" ");
  if (previous?.key === key && !(previous.failedAt && now - previous.failedAt > RETRY))
    return previous;
  try {
    return { key, branch, into, count: await compare(git, tips), failedAt: null };
  } catch {
    return { key, branch, into, count: null, failedAt: now };
  }
}

// What the chip says of a landing, for a checkout whose git is `g`; null: no chip. `whole` is
// that nothing of the checkout is left to land.
export function landingChip(
  landing: Pick<Landing, "branch" | "into" | "count"> | null | undefined,
  g: { branch?: string; dirty?: boolean | null } | null | undefined,
): LandingChipData | null {
  // The branch was switched since: the next look answers for the new one.
  if (!landing?.count || !g || landing.branch !== g.branch) return null;
  const { done, total } = landing.count;
  const all = done === total;
  const left = total - done;
  const tip = all
    ? `All of its commits are in ${landing.into}`
    : `${done} of its ${total} commits ${done === 1 ? "is" : "are"} in ${landing.into}, ${left} ${left === 1 ? "is" : "are"} not`;
  return {
    text: all ? "landed" : `${done}/${total} landed`,
    whole: all && g.dirty === false,
    tip: g.dirty ? `${tip}\nIts uncommitted changes are not` : tip,
  };
}
