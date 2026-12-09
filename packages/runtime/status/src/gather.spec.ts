import { describe, expect, test } from "vitest";
import {
  GH_TIMEOUT_MS,
  GIT_TIMEOUT_MS,
  gatherGit,
  lookupIsCurrent,
  lookupPr,
  type GitFilesAsync,
  type PrLookup,
  type Ran,
  type Run,
} from "./gather.ts";
import { parseStatus } from "./git.ts";

const CWD = "/repo";
const PR =
  '{"url":"https://github.com/me/repo/pull/12","number":12,"state":"OPEN","isDraft":false}';
const STATUS = "# branch.oid abc1234def\n# branch.head feat/x\n# branch.upstream origin/feat/x\n";

const ok = (stdout: string): Ran => ({ exitCode: 0, stdout, stderr: "" });
const fail = (stderr = "", exitCode = 1): Ran => ({ exitCode, stdout: "", stderr });

/** A `run` that answers from `answer` by program and remembers every call. */
const fake = (answer: (argv: string[]) => Ran | undefined) => {
  const calls: { argv: string[]; cwd?: string; timeoutMs: number }[] = [];
  const run: Run = async (argv, options) => {
    calls.push({ argv, ...options });
    return answer(argv);
  };
  return { run, calls };
};

/** The files under `.git` as a map: a path is there when it has a text. */
const GIT_DIR = [
  "git",
  "--no-optional-locks",
  "-C",
  CWD,
  "rev-parse",
  "--path-format=absolute",
  "--git-dir",
];
const GIT_DIR_PROBE = ["git", "--no-optional-locks", "-C", CWD, "rev-parse", "--git-dir"];
const STATUS_ARGV = [
  "git",
  "--no-optional-locks",
  "-C",
  CWD,
  "status",
  "--porcelain=v2",
  "--branch",
];
const isGitDir = (argv: string[]) => argv.includes("rev-parse");

/** The files under `.git` as a map: a path is there when it has a text. */
const files = (map: Record<string, string>): GitFilesAsync => ({
  exists: async (path) => path in map,
  read: async (path) => map[path] ?? "",
});

describe("gatherGit", () => {
  test("asks git with --no-optional-locks, so a poll does not fight a commit for the index", async () => {
    const { run, calls } = fake(() => ok(STATUS));
    const reading = await gatherGit(run, CWD);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.argv).toEqual([
      "git",
      "--no-optional-locks",
      "-C",
      CWD,
      "status",
      "--porcelain=v2",
      "--branch",
    ]);
    expect(reading).toEqual({ kind: "repo", state: parseStatus(STATUS) });
  });

  test("leaves untracked files out when asked", async () => {
    const { run, calls } = fake(() => ok(STATUS));
    await gatherGit(run, CWD, { untracked: false });
    expect(calls[0]!.argv.at(-1)).toBe("--untracked-files=no");
  });

  test("a rebase in progress is the state's operation, with its step", async () => {
    const { run, calls } = fake((argv) => (isGitDir(argv) ? ok("/repo/.git\n") : ok(STATUS)));
    const reading = await gatherGit(run, CWD, {
      files: files({
        "/repo/.git/rebase-merge": "",
        "/repo/.git/rebase-merge/msgnum": "2\n",
        "/repo/.git/rebase-merge/end": "5\n",
      }),
    });
    expect(calls.map((c) => c.argv)).toEqual([STATUS_ARGV, GIT_DIR]);
    expect(reading.kind === "repo" && reading.state.operation).toBe("rebase 2/5");
    expect(reading.kind === "repo" && reading.gitDir).toBe("/repo/.git");
  });

  test("a merge in progress, and none when the files say nothing", async () => {
    const { run } = fake((argv) => (isGitDir(argv) ? ok("/repo/.git\n") : ok(STATUS)));
    const merging = await gatherGit(run, CWD, { files: files({ "/repo/.git/MERGE_HEAD": "x" }) });
    expect(merging.kind === "repo" && merging.state.operation).toBe("merge");
    const quiet = await gatherGit(run, CWD, { files: files({}) });
    expect(quiet.kind === "repo" && quiet.state.operation).toBeUndefined();
  });

  test("a known git dir is not asked for again", async () => {
    const { run, calls } = fake(() => ok(STATUS));
    const reading = await gatherGit(run, CWD, {
      files: files({ "/repo/.git/MERGE_HEAD": "x" }),
      gitDir: "/repo/.git",
    });
    expect(calls.map((c) => c.argv)).toEqual([STATUS_ARGV]);
    expect(reading).toMatchObject({ kind: "repo", gitDir: "/repo/.git" });
    expect(reading.kind === "repo" && reading.state.operation).toBe("merge");
  });

  test("git runs under its time limit", async () => {
    const { run, calls } = fake(() => ok(STATUS));
    await gatherGit(run, CWD);
    expect(calls[0]!.timeoutMs).toBe(GIT_TIMEOUT_MS);
  });

  test("a status that fails where git says there is no repository is none", async () => {
    const { run, calls } = fake(() => fail("fatal: not a git repository", 128));
    expect(await gatherGit(run, CWD)).toEqual({ kind: "none" });
    expect(calls.map((c) => c.argv)).toEqual([STATUS_ARGV, GIT_DIR_PROBE]);
  });

  test("a status that fails inside a repository is silent, whatever it says", async () => {
    const { run } = fake((argv) =>
      isGitDir(argv) ? ok(".git\n") : fail("fatal: detected dubious ownership", 128),
    );
    expect(await gatherGit(run, CWD)).toEqual({ kind: "silent" });
  });

  test("a status that fails where git then does not answer is silent", async () => {
    const { run } = fake((argv) => (isGitDir(argv) ? undefined : fail("", 128)));
    expect(await gatherGit(run, CWD)).toEqual({ kind: "silent" });
  });

  test("a status that exits 0 with nothing is silent", async () => {
    const { run, calls } = fake(() => ok("  \n"));
    expect(await gatherGit(run, CWD)).toEqual({ kind: "silent" });
    expect(calls).toHaveLength(1);
  });

  test("a git dir that cannot be had leaves the reading silent, not a state without its operation", async () => {
    const none = fake((argv) => (isGitDir(argv) ? undefined : ok(STATUS)));
    expect(await gatherGit(none.run, CWD, { files: files({}) })).toEqual({ kind: "silent" });
    const failing = fake((argv) => (isGitDir(argv) ? fail("", 128) : ok(STATUS)));
    expect(await gatherGit(failing.run, CWD, { files: files({}) })).toEqual({ kind: "silent" });
  });

  test("a git that answered nothing is not a folder that is no repository", async () => {
    const { run, calls } = fake(() => undefined);
    expect(await gatherGit(run, CWD)).toEqual({ kind: "silent" });
    expect(calls).toHaveLength(1);
  });
});

const state = (extra = "") => parseStatus(STATUS + extra);
const answered = (pr: PrLookup["pr"]): PrLookup => ({
  branch: "feat/x",
  upstreamRef: "origin/feat/x",
  pr,
  status: "answered",
});
const PRREF = { url: "https://github.com/me/repo/pull/12", number: 12, state: "open" } as const;

describe("lookupPr", () => {
  test("asks gh in the folder and reads the pull request", async () => {
    const { run, calls } = fake(() => ok(PR));
    const found = await lookupPr(run, CWD, state());
    expect(found).toEqual(answered(PRREF));
    expect(calls[0]).toMatchObject({
      argv: ["gh", "pr", "view", "--json", "url,number,state,isDraft"],
      cwd: CWD,
      timeoutMs: GH_TIMEOUT_MS,
    });
  });

  test("a gh that is not there keeps the last answer and says it was silent", async () => {
    const { run } = fake(() => undefined);
    const found = await lookupPr(run, CWD, state(), answered(PRREF), { force: true });
    expect(found).toMatchObject({ pr: PRREF, status: "silent" });
  });

  test("a gh that exits non-zero keeps the last answer", async () => {
    const { run } = fake(() => fail("HTTP 401: Bad credentials"));
    const found = await lookupPr(run, CWD, state(), answered(PRREF), { force: true });
    expect(found).toMatchObject({ pr: PRREF, status: "failed" });
  });

  test("a failing gh on another branch does not carry the old branch's pull request", async () => {
    const { run } = fake(() => fail("HTTP 502"));
    const other = parseStatus(
      "# branch.oid a\n# branch.head other\n# branch.upstream origin/other\n",
    );
    const found = await lookupPr(run, CWD, other, answered(PRREF));
    expect(found).toMatchObject({ branch: "other", pr: null, status: "failed" });
  });

  test("no pull requests found is an answer: none", async () => {
    const { run } = fake(() => fail("no pull requests found for branch"));
    const found = await lookupPr(run, CWD, state(), answered(PRREF), { force: true });
    expect(found).toEqual(answered(null));
    const noRemotes = fake(() => fail("no git remotes found"));
    expect((await lookupPr(noRemotes.run, CWD, state())).pr).toBeNull();
  });

  test("output that is not a pull request is not an answer", async () => {
    const { run } = fake(() => ok("not json"));
    expect(await lookupPr(run, CWD, state())).toMatchObject({ pr: null, status: "failed" });
  });

  test("a branch with no upstream has none, and gh is not asked", async () => {
    const { run, calls } = fake(() => ok(PR));
    const found = await lookupPr(run, CWD, parseStatus("# branch.oid a\n# branch.head x\n"));
    expect(found).toMatchObject({ pr: null, status: "answered" });
    expect(calls).toEqual([]);
  });

  test("the same branch and upstream are not asked again, unless forced", async () => {
    const { run, calls } = fake(() => ok(PR));
    const previous = answered(PRREF);
    expect(await lookupPr(run, CWD, state(), previous)).toBe(previous);
    expect(calls).toEqual([]);
    await lookupPr(run, CWD, state(), previous, { force: true });
    expect(calls).toHaveLength(1);
  });

  test("a changed upstream is looked up again", async () => {
    const { run, calls } = fake(() => ok(PR));
    const moved = parseStatus(
      "# branch.oid a\n# branch.head feat/x\n# branch.upstream fork/feat/x\n",
    );
    const found = await lookupPr(run, CWD, moved, answered(null));
    expect(calls).toHaveLength(1);
    expect(found).toMatchObject({ upstreamRef: "fork/feat/x", pr: PRREF });
  });

  test("a changed upstream keeps the old pull request until the new answer, and when it fails", async () => {
    const moved = parseStatus(
      "# branch.oid a\n# branch.head feat/x\n# branch.upstream fork/feat/x\n",
    );
    const failing = fake(() => fail("HTTP 502"));
    expect(await lookupPr(failing.run, CWD, moved, answered(PRREF))).toMatchObject({
      upstreamRef: "fork/feat/x",
      pr: PRREF,
      status: "failed",
    });
    const none = fake(() => fail("no pull requests found for branch"));
    expect(await lookupPr(none.run, CWD, moved, answered(PRREF))).toMatchObject({
      pr: null,
      status: "answered",
    });
  });
});

describe("lookupIsCurrent", () => {
  const other = parseStatus(
    "# branch.oid a\n# branch.head other\n# branch.upstream origin/other\n",
  );
  test("an answer is current for the branch and upstream it was made for", () => {
    expect(lookupIsCurrent(answered(PRREF), state())).toBe(true);
  });
  test("not for another branch, another upstream, a detached HEAD or no repository", () => {
    expect(lookupIsCurrent(answered(PRREF), other)).toBe(false);
    const moved = parseStatus(
      "# branch.oid a\n# branch.head feat/x\n# branch.upstream fork/feat/x\n",
    );
    expect(lookupIsCurrent(answered(PRREF), moved)).toBe(false);
    expect(
      lookupIsCurrent(answered(PRREF), parseStatus("# branch.oid a\n# branch.head (detached)\n")),
    ).toBe(false);
    expect(lookupIsCurrent(answered(PRREF), null)).toBe(false);
    expect(lookupIsCurrent(answered(PRREF), undefined)).toBe(false);
  });
});
