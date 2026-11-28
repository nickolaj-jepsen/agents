import { describe, expect, it } from "vitest";
import { cellWidth } from "@agents/kit-core/lines.ts";
import { branchPart, detectOperation, parseStatus } from "./git.ts";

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
