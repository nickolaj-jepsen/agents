import { describe, expect, it } from "vitest";
import {
  checksAddress,
  PR_COMMAND,
  safeAddress,
  stepWatch,
  WATCH_IDLE,
  type WatchEvent,
  type WatchState,
} from "./ci.ts";

/** Runs `events` from `state`, and counts what the driver was told to do. */
const run = (events: WatchEvent[], state: WatchState = WATCH_IDLE) => {
  let starts = 0;
  let closes = 0;
  for (const event of events) {
    const step = stepWatch(state, event);
    if (step.start) starts++;
    if (step.close) closes++;
    state = step.state;
  }
  return { state, starts, closes };
};

const reading = (branch: string | null, pushed: string | null = null): WatchEvent => ({
  kind: "git",
  branch,
  pushed,
});

/** A watch on `main` whose child of generation 1 is held. */
const watching = stepWatch(WATCH_IDLE, reading("main", "aaa")).state;

describe("stepWatch", () => {
  it("starts on the first reading of a branch, and looks the pull request up", () => {
    const step = stepWatch(WATCH_IDLE, reading("main"));
    expect(step).toMatchObject({ start: true, close: false, view: true, clear: true });
    expect(step.state).toMatchObject({ branch: "main", generation: 1, running: true });
  });

  it("starts nothing without a branch", () => {
    expect(stepWatch(WATCH_IDLE, reading(null))).toMatchObject({ start: false, close: false });
  });

  it("leaves the watch alone while the same branch reads the same", () => {
    expect(stepWatch(watching, reading("main", "aaa"))).toMatchObject({
      start: false,
      close: false,
      clear: false,
      state: watching,
    });
  });

  it("closes the held child, then starts afresh, on a branch switch", () => {
    const step = stepWatch(watching, reading("feature", null));
    expect(step).toMatchObject({ close: true, clear: true, view: true, start: true });
    expect(step.state).toMatchObject({ branch: "feature", generation: 2, running: true });
  });

  it("closes and does not start when the branch goes away", () => {
    expect(stepWatch(watching, reading(null))).toMatchObject({
      close: true,
      clear: true,
      start: false,
      state: { running: false },
    });
  });

  it("restarts after a push, and not for a commit that is not pushed yet", () => {
    // A commit ahead of the upstream: nothing pushed, nothing for the checks to say.
    const ahead = stepWatch(watching, reading("main", null));
    expect(ahead).toMatchObject({ start: false, close: false });
    const pushed = stepWatch(ahead.state, reading("main", "bbb"));
    expect(pushed).toMatchObject({ close: true, clear: true, start: true, view: false });
    expect(pushed.state.generation).toBe(2);
  });

  it("restarts after a `gh pr` command, and looks the pull request up again", () => {
    expect(stepWatch(watching, { kind: "command" })).toMatchObject({
      close: true,
      clear: true,
      view: true,
      start: true,
      state: { generation: 2 },
    });
  });

  it("restarts once for a push the agent made: the command carries the reading the poll then repeats", () => {
    const { starts, closes } = run([
      reading("main", "aaa"),
      { kind: "command", branch: "main", pushed: "bbb" },
      reading("main", "bbb"),
    ]);
    expect(starts).toBe(2);
    expect(closes).toBe(1);
  });

  it("closes the child that ended, then starts without a second close when given a reason to", () => {
    const ended = stepWatch(watching, { kind: "exited", generation: 1 });
    expect(ended).toMatchObject({ start: false, close: true, clear: false });
    expect(stepWatch(ended.state, { kind: "command" })).toMatchObject({
      close: false,
      start: true,
    });
  });

  it("ignores the end of a child it already replaced", () => {
    const switched = stepWatch(watching, reading("feature")).state;
    for (const kind of ["exited", "failed"] as const)
      expect(stepWatch(switched, { kind, generation: 1 })).toMatchObject({
        state: switched,
        close: false,
        clear: false,
      });
  });

  it("clears the mark when gh fails, and does not start again on the next reading", () => {
    const failed = stepWatch(watching, { kind: "failed", generation: 1 });
    expect(failed).toMatchObject({
      clear: true,
      close: true,
      start: false,
      state: { running: false },
    });
    expect(stepWatch(failed.state, reading("main", "aaa")).start).toBe(false);
  });

  it("starts a gh that fails ten times in a row once", () => {
    let state = WATCH_IDLE;
    let starts = 0;
    for (let i = 0; i < 10; i++) {
      const step = stepWatch(state, reading("main", "aaa"));
      if (step.start) starts++;
      state = stepWatch(step.state, { kind: "failed", generation: step.state.generation }).state;
    }
    expect(starts).toBe(1);
  });

  it("holds one child at a time: every start after the first closes the one before", () => {
    const { starts, closes, state } = run([
      reading("main", "aaa"),
      reading("main", "bbb"),
      { kind: "command" },
      reading("feature", null),
      reading("main", "aaa"),
    ]);
    expect(starts).toBe(5);
    expect(closes).toBe(4);
    expect(state.running).toBe(true);
  });
});

describe("PR_COMMAND", () => {
  it("knows a push and the gh pr commands that change a pull request", () => {
    for (const command of ["git push -u origin x", "gh pr create --fill", "gh pr ready"])
      expect(PR_COMMAND.test(command)).toBe(true);
    for (const command of ["git status", "gh pr checks", "gh pr view"])
      expect(PR_COMMAND.test(command)).toBe(false);
  });
});

describe("checksAddress", () => {
  const pr = { url: "https://github.com/acme/orders-api/pull/7" };

  it("opens the first failing check, else the pull request's checks page", () => {
    expect(checksAddress({ failed: 1, url: "https://x.invalid/run/1" }, pr)).toBe(
      "https://x.invalid/run/1",
    );
    expect(checksAddress({ failed: 0 }, pr)).toBe(
      "https://github.com/acme/orders-api/pull/7/checks",
    );
    expect(checksAddress({ failed: 0 }, null)).toBeUndefined();
  });

  it("refuses what is not https, does not parse, or is not plain printable ASCII", () => {
    for (const url of [
      "http://x.invalid/run/1",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "-https://x.invalid",
      "https://",
      "https://x.invalid/‮abc",
      "https://x.invalid/​abc",
      "https://x.invalid/a b",
      "https://x.invalid/\u0007",
      "https://exámple.invalid/",
    ])
      expect(safeAddress(url), url).toBeUndefined();
    expect(safeAddress("https://x.invalid/run/1?a=b#c")).toBe("https://x.invalid/run/1?a=b#c");
  });
});
