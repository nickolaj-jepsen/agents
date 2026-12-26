/**
 * Git branch, status and pull request for the footer, refreshed off the render path:
 * `git status` runs (`gatherGit`) asynchronously, so rendering never waits on a subprocess, and it
 * is asked again on a timer as well as after pi's own events because other sessions share the
 * checkout. The branch's pull request is a linked glyph, looked up with `gh` only when something
 * could have changed it: the session starting, the branch moving, a first push, or a command that
 * pushes or edits a pull request.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import type { Platform } from "@agents/host/contract.ts";
import { nodeHost } from "@agents/host/node.ts";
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
import { checksOpener, createChecksWatch, type Later, type Spawn } from "../lib/checks-watch.ts";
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

/** The shared host: its `run` answers the shared gatherer, its `platform` picks the opener. */
const host = nodeHost();

const defaultSpawnWatch: Spawn = (argv, cwd) =>
  spawn(argv[0]!, argv.slice(1), { cwd, stdio: ["ignore", "pipe", "pipe"] });

const defaultOpenDetached = (argv: readonly string[]) => {
  try {
    const opening = spawn(argv[0]!, argv.slice(1), { stdio: "ignore" });
    opening.on("error", () => {});
    opening.unref();
  } catch {
    // No opener to start: nothing to say.
  }
};

/** Injectable boundary for deterministic tests; production uses Node's host and child_process. */
export type GitDeps = {
  run: Run;
  platform: () => Promise<Platform | undefined>;
  gitFiles: GitFilesAsync;
  gatherGit: typeof gatherGit;
  lookupPr: typeof lookupPr;
  spawnWatch: Spawn;
  later?: Later;
  openDetached: (argv: readonly string[]) => void;
  pollMs: number;
};

/** Git branch, status and pull request for the footer, refreshed off the render path. */
export const createGit = (footer: FooterState, overrides: Partial<GitDeps> = {}) => {
  const deps: GitDeps = {
    run: host.run,
    platform: host.platform,
    gitFiles,
    gatherGit,
    lookupPr,
    spawnWatch: defaultSpawnWatch,
    openDetached: defaultOpenDetached,
    pollMs: POLL_MS,
    ...overrides,
  };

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
    start: deps.spawnWatch,
    ...(deps.later ? { later: deps.later } : {}),
  });
  // Starts closed until `start(cwd)` opens it, and set again by `dispose`: headless sessions and
  // readings still in flight when a session ends run no git and start no child.
  let closed = true;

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
    if (closed || !activeCwd) return;
    prQueue = prQueue
      .then(async () => {
        if (closed || !activeCwd) return;
        const cwd = activeCwd;
        const lookup = await deps.lookupPr(deps.run, cwd, state, prMemory, { force });
        if (closed || activeCwd !== cwd) return;
        // The branch may have moved, or the folder stopped being a repository, while gh answered.
        if (!lookupIsCurrent(lookup, gitState)) return;
        prMemory = lookup;
        setPr(lookup.pr);
      })
      .catch(() => {});
  };

  /** Serialized state, so a poll that learned nothing new does not repaint the TUI. */
  const stateKey = (state: GitState | null | undefined) => (state ? JSON.stringify(state) : "");

  const refreshGit = async () => {
    if (closed || !activeCwd) return;
    if (gitBusy) {
      gitQueued = true;
      return;
    }
    gitBusy = true;
    const cwd = activeCwd;
    try {
      const reading = await deps.gatherGit(deps.run, cwd, {
        files: deps.gitFiles,
        ...(gitDir ? { gitDir } : {}),
      });
      if (closed || activeCwd !== cwd) return;
      gitDir = reading.kind === "repo" ? reading.gitDir : undefined;
      // Keep the last state through a git that did not answer in time.
      if (reading.kind === "silent") return;
      if (reading.kind === "none") {
        const changed = gitState !== null;
        gitState = null;
        prDirty = false;
        commandRan = false;
        prMemory = undefined;
        watch.feed({ kind: "git", branch: null, pushed: null }, cwd);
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
        if (!closed && activeCwd) scheduleGit(50);
      }
    }
  };

  const scheduleGit = (delay = 400) => {
    if (closed || !activeCwd) return;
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
    if (closed || !polling || pollTimer) return;
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      void refreshGit()
        .catch(() => {})
        .finally(armPoll);
    }, deps.pollMs);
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
    openChecks: async () => {
      const platform = await deps.platform();
      const argv = checksOpener(watch.checks, currentPr, platform ?? "linux");
      if (!argv) return;
      deps.openDetached(argv);
    },
    schedule: scheduleGit,
    /** Keep asking while the footer is on screen; stops on `dispose`. */
    startPolling: () => {
      if (!activeCwd) return;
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
      gitQueued = false;
      if (gitTimer) clearTimeout(gitTimer);
      gitTimer = undefined;
      if (pollTimer) clearTimeout(pollTimer);
      pollTimer = undefined;
      watch.dispose();
    },
  };
};

export type Git = ReturnType<typeof createGit>;
