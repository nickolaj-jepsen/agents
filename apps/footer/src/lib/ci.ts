/**
 * The checks watch's life, as one pure step: from what the watch knows and what just happened, the
 * next state and what to do with the held `gh pr checks --watch` child. Both footers drive it — the
 * Claude mod from its clock tick and hooks, pi's from its own — so neither decides on its own when a
 * child is started, closed or left alone.
 *
 * `--watch` exits once nothing is pending, so new checks after a push need a new child; a branch
 * switch makes the old child's answers another branch's; a `gh pr` command can make a pull request
 * where there was none. A `gh` that fails at once (no pull request, signed out, offline) is not
 * started again until one of those happens: the poll's own readings of the same branch never start a
 * child, so a failing `gh` is never a loop.
 */

/** What the watch knows: whose checks it is reading, and which child is the current one. */
export type WatchState = {
  /** The branch the watch is for; `undefined` before the first reading, `null` with no branch. */
  branch?: string | null;
  /** The commit the branch's upstream holds, as last read: `null` with no upstream or commits ahead. */
  pushed: string | null;
  /** Bumped on every start: a piece or an end from an older child is not this watch's. */
  generation: number;
  /** Whether a child of this generation is held. */
  running: boolean;
};

/** The state before the first reading: a reload starts here too, since a mod's module state is gone. */
export const WATCH_IDLE: WatchState = { pushed: null, generation: 0, running: false };

/** What can move the watch. */
export type WatchEvent =
  /**
   * A reading of the checkout: its branch, and the commit its upstream holds (`null` when it has no
   * upstream or commits are still ahead of it). A new branch, or a new commit pushed, restarts it.
   */
  | { kind: "git"; branch: string | null; pushed: string | null }
  /**
   * The agent ran a command that can change the branch's pull request (`PR_COMMAND`), with the
   * checkout as read after it when there is a reading: a push it made is then this restart's, not
   * the next reading's.
   */
  | { kind: "command"; branch?: string | null; pushed?: string | null }
  /** The child of `generation` ended after printing checks. */
  | { kind: "exited"; generation: number }
  /** The child of `generation` could not start, or ended without printing a check. */
  | { kind: "failed"; generation: number };

/**
 * The next state, and what to do, in this order: close the held child, clear, look up, start. The
 * end of the current child closes it too: a read that failed may have left the child alive, and
 * closing one that has exited is harmless.
 */
export type WatchStep = {
  state: WatchState;
  /** End the child that is held now, before anything is started. */
  close: boolean;
  /** Forget the checks drawn so far: they were another branch's, or another push's. */
  clear: boolean;
  /** Read the branch's pull request again (`gh pr view`): a new branch, or a `gh pr` command. */
  view: boolean;
  /** Start a child for `state.generation`. */
  start: boolean;
};

/** Commands that can change which pull request a branch carries, its state or its checks. */
export const PR_COMMAND = /\bgit\s+push\b|\bgh\s+pr\s+(create|merge|close|reopen|edit|ready)\b/;

const still = (state: WatchState): WatchStep => ({
  state,
  close: false,
  clear: false,
  view: false,
  start: false,
});

/**
 * Ends what is held and, on a branch, starts again. The generation moves either way, so whatever
 * the closed child still says is known to be another watch's.
 */
const restart = (state: WatchState, view: boolean): WatchStep => {
  const generation = state.generation + 1;
  const start = Boolean(state.branch);
  return {
    state: { ...state, generation, running: start },
    close: state.running,
    clear: true,
    view,
    start,
  };
};

/** One event's step. */
export const stepWatch = (state: WatchState, event: WatchEvent): WatchStep => {
  switch (event.kind) {
    case "git": {
      const next = { ...state, branch: event.branch, pushed: event.pushed };
      if (state.branch === undefined || state.branch !== event.branch) return restart(next, true);
      // A commit made but not pushed changes no check; the push that follows does.
      if (event.pushed !== null && event.pushed !== state.pushed) return restart(next, false);
      return still(next);
    }
    case "command":
      return restart(
        event.branch === undefined
          ? state
          : { ...state, branch: event.branch, pushed: event.pushed ?? null },
        true,
      );
    case "exited":
      return event.generation === state.generation
        ? { ...still({ ...state, running: false }), close: true }
        : still(state);
    case "failed":
      // Not started again until the branch, a push or a command gives a reason to: no loop.
      return event.generation === state.generation
        ? { ...still({ ...state, running: false }), close: true, clear: true }
        : still(state);
  }
};

/**
 * The address a press on the checks' mark opens: the first failing check's, else the pull
 * request's checks page, and only one that is safe to hand an opener — `https:`, parsed by `URL`,
 * plain printable ASCII. A check's name and address are written by whoever opened the pull request,
 * and `parseChecks` keeps what a terminal cannot act on but a reader can be fooled by (a bidi
 * override, a zero-width character), so anything outside printable ASCII is refused here.
 */
export const checksAddress = (
  checks: { failed: number; url?: string } | undefined,
  pr: { url: string } | null | undefined,
): string | undefined => {
  if (checks && checks.failed > 0 && checks.url) return safeAddress(checks.url);
  return pr ? safeAddress(`${pr.url.replace(/\/+$/, "")}/checks`) : undefined;
};

/** `url` when it may be opened: printable ASCII, parsed by `URL`, on `https:`. */
export const safeAddress = (url: string): string | undefined => {
  if (!/^[\x21-\x7e]+$/.test(url)) return undefined;
  try {
    return new URL(url).protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
};
