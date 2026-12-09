import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import {
  branchPart,
  detectOperation,
  parseChecks,
  parsePrView,
  parseStatus,
  pushedCommit,
} from "./git.ts";

const CLEAN = `# branch.oid 1a2b3c4d5e6f7a8b
# branch.head feature/frame-extract
# branch.upstream origin/feature/frame-extract
# branch.ab +2 -1
`;

describe("git status as the footer reads it", () => {
  it("reads a clean branch, its upstream and how far it is from it", () => {
    expect(parseStatus(CLEAN)).toMatchObject({
      branch: "feature/frame-extract",
      detached: false,
      oid: "1a2b3c4d5e6f7a8b",
      upstream: true,
      ahead: 2,
      behind: 1,
      staged: 0,
      unstaged: 0,
      untracked: 0,
      conflicts: 0,
    });
  });

  it("keeps the upstream's name, and none without an upstream", () => {
    expect(parseStatus(CLEAN).upstreamRef).toBe("origin/feature/frame-extract");
    expect(parseStatus("# branch.head wip\n").upstreamRef).toBeUndefined();
  });

  it("reads the upstream's commit as the branch's own only once git counted nothing ahead of it", () => {
    const status = (...lines: string[]) =>
      parseStatus(["# branch.oid 1a2b3c4d", "# branch.head feature/x", ...lines, ""].join("\n"));
    const upstream = "# branch.upstream origin/feature/x";
    expect(pushedCommit(status(upstream, "# branch.ab +0 -0"))).toBe("1a2b3c4d");
    expect(pushedCommit(status(upstream, "# branch.ab +0 -3"))).toBe("1a2b3c4d");
    expect(pushedCommit(status(upstream, "# branch.ab +1 -0"))).toBeNull();
    expect(pushedCommit(status())).toBeNull();
    // The upstream is named and gone (a merged pull request, then `git fetch --prune`): git counts
    // nothing, and a commit made there is not a push.
    const gone = status(upstream);
    expect(gone).toMatchObject({ upstream: true, compared: false, ahead: 0 });
    expect(pushedCommit(gone)).toBeNull();
  });

  it("reads a detached HEAD as its commit", () => {
    const state = parseStatus("# branch.oid 1a2b3c4\n# branch.head (detached)\n");
    expect(state).toMatchObject({ detached: true, branch: null, oid: "1a2b3c4" });
    expect(branchPart(state, null, "full", "cwd")?.text).toBe("\uf417 1a2b3c4");
  });

  it("counts each kind of change, and a conflict in its own column", () => {
    const state = parseStatus(
      `${CLEAN}1 M. N... 100644 100644 100644 1a2b3c4 1a2b3c4 staged.ts\n` +
        "1 .M N... 100644 100644 100644 1a2b3c4 1a2b3c4 worktree.ts\n" +
        "u UU N... 100644 100644 100644 100644 1a2b3c4 1a2b3c4 1a2b3c4 both.ts\n" +
        "? new.ts\n? other/\n",
    );
    expect(state).toMatchObject({ staged: 1, unstaged: 1, conflicts: 1, untracked: 2 });
  });

  it("draws the branch's marks, attached where git's own glyphs are", () => {
    const state = parseStatus(`${CLEAN}1 .M N... 100644 100644 100644 1a2b3c4 1a2b3c4 a.ts\n? b\n`);
    const full = branchPart(state, null, "full", "cwd");
    expect(full?.text).toBe("\uf418 feature/frame-extract* ? ⇡2⇣1");
    // Collapsed, the block keeps its marks and gives up only the name.
    expect(branchPart(state, null, "glyph", "cwd")?.text).toBe("\uf418* ? ⇡2⇣1");
    expect(branchPart(state, null, "none", "cwd")).toBeNull();
  });

  it("keeps the name out of the block when it only repeats the folder", () => {
    // A worktree's folder is named after its branch, so the name would say nothing new.
    const state = parseStatus(CLEAN.replace("feature/frame-extract", "orders"));
    expect(branchPart(state, null, "full", "orders")?.text).toBe("\uf418 ⇡2⇣1");
  });

  it("draws a pull request's glyph in the state it is in", () => {
    const state = parseStatus(CLEAN);
    const pr = { url: "https://example.invalid/pr/7", number: 7, state: "draft" as const };
    expect(branchPart(state, pr, "full", "cwd")?.text).toBe(
      "\uf418 feature/frame-extract \uf4dd ⇡2⇣1",
    );
  });

  it("has nothing to draw outside a repository", () => {
    expect(branchPart(null, null, "full", "cwd")).toBeNull();
  });
});

/** A bare `.git`, as a host would read it: the files a spec says are there, and their folders. */
const files = (entries: Record<string, string>) => ({
  exists: (path: string) =>
    path in entries || Object.keys(entries).some((entry) => entry.startsWith(`${path}/`)),
  read: (path: string) => entries[path] ?? "",
});

describe("a branch whose name carries control characters", () => {
  it("is drawn as text, and still compared with the folder as the name git reports", () => {
    // Git accepts a C1 control in a refname (it refuses ASCII controls only), and a terminal can
    // read one as the start of a sequence: the row must not pass it on.
    const odd = parseStatus(CLEAN.replace("feature/frame-extract", "feat\u009bwide\u0085narrow"));
    const part = branchPart(odd, null, "full", "checkout");
    expect(part?.text).toBe("\uf418 feat wide narrow ⇡2⇣1");
    expect(part?.text).not.toMatch(/[\u007f-\u009f]/);
    // The name it compares with the folder is git's own, so a folder called like the branch still
    // leaves the name out — the cleaning is for what the row shows.
    expect(branchPart(odd, null, "full", "feat\u009bwide\u0085narrow")?.text).toBe("\uf418 ⇡2⇣1");
  });

  it("takes no more cells for a control character than for the space it became", () => {
    const odd = parseStatus(CLEAN.replace("feature/frame-extract", "a\u0085b\u009bc"));
    const part = branchPart(odd, null, "full", "checkout");
    expect(part?.text).toBe("\uf418 a b c ⇡2⇣1");
    // The glyph, three one-cell names and the arrows, and no cell for the two C1 controls.
    expect(cellWidth(part?.text ?? "")).toBe(12);
  });
});

describe("the operation a repository is in the middle of", () => {
  it("reads a rebase's step, an am, a merge and a cherry-pick", () => {
    expect(
      detectOperation(
        files({ "/g/rebase-merge/msgnum": "2\n", "/g/rebase-merge/end": "5\n" }),
        "/g",
      ),
    ).toBe("rebase 2/5");
    expect(detectOperation(files({ "/g/rebase-apply/applying": "" }), "/g")).toBe("am");
    expect(
      detectOperation(files({ "/g/rebase-apply/next": "1", "/g/rebase-apply/last": "3" }), "/g"),
    ).toBe("rebase 1/3");
    expect(detectOperation(files({ "/g/MERGE_HEAD": "1a2b3c4" }), "/g")).toBe("merge");
    expect(detectOperation(files({ "/g/CHERRY_PICK_HEAD": "1a2b3c4" }), "/g")).toBe("cherry-pick");
    expect(detectOperation(files({ "/g/REVERT_HEAD": "1a2b3c4" }), "/g")).toBe("revert");
  });

  it("names what a sequencer's todo says it is about to do", () => {
    expect(
      detectOperation(files({ "/g/sequencer/todo": "# a comment\npick 1a2b3c4 x\n" }), "/g"),
    ).toBe("cherry-pick");
    expect(detectOperation(files({ "/g/sequencer/todo": "revert 1a2b3c4\n" }), "/g")).toBe(
      "revert",
    );
  });

  it("is nothing in a repository that is in the middle of nothing", () => {
    expect(detectOperation(files({}), "/g")).toBeUndefined();
  });
});

/** One `gh pr checks` line: `name<TAB>state<TAB>duration<TAB>url`. */
const check = (
  name: string,
  state: string,
  url = `https://github.com/acme/orders-api/runs/${name}`,
) => `${name}\t${state}\t12s\t${url}\n`;

describe("the pull request's checks, as `gh pr checks` prints them", () => {
  it("counts the checks, those done and those failed, the latest line of each name winning", () => {
    // `--watch` prints the whole table again with nothing between two tables.
    const first = check("build", "pending") + check("lint", "pass") + check("test", "pending");
    const second = check("build", "pass") + check("lint", "pass") + check("test", "fail");
    expect(parseChecks(first)).toEqual({ total: 3, done: 1, failed: 0 });
    expect(parseChecks(first + second)).toEqual({
      total: 3,
      done: 3,
      failed: 1,
      url: "https://github.com/acme/orders-api/runs/test",
    });
  });

  it("counts two checks of one name apart: a piped gh prints a job's bare name", () => {
    // `ci.yml` and `docs.yml` each have a job `build`: the first fails, the second passes.
    const ci = "https://github.com/acme/orders-api/actions/runs/1/job/10";
    const docs = "https://github.com/acme/orders-api/actions/runs/2/job/20";
    const text = check("build", "fail", ci) + check("build", "pass", docs);
    expect(parseChecks(text)).toEqual({ total: 2, done: 2, failed: 1, url: ci });
    // The next table, as far as it is printed, is laid over the last whole one.
    const running = check("build", "pending", ci) + check("build", "pending", docs);
    expect(parseChecks(running + check("build", "fail", ci))).toEqual({
      total: 2,
      done: 1,
      failed: 1,
      url: ci,
    });
    expect(parseChecks(running + text)).toEqual({ total: 2, done: 2, failed: 1, url: ci });
  });

  it("forgets a check that left the table: a job run again has a new address", () => {
    const first = "https://github.com/acme/orders-api/actions/runs/1/job/10";
    const again = "https://github.com/acme/orders-api/actions/runs/1/job/11";
    const lint = check("lint", "pass");
    const failed = lint + check("build", "fail", first);
    const rerun = lint + check("build", "pending", again);
    // Laid over the table before it while it is the newest, then gone with that table.
    expect(parseChecks(failed + rerun)).toMatchObject({ total: 3, failed: 1 });
    expect(parseChecks(failed + rerun + lint + check("build", "pass", again))).toEqual({
      total: 2,
      done: 2,
      failed: 0,
    });
  });

  it("counts a skipped check as passed and a cancelled one as failed", () => {
    expect(parseChecks(check("docs", "skipping") + check("deploy", "cancel"))).toMatchObject({
      total: 2,
      done: 2,
      failed: 1,
    });
  });

  it("skips what is not a check line: an unknown state, no tab, a line cut short", () => {
    const text = `Some checks were not successful\n${check("build", "pass")}lint\tweird\t1s\tx\nbuild\tpen`;
    expect(parseChecks(text)).toEqual({ total: 1, done: 1, failed: 0 });
    expect(parseChecks("")).toEqual({ total: 0, done: 0, failed: 0 });
  });

  it("keeps no terminal sequence or control from a name or an address", () => {
    // Whoever opens the pull request names its checks: a name may carry a sequence that would
    // recolour, move or retitle the terminal, and an address a control between its characters.
    const text =
      check("evil\u001b]0;pwned\u0007\u001b[2J", "fail", "https://x.invalid/\u001b[31mrun\u0085") +
      check("evil", "pass", "https://x.invalid/run");
    const checks = parseChecks(text);
    // The cleaned name and address are the same check as the plain ones, so its later line wins.
    expect(checks).toMatchObject({ total: 1, done: 1, failed: 0 });
    const failed = parseChecks(
      check("a\u001b[31mb", "fail", "https://x.invalid/\u001b[31mrun\u0085/1"),
    );
    expect(failed).toEqual({ total: 1, done: 1, failed: 1, url: "https://x.invalid/run/1" });
    expect(JSON.stringify(failed)).not.toMatch(/\\u00(1b|85)/);
  });

  it("draws the mark at the end of the branch block: running, passed, failed", () => {
    const state = parseStatus(CLEAN);
    const text = (checks: Parameters<typeof branchPart>[4]) =>
      branchPart(state, null, "full", "cwd", checks)?.text;
    expect(text({ total: 3, done: 1, failed: 0 })).toBe(" feature/frame-extract ⇡2⇣1 1/3");
    expect(text({ total: 3, done: 3, failed: 0 })).toBe(" feature/frame-extract ⇡2⇣1 ✓");
    expect(text({ total: 3, done: 3, failed: 2 })).toBe(" feature/frame-extract ⇡2⇣1 ✗2");
    // A failure among the running checks shows at once: the cross and the count, then the progress.
    expect(text({ total: 3, done: 2, failed: 1 })).toBe(" feature/frame-extract ⇡2⇣1 ✗1 2/3");
    // No checks, or none yet: no mark.
    expect(text({ total: 0, done: 0, failed: 0 })).toBe(" feature/frame-extract ⇡2⇣1");
    expect(text(null)).toBe(" feature/frame-extract ⇡2⇣1");
    const roles = branchPart(state, null, "glyph", "cwd", { total: 2, done: 2, failed: 1 })?.spans;
    expect(roles?.at(-1)).toEqual({ text: " ✗1", role: "error" });
    const running = branchPart(
      state,
      null,
      "glyph",
      "cwd",
      { total: 3, done: 2, failed: 1 },
      "checks",
    );
    expect(running?.spans?.slice(-2)).toEqual([
      { text: " ✗1", role: "error", hit: "checks" },
      { text: " 2/3", role: "warning", hit: "checks" },
    ]);
  });
});

describe("parsePrView", () => {
  it("reads gh pr view's document as the pull request, a draft before its state", () => {
    const view = (over: object) =>
      JSON.stringify({ url: "https://github.com/a/b/pull/7", number: 7, state: "OPEN", ...over });
    expect(parsePrView(view({}))).toEqual({
      url: "https://github.com/a/b/pull/7",
      number: 7,
      state: "open",
    });
    expect(parsePrView(view({ isDraft: true }))?.state).toBe("draft");
    expect(parsePrView(view({ state: "MERGED" }))?.state).toBe("merged");
    expect(parsePrView(view({ state: "CLOSED" }))?.state).toBe("closed");
  });

  it("answers nothing for what is not that document", () => {
    for (const text of ["", "no pull requests found", "{}", '{"url": 7, "number": 7}'])
      expect(parsePrView(text)).toBeUndefined();
  });
});
