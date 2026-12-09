/**
 * The git block of the footer, and the porcelain it is read from. The footer asks git off its own
 * render path (`src/pi/git.ts` runs the command and the timer); what the answer says, and what the
 * line draws for it, is here, so a spec can hand in a known `status --porcelain=v2` and read the
 * words back.
 */
import type { Role, Span } from "@agents/kit-core/lines.ts";
import type { Part } from "./footer.ts";
import { sanitizeLabel } from "./format.ts";

/**
 * The files under a repository's `.git`, as a host reads them: the shared meaning of the operation
 * git is in the middle of, with the host's own filesystem beneath it. A lib has no Node, so a host
 * that has one hands in its own `exists` and `read`; a spec hands in a map.
 */
export type GitFiles = {
  exists(path: string): boolean;
  /** The file's text, or empty when it cannot be read. */
  read(path: string): string;
};

const trim = (text: string) => text.trim();

const step = (files: GitFiles, numFile: string, endFile: string) => {
  const num = trim(files.read(numFile));
  const end = trim(files.read(endFile));
  return num && end ? `${num}/${end}` : undefined;
};

/**
 * The operation the repository is in the middle of, from the files git leaves under its dir: a
 * rebase's step, an `am`, a merge, a cherry-pick or a revert, named the way git's own prompts do.
 */
export const detectOperation = (files: GitFiles, gitDir: string): string | undefined => {
  const rebaseMerge = `${gitDir}/rebase-merge`;
  if (files.exists(rebaseMerge)) {
    const at = step(files, `${rebaseMerge}/msgnum`, `${rebaseMerge}/end`);
    return at ? `rebase ${at}` : "rebase";
  }
  const rebaseApply = `${gitDir}/rebase-apply`;
  if (files.exists(rebaseApply)) {
    const op = files.exists(`${rebaseApply}/applying`) ? "am" : "rebase";
    const at = step(files, `${rebaseApply}/next`, `${rebaseApply}/last`);
    return at ? `${op} ${at}` : op;
  }
  if (files.exists(`${gitDir}/MERGE_HEAD`)) return "merge";
  if (files.exists(`${gitDir}/CHERRY_PICK_HEAD`)) return "cherry-pick";
  if (files.exists(`${gitDir}/REVERT_HEAD`)) return "revert";
  const next = trim(files.read(`${gitDir}/sequencer/todo`))
    .split("\n")
    .find((line) => {
      const trimmed = line.trim();
      return trimmed !== "" && !trimmed.startsWith("#");
    });
  if (next?.startsWith("pick ") || next?.startsWith("p ")) return "cherry-pick";
  if (next?.startsWith("revert ")) return "revert";
  return undefined;
};

export type PrKind = "open" | "draft" | "merged" | "closed";

/** The branch's pull request: what the footer draws as a glyph. */
export type PrRef = { url: string; number: number; state: PrKind };

/**
 * `gh pr view --json url,number,state,isDraft` as the branch's pull request; `undefined` for output
 * that is not that document.
 */
export const parsePrView = (stdout: string): PrRef | undefined => {
  try {
    const data = JSON.parse(stdout) as {
      url?: unknown;
      number?: unknown;
      state?: unknown;
      isDraft?: unknown;
    };
    if (typeof data.url !== "string" || typeof data.number !== "number") return undefined;
    const state: PrKind = data.isDraft
      ? "draft"
      : data.state === "MERGED"
        ? "merged"
        : data.state === "CLOSED"
          ? "closed"
          : "open";
    return { url: data.url, number: data.number, state };
  } catch {
    return undefined;
  }
};

/**
 * The branch's pull request checks, counted: how many there are, how many have finished, and how
 * many of those failed. `url` is the first failing check's address as `gh` printed it, cleaned of
 * controls; whether it may be opened is the caller's to decide.
 */
export type Checks = { total: number; done: number; failed: number; url?: string };

/** The states `gh pr checks` prints in its second column, and what each counts as. */
const CHECK_STATES: Record<string, "pending" | "passed" | "failed"> = {
  pending: "pending",
  pass: "passed",
  skipping: "passed",
  fail: "failed",
  // A cancelled check did not pass: the branch is not green until it runs again.
  cancel: "failed",
};

/**
 * `gh pr checks` output, `--watch` or not, as counts. Each line is `name<TAB>state<TAB>duration
 * <TAB>url`. A piped `gh` prints a job's bare name, so two workflows with a job of the same name
 * (or one workflow's `push` and `pull_request` runs) are two lines with one name: a check is known
 * by its name and its address together, and neither line hides the other.
 *
 * `--watch` prints the whole table again on every interval, with nothing between the last two
 * tables, so a check seen a second time is where the next table starts. What is counted is the
 * last whole table with the lines of the one being printed laid over it: the latest state of each
 * check, and a check that left the table (a job run again has a new address) is gone a table
 * later. A line that is not a check (an unknown state, no tab, a line cut short) is skipped. Names
 * and addresses are written by whoever opened the pull request, so what is kept of them has every
 * terminal sequence and control removed.
 */
export const parseChecks = (text: string): Checks => {
  type Check = { state: "pending" | "passed" | "failed"; url: string };
  let whole = new Map<string, Check>();
  let table = new Map<string, Check>();
  for (const line of text.split("\n")) {
    const fields = line.replace(/\r$/, "").split("\t");
    if (fields.length < 2) continue;
    const state = CHECK_STATES[fields[1]!.trim()];
    const name = sanitizeLabel(fields[0]!);
    if (!state || !name) continue;
    const url = sanitizeLabel(fields[3] ?? "").replace(/\s/g, "");
    const key = `${name}\t${url}`;
    if (table.has(key)) {
      whole = table;
      table = new Map();
    }
    table.set(key, { state, url });
  }
  const all = [...new Map([...whole, ...table]).values()];
  const failing = all.find((check) => check.state === "failed" && check.url);
  return {
    total: all.length,
    done: all.filter((check) => check.state !== "pending").length,
    failed: all.filter((check) => check.state === "failed").length,
    ...(failing ? { url: failing.url } : {}),
  };
};

/**
 * The checks' mark, as the spans it is drawn in: done over total while any runs, led by a cross and
 * the failed count when one has already failed; a check mark once all passed; a cross and the count
 * once all finished with failures. Nothing for a pull request with no checks.
 */
export const checksSpans = (checks: Checks | null | undefined): Span[] => {
  if (!checks || checks.total === 0) return [];
  if (checks.done < checks.total) {
    const count = after(`${checks.done}/${checks.total}`, "warning");
    return checks.failed > 0 ? [after(`✗${checks.failed}`, "error"), count] : [count];
  }
  if (checks.failed > 0) return [after(`✗${checks.failed}`, "error")];
  return [after("✓", "success")];
};

export type GitState = {
  /** Null on a detached HEAD, whose commit is `oid` instead. */
  branch: string | null;
  detached: boolean;
  oid: string;
  upstream: boolean;
  /** The upstream as git names it, `<remote>/<branch>`; none without one. */
  upstreamRef?: string;
  /**
   * Whether git counted the branch against its upstream (`branch.ab`). It names an upstream and
   * counts nothing once that branch is gone: a merged pull request's, after `git fetch --prune`.
   */
  compared: boolean;
  staged: number;
  unstaged: number;
  untracked: number;
  conflicts: number;
  ahead: number;
  behind: number;
  /** A rebase, merge, am or cherry-pick in progress, with its step when git says. */
  operation: string | undefined;
};

// Font Awesome, the Nerd Font range: present in every version of it.
const BRANCH_GLYPH = "\uf418";
const DETACHED_GLYPH = "\uf417";
const PR_GLYPHS: Record<PrKind, string> = {
  open: "\uf407",
  draft: "\uf4dd",
  merged: "\uf419",
  closed: "\uf4dc",
};

/**
 * `git status --porcelain=v2 --branch` as the footer's state. `operation` is what the repository is
 * in the middle of, which only the filesystem under `.git` says.
 */
export const parseStatus = (output: string, operation?: string): GitState => {
  let branch: string | null = null;
  let detached = false;
  let oid = "";
  let upstream = false;
  let upstreamRef: string | undefined;
  let compared = false;
  let ahead = 0;
  let behind = 0;
  let staged = 0;
  let unstaged = 0;
  let untracked = 0;
  let conflicts = 0;

  for (const line of output.split("\n")) {
    if (line.startsWith("# branch.head ")) {
      const head = line.slice("# branch.head ".length);
      if (head === "(detached)") detached = true;
      else branch = head;
    } else if (line.startsWith("# branch.oid ")) {
      oid = line.slice("# branch.oid ".length);
    } else if (line.startsWith("# branch.upstream ")) {
      upstream = true;
      upstreamRef = line.slice("# branch.upstream ".length).trim() || undefined;
    } else if (line.startsWith("# branch.ab ")) {
      const match = /\+(\d+) -(\d+)/.exec(line);
      if (match) {
        compared = true;
        ahead = Number(match[1]);
        behind = Number(match[2]);
      }
    } else if (line.startsWith("? ")) {
      untracked++;
    } else if (line.startsWith("u ")) {
      conflicts++;
    } else if (line.startsWith("1 ") || line.startsWith("2 ")) {
      const xy = line.slice(2, 4);
      if (xy[0] !== ".") staged++;
      if (xy[1] !== ".") unstaged++;
    }
  }

  return {
    branch,
    detached,
    oid,
    upstream,
    ...(upstreamRef ? { upstreamRef } : {}),
    compared,
    staged,
    unstaged,
    untracked,
    conflicts,
    ahead,
    behind,
    operation,
  };
};

/**
 * The commit the branch's upstream holds, or null: the branch's own once git counted nothing ahead
 * of an upstream that is there. A push is what changes it. An upstream that is gone counts nothing,
 * which is not nothing ahead: every commit made there would read as pushed.
 */
export const pushedCommit = (state: GitState): string | null =>
  state.upstream && state.compared && state.ahead === 0 && state.oid ? state.oid : null;

/** A span that follows another on the same block: a space parts the two. */
const after = (text: string, role: Role, attached = false): Span => ({
  text: `${attached ? "" : " "}${text}`,
  role,
});

/**
 * The branch block: its glyph, the name when it says something the folder does not, the dirty
 * mark attached to it, and the parts that only sometimes exist. `null` when there is no branch to
 * show, which is a directory that is not a repository yet.
 */
export const branchPart = (
  state: GitState | null | undefined,
  pr: PrRef | null,
  mode: "full" | "glyph" | "none",
  /** The folder the session is in: a worktree's branch may be the same word as its folder. */
  folder: string,
  /** The pull request's checks, drawn as a mark at the block's end; absent, no mark. */
  checks?: Checks | null,
  /** Set on every span of the checks' mark, when the mark has somewhere to go. */
  checksHit?: string,
): Part | null => {
  if (mode === "none" || !state) return null;

  // Git accepts a C1 control in a refname — it refuses ASCII controls only — and one can be a
  // sequence where a terminal reads it, so the row shows a cleaned name. Which name the branch has
  // is still git's own: the folder comparison below is made against that, not against the cleaning.
  const raw = state.detached ? state.oid.slice(0, 7) : (state.branch ?? "");
  const name = sanitizeLabel(raw);
  const glyph = state.detached ? DETACHED_GLYPH : BRANCH_GLYPH;
  const stateRole: Role = state.operation
    ? "accent"
    : state.unstaged > 0 || state.conflicts > 0
      ? "error"
      : state.staged > 0
        ? "warning"
        : "success";
  const dirtyRole: Role | undefined =
    state.unstaged > 0 ? "error" : state.staged > 0 ? "warning" : undefined;
  const prRole: Role | undefined = !pr
    ? undefined
    : pr.state === "draft"
      ? "dim"
      : pr.state === "merged"
        ? "success"
        : pr.state === "closed"
          ? "error"
          : "accent";

  const spans: Span[] = [{ text: glyph, role: stateRole }];
  if (mode === "full" && name && raw !== folder) spans.push(after(name, "dim"));
  if (dirtyRole) spans.push(after("*", dirtyRole, true));
  if (pr) spans.push(after(PR_GLYPHS[pr.state], prRole ?? "dim"));
  if (state.operation) spans.push(after(state.operation, "accent"));
  if (state.untracked > 0) spans.push(after("?", "warning"));
  if (state.conflicts > 0) spans.push(after(`~${state.conflicts}`, "error"));
  if (state.ahead > 0 || state.behind > 0)
    spans.push(
      after(
        `${state.ahead > 0 ? `⇡${state.ahead}` : ""}${state.behind > 0 ? `⇣${state.behind}` : ""}`,
        "dim",
      ),
    );
  for (const mark of checksSpans(checks))
    spans.push(checksHit ? { ...mark, hit: checksHit } : mark);

  return { id: "branch", text: spans.map((s) => s.text).join(""), spans };
};
