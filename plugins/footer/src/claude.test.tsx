/**
 * The row's drawing and its controls, mounted the way the engine mounts them: no real session, no
 * Claude menu, and no git. Each control presses the canonical command and nothing else, and the
 * row says the same thing on the desktop app as on the terminal.
 *
 * The site is `PromptHint`, which the engine draws on the terminal and the desktop app; the VS Code
 * extension draws no such site, so there is nothing there to check.
 */
import { DETACH } from "@agents/launch/apps.ts";
import type { On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";

const CWD = "/work/orders-api";
const HOME = "/home/reader";
const MODEL = "claude-sonnet-5-5";

/** What the engine passes to a `ui.render` hook for the prompt's hint line. */
const HINT = {
  plugin: "footer",
  component: "PromptHint",
  requestId: "footer",
  props: { isDraft: false, isWorking: false, hint: "? for shortcuts" },
} as const;

/** `git status --porcelain=v2 --branch` on `branch`. */
const statusOn = (branch: string) =>
  ["# branch.oid 1111111111111111111111111111111111111111", `# branch.head ${branch}`, ""].join(
    "\n",
  );
const gitStatus = statusOn("feature/footer-row");

/** A session's figures, as `$.session.usage()` answers them: measured, or before the first reply. */
const USAGE = {
  startedAt: 0,
  context: { tokens: 60_000, window: 200_000, percent: 30 },
  rateLimits: [],
  cost: { usd: 0.42 },
};

/**
 * Everything the mod reads from its host, answered as a session would. A test that needs a host
 * that refuses, or answers slowly, leaves that reading out and registers its own stub before the
 * first call on `$`.
 */
function world(
  on: On,
  usage: unknown = USAGE,
  opts: {
    ownCwd?: boolean;
    ownModel?: boolean;
    ownWatch?: boolean;
    env?: Record<string, string>;
    /** What `gh pr view` prints for the branch; absent, it has no pull request. */
    prView?: string;
    /** The files under `.git`, by path from `/work/orders-api/.git`, as the host reads them. */
    gitFiles?: Record<string, string>;
    /** Gates the nth `gh` run waits on before it answers: a lookup the test holds in flight. */
    ghGates?: Promise<void>[];
  } = {},
) {
  const commands: string[] = [];
  /** Every program the mod ran, but git: `gh pr view` and the opener. */
  const runs: (readonly string[])[] = [];
  /** Every git the mod ran. */
  const gits: (readonly string[])[] = [];
  const git = { status: gitStatus };
  let ghRuns = 0;
  const clock = mock.clock(on);
  mock.env(on, { HOME, ...opts.env });
  if (!opts.ownCwd) on("session.cwd", () => ({ value: CWD }));
  if (!opts.ownModel) on("session.model", () => ({ value: MODEL }));
  on("session.usage", () => ({ value: usage }));
  if (opts.gitFiles) {
    const files = opts.gitFiles;
    on("fs.exists", (_$, e) => ({ value: e.path in files }));
    on("fs.read", (_$, e) => ({ value: files[e.path] ?? "" }));
  }
  on("process.run", async (_$, e) => {
    if (e.argv[0] !== "git") runs.push(e.argv);
    else gits.push(e.argv);
    if (e.argv[0] === "gh") await opts.ghGates?.[ghRuns++];
    if (e.argv.includes("rev-parse"))
      return {
        value: {
          exitCode: 0,
          stdout: `${CWD}/.git\n`,
          stderr: "",
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      };
    const none = e.argv[0] === "gh" && opts.prView === undefined;
    return {
      value: {
        exitCode: none ? 1 : 0,
        stdout:
          e.argv[0] === "git"
            ? git.status
            : e.argv[0] === "gh"
              ? (opts.prView ?? "")
              : e.argv[0] === "uname"
                ? "Linux\n"
                : "",
        stderr: none ? "no pull requests found for branch\n" : "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("command.run", (_$, e) => {
    commands.push(e.command);
    return { value: undefined };
  });
  // The branch has no pull request: `gh pr checks --watch` says so and ends, as the real one does.
  if (!opts.ownWatch) {
    const noPr = [{ stream: "stderr" as const, text: "no pull requests found for branch\n" }];
    on("process.open", () => ({ value: { pid: 1 } }));
    on("process.read", () => ({ value: noPr.shift() ?? { exit: { code: 1, signal: null } } }));
  }
  on("session.start", () => ({ cwd: CWD }));
  return { commands, clock, runs, git, gits };
}

test("the row says the model, the effort and the checkout on the terminal", async ($, on) => {
  const { commands } = world(on);
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /orders-api/ })).toBeDefined();
  // The readings the host reported, and nothing it did not.
  expect(await ui.find({ type: "Text", text: /30% \/ 200k/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /\$0\.42/ })).toBeDefined();

  // Each control is the canonical command, pressed on its own.
  for (const [hit, command] of [
    ["model", "model"],
    ["path", "open"],
    ["branch", "git"],
  ] as const) {
    await ui.press({ key: hit });
    expect(commands.at(-1)).toBe(command);
  }
  // The effort chip is absent until a turn reports a level, so nothing is pressed there.
  expect(commands).toEqual(["model", "open", "git"]);
  await ui.unmount();
});

test("git is asked without its optional locks, and for its directory once", async ($, on) => {
  const { gits, clock } = world(on, USAGE, { gitFiles: {} });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await clock.advance(4000);
  expect(gits.length).toBeGreaterThan(2);
  for (const argv of gits)
    expect(argv.slice(0, 4)).toEqual(["git", "--no-optional-locks", "-C", CWD]);
  expect(gits.filter((argv) => argv.includes("rev-parse"))).toHaveLength(1);
});

test("a rebase in progress is drawn on the branch, with its step", async ($, on) => {
  world(on, USAGE, {
    gitFiles: {
      [`${CWD}/.git/rebase-merge`]: "",
      [`${CWD}/.git/rebase-merge/msgnum`]: "2\n",
      [`${CWD}/.git/rebase-merge/end`]: "5\n",
    },
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /rebase 2\/5/ })).toBeDefined();
  await ui.unmount();
});

test("a turn's own report names the effort, and the chip opens the effort control", async ($, on) => {
  const { commands } = world(on);
  // What a request asked for reaches a mod only as the turn's step goes out.
  on("turn.step", async function* (_$, e) {
    yield { kind: "text", index: 0, text: "ok" };
    return {
      turnId: e.turnId,
      index: e.index,
      answer: "ok",
      toolUses: [],
      stopReason: "end_turn",
      usage: null,
    };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const stream = $.turn.step({
    turnId: "t",
    index: 0,
    model: MODEL,
    effort: "medium",
    messageCount: 1,
  });
  let step = await stream.next();
  while (step.done !== true) step = await stream.next();

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /medium/ })).toBeDefined();
  await ui.press({ key: "effort" });
  expect(commands).toEqual(["effort"]);
  await ui.unmount();
});

test("a subagent's request leaves the session's model and effort on the row", async ($, on) => {
  world(on);
  on("turn.step", async function* (_$, e) {
    yield { kind: "text", index: 0, text: "ok" };
    return {
      turnId: e.turnId,
      index: e.index,
      answer: "ok",
      toolUses: [],
      stopReason: "end_turn",
      usage: null,
    };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const step = async (event: { model: string; effort: string; agentId?: string }) => {
    const stream = $.turn.step({ turnId: "t", index: 0, messageCount: 1, ...event });
    let next = await stream.next();
    while (next.done !== true) next = await stream.next();
  };
  await step({ model: MODEL, effort: "high" });
  // A subagent on another model and effort, as a background worker runs.
  await step({ model: "claude-haiku-5-5", effort: "medium", agentId: "worker" });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /high/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /haiku/ })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /medium/ })).toBeUndefined();
  await ui.unmount();
});

test("a conversation that ends takes its effort with it, and the next one's row says nothing stale", async ($, on) => {
  world(on);
  on("turn.step", async function* (_$, e) {
    yield { kind: "text", index: 0, text: "ok" };
    return {
      turnId: e.turnId,
      index: e.index,
      answer: "ok",
      toolUses: [],
      stopReason: "end_turn",
      usage: null,
    };
  });
  // What `next(e)` resolves to when the conversation ends, as the engine answers it.
  on("session.end", (_$, e) => ({ sessionId: e.sessionId }));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const step = async () => {
    const stream = $.turn.step({
      turnId: "t",
      index: 0,
      model: MODEL,
      effort: "medium",
      messageCount: 1,
    });
    let next = await stream.next();
    while (next.done !== true) next = await stream.next();
  };
  await step();
  const before = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await before.find({ type: "Text", text: /medium/ })).toBeDefined();
  await before.unmount();

  // `/clear` and a resume end the conversation without a `session.start`: only a turn reports an
  // effort, so the level the old one asked for must not stand in for the new one's.
  await $.session.end({ reason: "clear", sessionId: "ended" });

  const after = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await after.find({ type: "Text", text: /medium/ })).toBeUndefined();
  // The model and the checkout are the process's, and stay.
  expect(await after.find({ type: "Text", text: MODEL })).toBeDefined();
  expect(await after.find({ type: "Text", text: "feature/footer-row" })).toBeDefined();
  await after.unmount();
});

test("the row holds its words at 70 columns, and the desktop app draws it too", async ($, on) => {
  world(on);
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  for (const [surface, columns, rows] of [
    ["terminal", 70, 24],
    ["desktop", 160, 45],
  ] as const) {
    const ui = await $.ui.mount({ ...HINT, surface, viewport: { columns, rows } });
    // The model and the checkout are what the row is for, so a narrow row keeps them.
    expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
    expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeDefined();
    await ui.unmount();
  }
});

test("an expired prompt cache says `cache cold`", async ($, on) => {
  world(on, { ...USAGE, promptCache: { isWarm: false, expiresAt: 1 } });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: "cache cold" })).toBeDefined();
  await ui.unmount();
});

test("a warm cache says nothing", async ($, on) => {
  world(on, { ...USAGE, promptCache: { isWarm: true, expiresAt: 1_000_000 } });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /cache cold/ })).toBeUndefined();
  await ui.unmount();
});

test("without a reading the row leaves the context and the cost out rather than zeroing them", async ($, on) => {
  // A session before its first reply, and a host with no cost ledger.
  world(on, { startedAt: 0, context: { window: 200_000 }, rateLimits: [] });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /% \/ 200k/ })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /\$0/ })).toBeUndefined();
  await ui.unmount();
});

/** A local wall clock for an instant, read through the platform's own formatting. */
const clockOf = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

test("the first frame comes before the session starts, and asks for the row itself", async ($, on) => {
  world(on);
  // Nothing has fired `session.start`: this is the frame the engine draws at startup (measured on
  // both versions). The row knows nothing yet, and says nothing it would have to take back.
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: "no model" })).toBeUndefined();

  // The frame asked for the row itself, and draws the answer: the model and the checkout are on
  // screen with no `session.start` at all, and with no `no model` standing in meanwhile. The
  // branch is the session's own to read (a frame runs no git), and comes with its start.
  expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /orders-api/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeUndefined();
  await ui.unmount();
});

test("a session's own start redraws a row that was drawn before it", async ($, on) => {
  world(on, { startedAt: 0, context: { window: 200_000 }, rateLimits: [] });
  // The checkout the session actually runs in, which the call would answer; the event carries it.
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeUndefined();

  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  // No remount: the same drawing now says what the hook read.
  expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /orders-api/ })).toBeDefined();
  await ui.unmount();
});

test("a host that refuses a reading is asked again, and the row keeps what it had meanwhile", async ($, on) => {
  const { clock } = world(on, USAGE, { ownModel: true });
  let asked = 0;
  // The first answers are refused, as a host that has not finished starting does; the next lands.
  on("session.model", () => {
    asked += 1;
    return asked <= 2 ? { deny: "not ready" } : { value: MODEL };
  });
  const logged: string[] = [];
  on("ui.log", (_$, e) => {
    logged.push(e.text);
    return { value: undefined };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  // A refusal is not a reading: nothing stands in for the model, and the checkout is still there.
  expect(await ui.find({ type: "Text", text: MODEL })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeDefined();
  expect(logged.some((line) => line.includes("session.model refused"))).toBe(true);
  await ui.unmount();

  // The next frame asks again — the session's timer is one, its next draw is another — and the row
  // says the model once the host answers.
  await clock.advance(2000);
  const again = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await again.find({ type: "Text", text: MODEL })).toBeDefined();
  await again.unmount();
});

test("a host that answers an empty model is asked again, so the row is not empty until a turn", async ($, on) => {
  const { clock } = world(on, USAGE, { ownModel: true });
  // The model is resolved a moment after the session starts, and the host's first answer is the
  // empty word it has until then — an answer, not a refusal, so nothing throws.
  let asked = 0;
  on("session.model", () => ({ value: asked++ === 0 ? "" : MODEL }));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: "no model" })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: MODEL })).toBeUndefined();
  await ui.unmount();

  // An empty word is not a reading either: the poll asks again, and the row says what it now knows
  // without waiting for a turn.
  await clock.advance(2000);
  const again = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await again.find({ type: "Text", text: MODEL })).toBeDefined();
  await again.unmount();
});

test("the checkout is drawn from the start event's own cwd before the call answers", async ($, on) => {
  // A host whose call answers nothing: only the event knows the directory.
  world(on, USAGE, { ownCwd: true });
  on("session.cwd", () => ({ deny: "not ready" }));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /orders-api/ })).toBeDefined();
  await ui.unmount();
});

/** A worktree the session moves into, as EnterWorktree takes it there. */
const WORKTREE = "/work/worktrees/orders-api/fix-row";

test("a session that moved to a worktree is drawn there at the next poll, with its branch", async ($, on) => {
  const { clock, git, gits } = world(on, USAGE, { ownCwd: true, gitFiles: {} });
  let cwd = CWD;
  on("session.cwd", () => ({ value: cwd }));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /orders-api/ })).toBeDefined();

  cwd = WORKTREE;
  git.status = statusOn("fix-row");
  await clock.advance(2000);
  expect(await ui.find({ type: "Text", text: /fix-row/ })).toBeDefined();
  expect(gits.at(-1)?.slice(0, 4)).toEqual(["git", "--no-optional-locks", "-C", WORKTREE]);
  await ui.unmount();
});

test("EnterWorktree moves the row at once, without waiting for the poll", async ($, on) => {
  const { git, gits } = world(on, USAGE, { ownCwd: true, gitFiles: {} });
  let cwd = CWD;
  on("session.cwd", () => ({ value: cwd }));
  on("tool.call", { tool: "EnterWorktree" }, () => {
    cwd = WORKTREE;
    git.status = statusOn("fix-row");
    return { result: {} as never, text: `Switched to ${WORKTREE}` };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });

  await $.tool.call({ tool: "EnterWorktree", name: "fix-row" });
  expect(gits.at(-1)?.slice(0, 4)).toEqual(["git", "--no-optional-locks", "-C", WORKTREE]);
  expect(await ui.find({ type: "Text", text: /fix-row/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: "feature/footer-row" })).toBeUndefined();
  await ui.unmount();
});

/** A usage report with a plan's windows, as `$.session.usage()` answers them. */
const planUsage = (rateLimits: unknown[]) => ({
  startedAt: 0,
  context: { tokens: 60_000, window: 200_000, percent: 30 },
  rateLimits,
  cost: { usd: 0.42 },
});

/** A machine's own words, in the file `$CLAUDE_FOOTER_CONFIG` names. */
const CONFIG_FILE = "/home/reader/.config/agents/footer.json";
const MACHINE = { CLAUDE_FOOTER_CONFIG: CONFIG_FILE };
/** What the named file holds: a document, or the text of one that does not parse. */
const documentFile = (on: On, document: unknown) => {
  on("fs.read", (_$, e) => {
    // The mod reads its config, and the files git leaves under `.git`, none of which is here.
    if (e.path.startsWith(`${CWD}/.git/`)) return { value: "" };
    expect(e.path).toBe(CONFIG_FILE);
    return { value: typeof document === "string" ? document : JSON.stringify(document) };
  });
};

test("a configured profile leads the row, and a plan's windows warn at the configured fill", async ($, on) => {
  world(
    on,
    planUsage([
      { kind: "five_hour", percentUsed: 82.4, resetsAt: "2026-11-30T18:00:00Z" },
      { kind: "seven_day", percentUsed: 70 },
    ]),
    { env: MACHINE },
  );
  documentFile(on, { profile: "work", fast: true, limits: { warn: 70 } });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  // The badge is the machine's word for the account, ahead of what is answering.
  expect(await ui.find({ type: "Text", text: "work" })).toBeDefined();
  // The five-hour window says when a person can spend again, in their own wall clock.
  expect(
    await ui.find({ type: "Text", text: new RegExp(`5h 82% ↻${clockOf("2026-11-30T18:00:00Z")}`) }),
  ).toBeDefined();
  expect(await ui.find({ type: "Text", text: "7d 70%" })).toBeDefined();
  // Fast mode is a reading no mods API reports, so the configured word draws nothing at all.
  expect(await ui.find({ type: "Text", text: /fast/ })).toBeUndefined();
  await ui.unmount();
});

test("a window under the threshold, or a gateway's spend limit, draws no warning", async ($, on) => {
  world(
    on,
    planUsage([
      { kind: "five_hour", percentUsed: 69 },
      { kind: "spend_limit", percentUsed: 99 },
    ]),
    { env: MACHINE },
  );
  documentFile(on, { profile: "work", limits: { warn: 70 } });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /5h / })).toBeUndefined();
  // A spend limit is one API account's estimate, not a plan window.
  expect(await ui.find({ type: "Text", text: /99%/ })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /7d / })).toBeUndefined();
  await ui.unmount();
});

test("a measured zero is drawn under a threshold of zero, and a window the host never sent is not", async ($, on) => {
  // The weekly window is absent, which is not a zero; the five-hour one is a real 0%.
  world(on, planUsage([{ kind: "five_hour", percentUsed: 0 }]), { env: MACHINE });
  documentFile(on, { limits: { warn: 0 } });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /^5h 0%/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /7d / })).toBeUndefined();
  await ui.unmount();
});

test("the neutral row says none of it when no machine names a document", async ($, on) => {
  // `world` answers `HOME` only, so `$CLAUDE_FOOTER_CONFIG` is unset: no document, no badge.
  world(on, planUsage([{ kind: "five_hour", percentUsed: 95 }]));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /5h / })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /^work$/ })).toBeUndefined();
  await ui.unmount();
});

test("a document that does not parse costs the word it configures, and says so in the debug log", async ($, on) => {
  world(on, USAGE, { env: MACHINE });
  documentFile(on, '{"profile": "work", "limits": {"warn": 700}}');
  const logged: string[] = [];
  on("ui.log", (_$, e) => {
    logged.push(e.text);
    return { value: undefined };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  // The profile still parses and is drawn; the threshold is refused and no window is warned about.
  expect(await ui.find({ type: "Text", text: "work" })).toBeDefined();
  expect(logged.some((line) => line.includes("limits.warn"))).toBe(true);
  expect(await ui.find({ type: "Text", text: /% ↻|7d / })).toBeUndefined();
  await ui.unmount();
});

test("a badge the machine wrote as a long, unsafe word stays one bounded row", async ($, on) => {
  world(on, USAGE, { env: MACHINE });
  // Somebody else's text: a control sequence and more than a row can hold.
  documentFile(on, { profile: `\u001b[2J\u0007${"a-very-long-profile ".repeat(20)}` });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  for (const columns of [70, 112, 160, 240]) {
    const ui = await $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns, rows: 45 } });
    // The row keeps its own width, none of the text carries an escape, and the model survives.
    const badge = await ui.find({ type: "Text", text: /a-very-long-profile/ });
    if (badge) expect(JSON.stringify(badge)).not.toContain("\\u001b");
    expect(await ui.find({ type: "Text", text: MODEL })).toBeDefined();
    await ui.unmount();
  }
});

/**
 * One held child's output, handed over by the test a piece at a time: each read waits for the test
 * to give it a piece, and the test waits for the mod to ask again, so what a piece changed has been
 * read and drawn by then, with no timer.
 */
function paced() {
  const asks: { give: (piece: unknown) => void; fail: (error: Error) => void }[] = [];
  let wake = () => {};
  const asked = async () => {
    while (asks.length === 0) await new Promise<void>((resolve) => (wake = resolve));
  };
  return {
    read: () =>
      new Promise<unknown>((give, fail) => {
        asks.push({ give, fail });
        wake();
      }),
    /** Waits for the mod to ask for a piece, and hands it this one. */
    give: async (piece: unknown) => {
      await asked();
      asks.shift()!.give(piece);
    },
    /** Resolves once the mod asks for its next piece: everything before it was read. */
    asked,
    /** Ends the read that waits, as the engine ends a closed token. */
    end: () => asks.shift()?.fail(new Error("the token is closed")),
  };
}

/**
 * The held `gh pr checks --watch` children the mod opens, in order, each paced; `calls` has the
 * opens and closes in the order asked. `refuse` is a machine without `gh`; `closeEnds` has a close
 * end the waiting read as the engine does, where without it a piece can still come late.
 */
function heldChildren(on: On, opts: { refuse?: boolean; closeEnds?: boolean } = {}) {
  const calls: string[] = [];
  const children: ReturnType<typeof paced>[] = [];
  const byToken = new Map<string, ReturnType<typeof paced>>();
  const closed: ReturnType<typeof paced>[] = [];
  const childOf = (token: unknown) => {
    const key = JSON.stringify(token);
    if (!byToken.has(key)) byToken.set(key, children[byToken.size]!);
    return byToken.get(key)!;
  };
  on("process.open", (_$, e) => {
    calls.push(`open ${e.argv.join(" ")}`);
    if (opts.refuse) return { deny: "spawn gh ENOENT" };
    children.push(paced());
    return { value: { pid: 4000 + children.length } };
  });
  on("process.read", async (_$, e) => ({ value: (await childOf(e.token).read()) as never }));
  on("process.close", (_$, e) => {
    calls.push("close");
    closed.push(childOf(e.token));
    if (opts.closeEnds) childOf(e.token).end();
    return { value: undefined };
  });
  return { calls, children, closed };
}

const OPEN = "open gh pr checks --watch";
const table = (...lines: string[]) => ({ stream: "stdout", text: `${lines.join("\n")}\n` });

test("the branch's checks are drawn as they finish, from one held `gh pr checks --watch`", async ($, on) => {
  const { calls, children } = heldChildren(on);
  const { clock } = world(on, USAGE, { ownWatch: true });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const mount = () =>
    $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });

  let ui = await mount();
  expect(await ui.find({ type: "Text", text: /1\/2|✓/ })).toBeUndefined();
  await ui.unmount();

  const watch = children[0]!;
  await watch.give(
    table("build\tpending\t0\thttps://x.invalid/1", "lint\tpass\t1s\thttps://x.invalid/2"),
  );
  await watch.asked();
  ui = await mount();
  expect(await ui.find({ type: "Text", text: / 1\/2$/ })).toBeDefined();
  await ui.unmount();

  await watch.give(
    table("build\tpass\t9s\thttps://x.invalid/1", "lint\tpass\t1s\thttps://x.invalid/2"),
  );
  await watch.asked();
  ui = await mount();
  expect(await ui.find({ type: "Text", text: / ✓$/ })).toBeDefined();
  await ui.unmount();
  await watch.give({ exit: { code: 0, signal: null } });
  // One watch a branch: the clock's polls after it ended do not start a second, and the child that
  // ended is closed once.
  await clock.advance(4000);
  expect(calls).toEqual([OPEN, "close"]);
});

test("a press on a failed mark opens that check's address, with the opener and no shell", async ($, on) => {
  const { children } = heldChildren(on);
  const { runs, commands } = world(on, USAGE, { ownWatch: true });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await children[0]!.give(
    table(
      "build\tfail\t9s\thttps://x.invalid/run/9",
      "lint\tfail\t1s\thttps://x.invalid/run/2",
      "test\tpass\t1s\thttps://x.invalid/run/3",
    ),
  );
  await children[0]!.asked();

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: / ✗2$/ })).toBeDefined();
  await ui.press({ key: "checks" });
  expect(runs.at(-1)).toEqual([...DETACH, "xdg-open", "https://x.invalid/run/9"]);
  // The rest of the block is still the branch's own control.
  await ui.press({ key: "branch" });
  expect(commands).toEqual(["git"]);
  await ui.unmount();
});

test("with a pull request the row shows its glyph, and a press on a passing mark opens its checks page", async ($, on) => {
  const { children } = heldChildren(on);
  const { runs, git } = world(on, USAGE, {
    ownWatch: true,
    prView: JSON.stringify({
      url: "https://github.com/acme/orders-api/pull/7",
      number: 7,
      state: "OPEN",
    }),
  });
  // A branch that was never pushed has no pull request to look up.
  git.status = statusAt("1");
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await children[0]!.give(table("build\tpass\t9s\thttps://x.invalid/run/1"));
  await children[0]!.asked();

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: // })).toBeDefined();
  await ui.press({ key: "checks" });
  expect(runs.at(-1)).toEqual([
    ...DETACH,
    "xdg-open",
    "https://github.com/acme/orders-api/pull/7/checks",
  ]);
  await ui.unmount();
});

test("a pull request's answer that comes back after the branch moved is not drawn on the new branch", async ($, on) => {
  heldChildren(on);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  // The first lookup is held in flight; the second, for the new branch, never answers.
  const { clock, git } = world(on, USAGE, {
    ownWatch: true,
    prView: JSON.stringify({
      url: "https://github.com/acme/orders-api/pull/7",
      number: 7,
      state: "OPEN",
    }),
    ghGates: [held, new Promise<void>(() => {})],
  });
  git.status = statusAt("1");
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  git.status = statusAt("2").replaceAll("feature/footer-row", "feature/other");
  await clock.advance(2000);
  release();
  await clock.advance(100);
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /feature\/other/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /\uf407/ })).toBeUndefined();
  await ui.unmount();
});

for (const [what, url] of [
  ["not https", "http://x.invalid/run/9"],
  ["holding a bidi override", "https://x.invalid/‮exe.gnp"],
  ["holding a zero-width space", "https://x.invalid/​run"],
] as const)
  test(`a failing check's address ${what} is never opened`, async ($, on) => {
    const { children } = heldChildren(on);
    const { runs } = world(on, USAGE, { ownWatch: true });
    await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
    await children[0]!.give(table(`build\tfail\t9s\t${url}`));
    await children[0]!.asked();

    const ui = await $.ui.mount({
      ...HINT,
      surface: "terminal",
      viewport: { columns: 160, rows: 45 },
    });
    expect(await ui.find({ type: "Text", text: / ✗1$/ })).toBeDefined();
    // The mark is no control of its own: there is nothing it may open.
    await ui.press({ key: "checks" }).catch(() => undefined);
    expect(runs.filter((argv) => argv[0] !== "gh")).toEqual([]);
    await ui.unmount();
  });

test("without gh the row is unchanged, says no error, and the watch is not asked for again", async ($, on) => {
  const { calls } = heldChildren(on, { refuse: true });
  const { clock } = world(on, USAGE, { ownWatch: true });
  const toasts: unknown[] = [];
  on("ui.toast", (_$, e) => {
    toasts.push(e);
    return { value: undefined };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  const before = (await ui.find({ type: "Text", text: /footer-row/ }))?.text;
  await clock.advance(10_000);
  const after = (await ui.find({ type: "Text", text: /footer-row/ }))?.text;
  expect(before).toBeDefined();
  expect(after).toBe(before);
  expect(after).not.toMatch(/✗|✓|\d\/\d/);
  expect(toasts).toEqual([]);
  expect(calls).toEqual([OPEN]);
  await ui.unmount();
});

test("a read that fails while the child lives closes its token, draws nothing, and the next branch starts one child", async ($, on) => {
  const { calls, children, closed } = heldChildren(on);
  const { clock, git } = world(on, USAGE, { ownWatch: true });
  const toasts: unknown[] = [];
  on("ui.toast", (_$, e) => {
    toasts.push(e);
    return { value: undefined };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const first = children[0]!;
  await first.asked();
  first.end();
  await clock.advance(2000);
  expect(calls).toEqual([OPEN, "close"]);
  expect(closed).toEqual([first]);

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  const row = (await ui.find({ type: "Text", text: /footer-row/ }))?.text;
  expect(row).toBeDefined();
  expect(row).not.toMatch(/✗|✓|\d\/\d/);
  expect(toasts).toEqual([]);
  await ui.unmount();

  git.status = statusOn("feature/other");
  await clock.advance(2000);
  expect(calls).toEqual([OPEN, "close", OPEN]);
  expect(children).toHaveLength(2);
});

test("a branch switch closes the held child first, and its late piece does not overwrite the new branch's checks", async ($, on) => {
  const { calls, children } = heldChildren(on);
  const { clock, git } = world(on, USAGE, { ownWatch: true });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const mount = () =>
    $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });
  const old = children[0]!;
  await old.give(
    table("build\tpending\t0\thttps://x.invalid/1", "lint\tpass\t1s\thttps://x.invalid/2"),
  );
  await old.asked();

  git.status = statusOn("feature/other");
  await clock.advance(2000);
  expect(calls).toEqual([OPEN, "close", OPEN]);
  // The old branch's mark went with it.
  let ui = await mount();
  expect(await ui.find({ type: "Text", text: /1\/2/ })).toBeUndefined();
  await ui.unmount();

  const fresh = children[1]!;
  await fresh.give(
    table("deploy\tpending\t0\thttps://x.invalid/3", "smoke\tpending\t0\thttps://x.invalid/4"),
  );
  await fresh.asked();
  // The closed child's last words, arriving after the new watch has drawn: the frame asked for
  // next comes after them.
  await old.give(
    table("build\tfail\t9s\thttps://x.invalid/1", "lint\tpass\t1s\thttps://x.invalid/2"),
  );
  ui = await mount();
  expect(await ui.find({ type: "Text", text: / 0\/2$/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /✗/ })).toBeUndefined();
  await ui.unmount();
});

test("a watch closed for a new branch is not logged as gh refusing", async ($, on) => {
  const { calls } = heldChildren(on, { closeEnds: true });
  const { clock, git } = world(on, USAGE, { ownWatch: true });
  const logged: string[] = [];
  on("ui.log", (_$, e) => {
    logged.push(e.text);
    return { value: undefined };
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  git.status = statusOn("feature/other");
  await clock.advance(2000);
  expect(calls).toEqual([OPEN, "close", OPEN]);
  expect(logged.filter((line) => line.includes("refused"))).toEqual([]);
});

/** `git status --porcelain=v2 --branch` with an upstream: `ab` is git's count against it, absent once it is gone. */
const statusAt = (oid: string, ab: string | null = "+0 -0") =>
  [
    `# branch.oid ${oid.repeat(40)}`,
    "# branch.head feature/footer-row",
    "# branch.upstream origin/feature/footer-row",
    ...(ab === null ? [] : [`# branch.ab ${ab}`]),
    "",
  ].join("\n");
const NO_CHECKS = {
  stream: "stderr",
  text: "no checks reported on the 'feature/footer-row' branch\n",
};
const ENDED = (code: number) => ({ exit: { code, signal: null } });

test("a watch that finds no checks right after a push is started again, a few times and no more", async ($, on) => {
  const { calls, children } = heldChildren(on);
  const { clock, git } = world(on, USAGE, { ownWatch: true });
  git.status = statusAt("1");
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await children[0]!.give(table("build\tpass\t9s\thttps://x.invalid/1"));
  await children[0]!.give(ENDED(0));
  await clock.advance(2000);
  expect(calls).toEqual([OPEN, "close"]);

  // The push: the upstream holds a new commit, and GitHub has attached no check to it yet.
  git.status = statusAt("2");
  await clock.advance(2000);
  expect(calls.filter((call) => call === OPEN)).toHaveLength(2);
  await children[1]!.give(NO_CHECKS);
  await children[1]!.give(ENDED(1));
  await clock.advance(4000);
  expect(calls.filter((call) => call === OPEN)).toHaveLength(2);
  await clock.advance(2000);
  expect(calls.filter((call) => call === OPEN)).toHaveLength(3);

  // The second try finds them, and the mark is drawn.
  await children[2]!.give(table("build\tpending\t0\thttps://x.invalid/2"));
  await children[2]!.asked();
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: / 0\/1$/ })).toBeDefined();
  await ui.unmount();
});

test("a watch that keeps finding no checks after a push gives up after its tries", async ($, on) => {
  const { calls, children } = heldChildren(on);
  const { clock, git } = world(on, USAGE, { ownWatch: true });
  git.status = statusAt("1");
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await children[0]!.give(ENDED(1));
  git.status = statusAt("2");
  await clock.advance(2000);
  for (let child = 1; child < 12; child++) {
    if (!children[child]) break;
    await children[child]!.give(ENDED(1));
    await clock.advance(40_000);
  }
  // The branch's own, the push's, and one for each of the three waits.
  expect(calls.filter((call) => call === OPEN)).toHaveLength(5);
});

test("a commit on a branch whose upstream is gone is not read as a push", async ($, on) => {
  const { calls, children } = heldChildren(on);
  const { clock, git } = world(on, USAGE, { ownWatch: true });
  // A merged pull request's branch after `git fetch --prune`: an upstream is named, nothing counted.
  git.status = statusAt("1", null);
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await children[0]!.give(table("build\tpass\t9s\thttps://x.invalid/1"));
  await children[0]!.give(ENDED(0));
  for (const oid of ["2", "3"]) {
    git.status = statusAt(oid, null);
    await clock.advance(2000);
  }
  expect(calls).toEqual([OPEN, "close"]);
});

test("the host is asked which system it is once, however often the mark is pressed", async ($, on) => {
  const { children } = heldChildren(on);
  const { runs } = world(on, USAGE, { ownWatch: true });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  await children[0]!.give(table("build\tfail\t9s\thttps://x.invalid/run/9"));
  await children[0]!.asked();
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  for (let press = 0; press < 3; press++) await ui.press({ key: "checks" });
  expect(runs.filter((argv) => argv[0] === "uname")).toHaveLength(1);
  expect(runs.filter((argv) => argv.includes("xdg-open"))).toHaveLength(3);
  await ui.unmount();
});

/** The band as core hands it over once each plugin's row settled. */
const bandOf = (columns: number, surface: "terminal" | "desktop" | "vscode" = "terminal") =>
  ({
    plugin: "footer",
    component: "AbovePromptList",
    requestId: "band",
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: columns - 4,
      scroll: { offset: 0, bodyRows: 10 },
      view: {},
      rows: ["docfix", "spellfix", "answer"].map((plugin) => ({
        plugin,
        tree: { type: "Text" as const, props: {}, children: [`${plugin}'s row`] },
      })),
    },
    surface,
    viewport: { columns, rows: 45 },
  }) as const;

test("a notice another plugin published is drawn, and that plugin's row above the prompt is left out while it is", async ($, on) => {
  const { commands } = world(on);
  const said: Record<string, unknown> = { docfix: { text: "docs 2", role: "warning" } };
  on("state.get", { key: "footer" }, (_$, e) => ({
    value: { value: (said[e.plugin] ?? null) as null, version: 1 },
  }));
  let stacked: string[] = [];
  on("ui.render", { component: "AbovePromptList", plugin: "*" }, (_$, e) => {
    stacked = e.props.rows.map((r) => r.plugin);
    return { type: "Box", props: {}, children: [] };
  });
  const rows = async (...at: Parameters<typeof bandOf>) => {
    await (await $.ui.mount(bandOf(...at))).unmount();
    return stacked;
  };
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  for (const surface of ["terminal", "desktop"] as const) {
    const ui = await $.ui.mount({ ...HINT, surface, viewport: { columns: 160, rows: 45 } });
    expect(await ui.find({ type: "Text", text: "docs 2" })).toBeDefined();
    // Its plugin answers the press; with none to, nothing is run in its place.
    await ui.press({ key: "notice:docfix" });
    await ui.unmount();
    expect(await rows(160, surface)).toEqual(["spellfix", "answer"]);
  }
  expect(commands).toEqual([]);

  // No room for it in the row, and no row at all in VS Code: the band keeps what it had.
  const narrow = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 30, rows: 45 },
  });
  expect(await narrow.find({ type: "Text", text: "docs 2" })).toBeUndefined();
  await narrow.unmount();
  expect(await rows(30)).toEqual(["docfix", "spellfix", "answer"]);
  expect(await rows(160, "vscode")).toEqual(["docfix", "spellfix", "answer"]);

  said.docfix = null;
  expect(await rows(160)).toEqual(["docfix", "spellfix", "answer"]);
});

test("the row is laid out in the columns the ruler measures, and the band chooses its notices by them", async ($, on) => {
  world(on);
  on("state.get", { key: "footer" }, (_$, e) => ({
    value: {
      value: (e.plugin === "docfix" ? { text: "docs 2", role: "warning" } : null) as null,
      version: 1,
    },
  }));
  let stacked: string[] = [];
  on("ui.render", { component: "AbovePromptList", plugin: "*" }, (_$, e) => {
    stacked = e.props.rows.map((r) => r.plugin);
    return { type: "Box", props: {}, children: [] };
  });
  const band = async () => {
    await (await $.ui.mount(bandOf(160))).unmount();
    return stacked;
  };
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: "docs 2" })).toBeDefined();
  expect(await band()).toEqual(["spellfix", "answer"]);

  // Something beside the prompt takes most of the footer's columns; the window is as wide as ever.
  await ui.resize({ columns: 26, rows: 0, in: "kit-ruler" });
  expect(await ui.find({ type: "Text", text: "docs 2" })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /\$0\.42/ })).toBeUndefined();
  expect(await band()).toEqual(["docfix", "spellfix", "answer"]);

  // It goes, and the row has them back.
  await ui.resize({ columns: 156, rows: 0, in: "kit-ruler" });
  expect(await ui.find({ type: "Text", text: "docs 2" })).toBeDefined();
  expect(await band()).toEqual(["spellfix", "answer"]);

  // A message that is no width changes nothing.
  await ui.post({ columns: "9" }, { in: "kit-ruler" });
  expect(await ui.find({ type: "Text", text: "docs 2" })).toBeDefined();
  await ui.unmount();
});

test("moving to another checkout on the same branch clears stale checks and restarts the watch in the new checkout", async ($, on) => {
  const openedIn: string[] = [];
  const children: ReturnType<typeof paced>[] = [];
  const byToken = new Map<string, ReturnType<typeof paced>>();
  let closes = 0;
  on("process.open", (_$, e) => {
    openedIn.push(e.cwd ?? "");
    const child = paced();
    children.push(child);
    return { value: { pid: 5000 + children.length } };
  });
  on("process.read", async (_$, e) => {
    const key = JSON.stringify(e.token);
    if (!byToken.has(key)) byToken.set(key, children[byToken.size]!);
    return { value: (await byToken.get(key)!.read()) as never };
  });
  on("process.close", () => {
    closes++;
    return { value: undefined };
  });

  const OTHER_CHECKOUT = "/work/other-repo";
  let cwd = CWD;
  const { clock } = world(on, USAGE, { ownCwd: true, ownWatch: true, gitFiles: {} });
  on("session.cwd", () => ({ value: cwd }));
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  await children[0]!.give(table("build\tfail\t4s\thttps://x.invalid/old"));
  await children[0]!.asked();
  let ui = await $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });
  expect(await ui.find({ type: "Text", text: / ✗1$/ })).toBeDefined();
  await ui.unmount();

  // Switch to a different checkout that happens to be on the exact same branch name.
  cwd = OTHER_CHECKOUT;
  await clock.advance(2000);
  expect(closes).toBe(1);
  expect(openedIn).toEqual([CWD, OTHER_CHECKOUT]);

  ui = await $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });
  expect(await ui.find({ type: "Text", text: /✗1/ })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /other-repo/ })).toBeDefined();
  await ui.unmount();
});

test("a stale loadGit answer that lands after a checkout switch does not overwrite the new checkout's branch", async ($, on) => {
  let cwd = CWD;
  let releaseOldGit = () => {};
  const oldGitHeld = new Promise<void>((resolve) => (releaseOldGit = resolve));
  let holdNextOldGit = false;

  mock.clock(on);
  mock.env(on, { HOME });
  on("session.cwd", () => ({ value: cwd }));
  on("session.model", () => ({ value: MODEL }));
  on("session.usage", () => ({ value: USAGE }));
  on("process.open", () => ({ value: { pid: 1 } }));
  on("process.read", () => ({ value: { exit: { code: 1, signal: null } } }));
  on("process.run", async (_$, e) => {
    if (e.argv[0] === "git" && e.argv.includes(CWD) && holdNextOldGit) {
      holdNextOldGit = false;
      await oldGitHeld;
      return {
        value: {
          exitCode: 0,
          stdout: statusOn("stale-old-branch"),
          stderr: "",
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      };
    }
    if (e.argv[0] === "git" && e.argv.includes("rev-parse")) {
      const target = e.argv[3] ?? CWD;
      return {
        value: {
          exitCode: 0,
          stdout: `${target}/.git\n`,
          stderr: "",
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      };
    }
    if (e.argv[0] === "git") {
      const target = e.argv[3] ?? CWD;
      return {
        value: {
          exitCode: 0,
          stdout: statusOn(target === WORKTREE ? "fix-row" : "feature/footer-row"),
          stderr: "",
          isStdoutTruncated: false,
          isStderrTruncated: false,
        },
      };
    }
    return {
      value: {
        exitCode: 1,
        stdout: "",
        stderr: "no pull requests found for branch\n",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("tool.call", { tool: "EnterWorktree" }, () => {
    cwd = WORKTREE;
    return { result: {} as never, text: `Switched to ${WORKTREE}` };
  });
  on("turn.complete", (_$, e) => ({ text: e.answer }));
  on("session.start", () => ({ cwd: CWD }));

  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  // Start a turn.complete that holds `git status` in the old checkout, then switch checkouts.
  holdNextOldGit = true;
  const staleTurn = $.turn.complete({
    turnId: "t1",
    answer: "ok",
    durationMs: 10,
    isAborted: false,
    reason: "answer",
  });
  await $.tool.call({ tool: "EnterWorktree", name: "fix-row" });
  releaseOldGit();
  await staleTurn;

  const ui = await $.ui.mount({
    ...HINT,
    surface: "terminal",
    viewport: { columns: 160, rows: 45 },
  });
  expect(await ui.find({ type: "Text", text: /fix-row/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /stale-old-branch/ })).toBeUndefined();
  await ui.unmount();
});

test("an in-flight loadReadings across session.end cannot resurrect the ended conversation's usage, and absent cost clears stale cost", async ($, on) => {
  let releaseUsage = () => {};
  let holdUsage: Promise<void> | undefined;
  let currentUsage: unknown = USAGE;

  mock.clock(on);
  mock.env(on, { HOME });
  on("session.cwd", () => ({ value: CWD }));
  on("session.model", () => ({ value: MODEL }));
  on("session.usage", async () => {
    const snap = currentUsage;
    if (holdUsage) {
      const gate = holdUsage;
      holdUsage = undefined;
      await gate;
    }
    return { value: snap as never };
  });
  on("turn.start", (_$, e) => ({ turnId: e.turnId }));
  on("session.end", (_$, e) => ({ sessionId: e.sessionId }));
  on("session.measure", (_$, e) => ({ changed: e.changed }));
  on("process.run", (_$, e) => ({
    value: {
      exitCode: e.argv[0] === "git" ? 0 : 1,
      stdout: e.argv.includes("rev-parse") ? `${CWD}/.git\n` : e.argv[0] === "git" ? gitStatus : "",
      stderr: e.argv[0] === "gh" ? "no pull requests found for branch\n" : "",
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }));
  on("process.open", () => ({ value: { pid: 1 } }));
  on("process.read", () => ({ value: { exit: { code: 1, signal: null } } }));
  on("session.start", () => ({ cwd: CWD }));

  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });

  // Hold a turn.start usage read in flight while /clear ends the conversation.
  holdUsage = new Promise<void>((resolve) => (releaseUsage = resolve));
  const inFlight = $.turn.start({ turnId: "t1", text: "hi" });
  await $.session.end({ reason: "clear", sessionId: "ended" });
  releaseUsage();
  await inFlight;

  let ui = await $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });
  expect(await ui.find({ type: "Text", text: /30% \/ 200k/ })).toBeUndefined();
  expect(await ui.find({ type: "Text", text: /\$0\.42/ })).toBeUndefined();
  await ui.unmount();

  // After a session has a cost, a subsequent measure without cost clears stale costUsd.
  await $.session.measure({
    context: { tokens: 60_000, window: 200_000, percent: 30 },
    rateLimits: [],
    cost: { usd: 1.5 },
    changed: ["context", "cost"],
  });
  ui = await $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });
  expect(await ui.find({ type: "Text", text: /\$1\.50/ })).toBeDefined();
  await ui.unmount();

  await $.session.measure({
    context: { tokens: 20_000, window: 200_000, percent: 10 },
    rateLimits: [],
    changed: ["context", "cost"],
  });
  ui = await $.ui.mount({ ...HINT, surface: "terminal", viewport: { columns: 160, rows: 45 } });
  expect(await ui.find({ type: "Text", text: /10% \/ 200k/ })).toBeDefined();
  expect(await ui.find({ type: "Text", text: /\$1\.50/ })).toBeUndefined();
  await ui.unmount();
});

test("a non-finite CLAUDE_FOOTER_POLL_MS falls back to the default poll interval", async ($, on) => {
  const { clock, gits } = world(on, USAGE, {
    env: { CLAUDE_FOOTER_POLL_MS: "Infinity" },
    gitFiles: {},
  });
  await $.session.start({ surface: "terminal", isInteractive: true, cwd: CWD });
  const before = gits.length;
  await clock.advance(2000);
  expect(gits.length).toBeGreaterThan(before);
});
