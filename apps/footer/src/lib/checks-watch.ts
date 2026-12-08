/**
 * pi's half of the checks watch: one held `gh pr checks --watch` child, started, restarted and
 * ended as `stepWatch` says, and its output counted with `parseChecks`. The step function is the
 * one Claude's half uses; this holds the child the way a node process can, through an
 * injected start, and never through a shell string.
 *
 * Without `gh`, without a pull request, or when `gh` fails, no check is printed and none is drawn;
 * a child that fails is not started again until the branch, a push or a `gh pr` command gives a
 * reason to (`stepWatch`'s own rule), so a failing `gh` is not a loop.
 */
import { opener } from "@agents/launch/apps.ts";
import { parseChecks, type Checks } from "@agents/status/git.ts";
import { checksAddress, stepWatch, WATCH_IDLE, type WatchEvent, type WatchState } from "./ci.ts";

/** How much of the output is kept, in characters: `--watch` prints the whole table each interval. */
const KEEP = 64 * 1024;

/** The part of a child process this holds, so a spec can stand one in. */
export type Held = {
  stdout: { on(event: "data", listener: (chunk: Buffer | string) => void): unknown } | null;
  stderr: { resume(): unknown } | null;
  on(event: "error", listener: (error: Error) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  kill(): unknown;
  unref?(): unknown;
};

/** Starts `argv` in `cwd` with its output piped and no input. */
export type Spawn = (argv: readonly string[], cwd: string) => Held;

export const createChecksWatch = (options: {
  /** Called when what the row draws from the watch changed. */
  changed: () => void;
  /** Starts a child: pi's half passes node's `spawn`, which a lib may not import. */
  start: Spawn;
  /** Called with what the watch could not do; debug only. */
  log?: (message: string) => void;
}) => {
  const { start } = options;
  let state: WatchState = WATCH_IDLE;
  let child: Held | undefined;
  let checks: Checks | undefined;

  const closeChild = () => {
    const held = child;
    child = undefined;
    try {
      held?.kill();
    } catch {
      // Already gone.
    }
  };

  const clear = () => {
    if (!checks) return;
    checks = undefined;
    options.changed();
  };

  const read = (held: Held, generation: number) => {
    const current = () => state.generation === generation && child === held;
    let text = "";
    let printed = false;
    let ended = false;
    const end = (kind: "exited" | "failed") => {
      if (ended) return;
      ended = true;
      // An end the close brought, or an older child's, is not this watch's.
      if (current()) feed({ kind, generation });
    };
    held.stdout?.on("data", (chunk) => {
      if (!current()) return;
      text += String(chunk);
      if (text.length > KEEP) {
        const cut = text.indexOf("\n", text.length - KEEP);
        text = cut < 0 ? "" : text.slice(cut + 1);
      }
      // A chunk is not a line: only what ends in a newline is read.
      const read = parseChecks(text.slice(0, text.lastIndexOf("\n") + 1));
      if (read.total === 0) return;
      printed = true;
      if (JSON.stringify(read) === JSON.stringify(checks)) return;
      checks = read;
      options.changed();
    });
    held.stderr?.resume();
    held.on("error", (error) => {
      options.log?.(`gh pr checks refused: ${String(error)}`);
      end("failed");
    });
    held.on("close", () => end(printed ? "exited" : "failed"));
  };

  /** Hands the watch one event and does what it answers, in its order: close, clear, start. */
  const feed = (event: WatchEvent, cwd = "") => {
    const step = stepWatch(state, event);
    state = step.state;
    if (step.close) closeChild();
    if (step.clear) clear();
    if (step.start) {
      try {
        const held = start(["gh", "pr", "checks", "--watch"], cwd);
        child = held;
        held.unref?.();
        read(held, state.generation);
      } catch (error) {
        options.log?.(`gh pr checks refused: ${String(error)}`);
        state = stepWatch(state, { kind: "failed", generation: state.generation }).state;
      }
    }
  };

  return {
    feed,
    get checks() {
      return checks;
    },
    /** Ends the child. What follows starts afresh. */
    dispose: () => {
      closeChild();
      state = WATCH_IDLE;
      checks = undefined;
    },
    /** Whether a child is held now. */
    get running() {
      return child !== undefined;
    },
  };
};

export type ChecksWatch = ReturnType<typeof createChecksWatch>;

/**
 * The argv that opens what the checks' mark points at — the first failing check, else the pull
 * request's checks page — through the one detached opener, or `undefined` when `checksAddress`
 * refuses it. The address is one argument; nothing is a shell string.
 */
export const checksOpener = (
  checks: Checks | undefined,
  pr: { url: string } | null | undefined,
  platform: string,
): string[] | undefined => {
  const url = checksAddress(checks, pr);
  return url ? opener(url, platform) : undefined;
};
