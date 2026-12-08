/**
 * Git branch, status and pull request for the footer, refreshed off the render path:
 * `git status --porcelain=v2` runs asynchronously, so rendering never waits on a subprocess, and it
 * is asked again on a timer as well as after pi's own events because other sessions share the
 * checkout. The branch's pull request is a linked glyph, looked up with `gh` only when something
 * could have changed it: the session starting, the branch moving, a first push, or a command that
 * pushes or edits a pull request.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import {
  branchPart,
  detectOperation,
  parsePrView,
  parseStatus,
  type GitFiles,
  type GitState,
  type PrRef,
} from "@agents/status/git.ts";
import type { BranchMode, Part } from "@agents/status/footer.ts";
import { checksAddress } from "../lib/ci.ts";
import { checksOpener, createChecksWatch } from "../lib/checks-watch.ts";
import type { FooterState } from "./state.ts";

/** The span of the branch block that is the checks' mark, as the row's click finds it. */
export const HIT_CHECKS = "checks";

// Commands that can change which pull request a branch carries, or its state: the checks watch's too.
export { PR_COMMAND } from "../lib/ci.ts";

const PR_TIMEOUT_MS = 5000;
// Pi emits events only for its own work, so a peer session, a subagent in this checkout or an
// external formatter changes the tree silently. `git status` costs milliseconds on a normal repo,
// and the busy guard keeps a slow one from stacking.
const POLL_MS = 2000;

/** The files git leaves under `.git`, as this process can reach them. */
const gitFiles: GitFiles = {
  exists: (path) => existsSync(path),
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  },
};

/** Git branch, status and pull request for the footer, refreshed off the render path. */
export const createGit = (footer: FooterState) => {
  let gitState: GitState | null | undefined;
  // Only a repository is cached: a plain directory can become one with `git init`.
  let gitDir: string | undefined;
  let gitBusy = false;
  let gitQueued = false;
  let gitTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;
  let activeCwd = "";

  let currentPr: PrRef | null = null;
  // Bumped per lookup, so only the latest one's answer is painted.
  let prLookup = 0;
  let prDirty = false;
  let ghMissing = false;
  // A `gh pr` command or a push ran: the next reading of the checkout is that command's.
  let commandRan = false;
  const watch = createChecksWatch({
    changed: () => footer.tui?.requestRender(),
    start: (argv, cwd) =>
      spawn(argv[0]!, argv.slice(1), { cwd, stdio: ["ignore", "pipe", "pipe"] }),
  });
  // Set by `dispose`: a reading still in flight when the session ends starts no child.
  let closed = false;

  const runGit = (cwd: string, args: string[]) =>
    new Promise<string | null>((resolve) => {
      execFile(
        "git",
        ["--no-optional-locks", "-C", cwd, ...args],
        // Porcelain lists every changed path; a big dirty tree outgrows 1 MiB.
        { timeout: 3000, maxBuffer: 32 << 20 },
        (error, stdout) => resolve(error ? null : stdout),
      );
    });

  /** The branch's pull request, `null` for none, `undefined` when gh could not say. */
  const fetchPr = (cwd: string) =>
    new Promise<PrRef | null | undefined>((resolve) => {
      execFile(
        "gh",
        ["pr", "view", "--json", "url,number,state,isDraft"],
        { cwd, timeout: PR_TIMEOUT_MS, maxBuffer: 1 << 16 },
        (error, stdout, stderr) => {
          if (error) {
            // Without gh there is nothing to learn from retrying this session.
            if (error.code === "ENOENT") ghMissing = true;
            // These two are answers; anything else (offline, auth, timeout) is not.
            const none = /no pull requests found|no git remotes found/.test(stderr);
            resolve(none ? null : undefined);
            return;
          }
          resolve(parsePrView(stdout));
        },
      );
    });

  const setPr = (pr: PrRef | null) => {
    if (currentPr?.url === pr?.url && currentPr?.state === pr?.state) return;
    currentPr = pr;
    footer.tui?.requestRender();
  };

  /** Looks the branch's pull request up again; a failed lookup keeps the branch's last answer. */
  const refreshPr = async (state: GitState) => {
    const lookup = ++prLookup;
    // A branch that was never pushed has no pull request yet, and that is an answer.
    if (!state.branch || !state.upstream) {
      setPr(null);
      return;
    }
    if (ghMissing) return;
    const pr = await fetchPr(activeCwd);
    if (lookup !== prLookup || pr === undefined) return;
    setPr(pr);
  };

  const resolveGitDir = async (cwd: string): Promise<string | null> => {
    if (gitDir) return gitDir;
    const output = await runGit(cwd, ["rev-parse", "--path-format=absolute", "--git-dir"]);
    gitDir = output?.trim() || undefined;
    return gitDir ?? null;
  };

  /** Serialized state, so a poll that learned nothing new does not repaint the TUI. */
  const stateKey = (state: GitState | null | undefined) => (state ? JSON.stringify(state) : "");

  const refreshGit = async () => {
    if (gitBusy) {
      gitQueued = true;
      return;
    }
    gitBusy = true;
    const cwd = activeCwd;
    try {
      const dir = await resolveGitDir(cwd);
      if (!dir) {
        const changed = gitState !== null;
        gitState = null;
        prDirty = false;
        commandRan = false;
        if (!closed) watch.feed({ kind: "git", branch: null, pushed: null }, cwd);
        prLookup++;
        setPr(null);
        if (changed) footer.tui?.requestRender();
        return;
      }
      const status = await runGit(cwd, ["status", "--porcelain=v2", "--branch"]);
      // Keep the last state through a slow status; probe again in case the worktree itself is gone.
      if (!status) {
        gitDir = undefined;
        return;
      }
      const previous = gitState;
      const next = parseStatus(status, detectOperation(gitFiles, dir));
      const changed = stateKey(previous) !== stateKey(next);
      gitState = next;
      // One watch a session, driven by the same step as Claude's: a new branch, a push or a `gh pr`
      // command restarts it, and nothing else does.
      if (!closed)
        watch.feed(
          {
            kind: commandRan ? "command" : "git",
            branch: next.detached ? null : next.branch,
            pushed: next.upstream && next.ahead === 0 && next.oid ? next.oid : null,
          },
          cwd,
        );
      commandRan = false;
      const lookup =
        prDirty ||
        previous == null ||
        previous.branch !== next.branch ||
        previous.upstream !== next.upstream;
      prDirty = false;
      // The last answer belongs to the old branch, so it must not outlive it.
      if (previous?.branch !== next.branch) setPr(null);
      if (lookup) void refreshPr(next);
      if (changed) footer.tui?.requestRender();
    } finally {
      gitBusy = false;
      if (gitQueued) {
        gitQueued = false;
        scheduleGit(50);
      }
    }
  };

  const scheduleGit = (delay = 400) => {
    if (gitTimer) clearTimeout(gitTimer);
    gitTimer = setTimeout(() => {
      gitTimer = undefined;
      void refreshGit().catch(() => {});
    }, delay);
    gitTimer.unref?.();
  };

  // One poll at a time: the next one is armed when the previous refresh settles, so a slow status
  // cannot queue up behind itself.
  const armPoll = () => {
    if (!polling || pollTimer) return;
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      void refreshGit()
        .catch(() => {})
        .finally(armPoll);
    }, POLL_MS);
    pollTimer.unref?.();
  };

  return {
    view: (mode: BranchMode): Part | null => {
      const part = branchPart(gitState, currentPr, mode, basename(activeCwd), watch.checks);
      // The mark is the block's last span; it is a control of its own once there is an address.
      if (!part?.spans || !watch.checks || !checksAddress(watch.checks, currentPr)) return part;
      const spans = part.spans.map((s, i, all) =>
        i === all.length - 1 ? { ...s, hit: HIT_CHECKS } : s,
      );
      return { ...part, spans };
    },
    /**
     * Opens what the mark points at with the platform's opener, detached, the address one argument
     * of an argv: only an address `checksAddress` passes is handed over.
     */
    openChecks: () => {
      const argv = checksOpener(watch.checks, currentPr, process.platform);
      if (!argv) return;
      try {
        const opening = spawn(argv[0]!, argv.slice(1), { stdio: "ignore" });
        opening.on("error", () => {});
        opening.unref();
      } catch {
        // No opener to start: nothing to say.
      }
    },
    schedule: scheduleGit,
    /** Keep asking while the footer is on screen; stops on `dispose`. */
    startPolling: () => {
      closed = false;
      polling = true;
      armPoll();
    },
    /** Looks the pull request up again with the next status, which sees the command's effect. */
    markPrDirty: () => {
      prDirty = true;
      commandRan = true;
    },
    /** Points this at the session's cwd, which never changes, and asks git once. */
    start: (cwd: string) => {
      closed = false;
      activeCwd = cwd;
      scheduleGit(0);
    },
    dispose: () => {
      closed = true;
      polling = false;
      if (gitTimer) clearTimeout(gitTimer);
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = undefined;
      watch.dispose();
    },
  };
};

export type Git = ReturnType<typeof createGit>;
