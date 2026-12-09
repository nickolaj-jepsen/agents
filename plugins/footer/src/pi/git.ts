/**
 * Git branch, status and pull request for the footer, refreshed off the render path:
 * `git status` runs (`gatherGit`) asynchronously, so rendering never waits on a subprocess, and it
 * is asked again on a timer as well as after pi's own events because other sessions share the
 * checkout. The branch's pull request is a linked glyph, looked up with `gh` only when something
 * could have changed it: the session starting, the branch moving, a first push, or a command that
 * pushes or edits a pull request.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { branchPart, pushedCommit, type GitState, type PrRef } from "@agents/status/git.ts";
import {
  gatherGit,
  lookupIsCurrent,
  lookupPr,
  type GitFilesAsync,
  type PrLookup,
  type Run,
} from "@agents/status/gather.ts";
import type { BranchMode, Part } from "@agents/status/footer.ts";
import { checksAddress } from "../lib/ci.ts";
import { checksOpener, createChecksWatch } from "../lib/checks-watch.ts";
import type { FooterState } from "./state.ts";

/** The span of the branch block that is the checks' mark, as the row's click finds it. */
export const HIT_CHECKS = "checks";

// Commands that can change which pull request a branch carries, or its state: the checks watch's too.
export { PR_COMMAND } from "../lib/ci.ts";

// Pi emits events only for its own work, so a peer session, a subagent in this checkout or an
// external formatter changes the tree silently. `git status` costs milliseconds on a normal repo,
// and the busy guard keeps a slow one from stacking.
const POLL_MS = 2000;

/** The files git leaves under `.git`, as this process can reach them. */
const gitFiles: GitFilesAsync = {
  exists: async (path) => existsSync(path),
  read: async (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  },
};

/**
 * Runs a program to its end for the shared gatherer: its exit with what it printed, and nothing
 * when it could not start or ran out of time.
 */
const run: Run = (argv, { cwd, timeoutMs }) =>
  new Promise((resolve) => {
    const [file, ...args] = argv;
    if (!file) return resolve(undefined);
    try {
      execFile(
        file,
        args,
        // Porcelain lists every changed path; a big dirty tree outgrows 1 MiB.
        { cwd, timeout: timeoutMs, maxBuffer: 32 << 20, encoding: "utf8" },
        (error, stdout, stderr) => {
          if (!error) return resolve({ exitCode: 0, stdout, stderr });
          // A spawn error names its code (`ENOENT`); a program that was killed for its time has
          // none; an exit has its number.
          if (typeof error.code !== "number") return resolve(undefined);
          resolve({ exitCode: error.code, stdout, stderr });
        },
      );
    } catch {
      resolve(undefined);
    }
  });

/** Git branch, status and pull request for the footer, refreshed off the render path. */
export const createGit = (footer: FooterState) => {
  let gitState: GitState | null | undefined;
  let gitBusy = false;
  let gitQueued = false;
  let gitTimer: ReturnType<typeof setTimeout> | undefined;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;
  let activeCwd = "";
  // The git directory the last reading found, handed back so a poll does not ask for it again.
  let gitDir: string | undefined;

  let currentPr: PrRef | null = null;
  // What the last lookup was made for; handed back so a branch is asked once, and again when its
  // upstream changes. The lookups run one at a time, so a second sees what the first learned.
  let prMemory: PrLookup | undefined;
  let prQueue: Promise<void> = Promise.resolve();
  let prDirty = false;
  // A `gh pr` command or a push ran: the next reading of the checkout is that command's.
  let commandRan = false;
  const watch = createChecksWatch({
    changed: () => footer.tui?.requestRender(),
    start: (argv, cwd) =>
      spawn(argv[0]!, argv.slice(1), { cwd, stdio: ["ignore", "pipe", "pipe"] }),
  });
  // Set by `dispose`: a reading still in flight when the session ends starts no child.
  let closed = false;

  const setPr = (pr: PrRef | null) => {
    if (currentPr?.url === pr?.url && currentPr?.state === pr?.state) return;
    currentPr = pr;
    footer.tui?.requestRender();
  };

  /**
   * Looks the branch's pull request up when it is due (a new branch, a changed upstream, or `force`
   * for a command); a lookup that got no answer keeps the branch's last one.
   */
  const refreshPr = (state: GitState, force: boolean) => {
    prQueue = prQueue
      .then(async () => {
        const cwd = activeCwd;
        const lookup = await lookupPr(run, cwd, state, prMemory, { force });
        // The branch may have moved, or the folder stopped being a repository, while gh answered.
        if (!lookupIsCurrent(lookup, gitState)) return;
        prMemory = lookup;
        if (!closed) setPr(lookup.pr);
      })
      .catch(() => {});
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
      const reading = await gatherGit(run, cwd, {
        files: gitFiles,
        ...(gitDir ? { gitDir } : {}),
      });
      gitDir = reading.kind === "repo" ? reading.gitDir : undefined;
      // Keep the last state through a git that did not answer in time.
      if (reading.kind === "silent") return;
      if (reading.kind === "none") {
        const changed = gitState !== null;
        gitState = null;
        prDirty = false;
        commandRan = false;
        prMemory = undefined;
        if (!closed) watch.feed({ kind: "git", branch: null, pushed: null }, cwd);
        setPr(null);
        if (changed) footer.tui?.requestRender();
        return;
      }
      const previous = gitState;
      const next = reading.state;
      const changed = stateKey(previous) !== stateKey(next);
      gitState = next;
      // One watch a session, driven by the same step as Claude's: a new branch, a push or a `gh pr`
      // command restarts it, and nothing else does.
      if (!closed)
        watch.feed(
          {
            kind: commandRan ? "command" : "git",
            branch: next.detached ? null : next.branch,
            pushed: pushedCommit(next),
          },
          cwd,
        );
      commandRan = false;
      const force = prDirty;
      prDirty = false;
      // The last answer belongs to the old branch, so it must not outlive it.
      if (previous?.branch !== next.branch) setPr(null);
      refreshPr(next, force);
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
      // The mark is a control of its own once there is an address.
      const hit = watch.checks && checksAddress(watch.checks, currentPr) ? HIT_CHECKS : undefined;
      return branchPart(gitState, currentPr, mode, basename(activeCwd), watch.checks, hit);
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
      gitDir = undefined;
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
