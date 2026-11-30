/**
 * The row's drawing and its controls, mounted the way the engine mounts them: no real session, no
 * Claude menu, and no git. Each control presses the canonical command and nothing else, and the
 * row says the same thing on the desktop app as on the terminal.
 *
 * The site is `PromptHint`, which the engine draws on the terminal and the desktop app; the VS Code
 * extension draws no such site, so there is nothing there to check.
 */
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

const gitStatus = [
  "# branch.oid 1111111111111111111111111111111111111111",
  "# branch.head feature/footer-row",
  "",
].join("\n");

/** A session's figures, as `$.session.usage()` answers them: measured, or before the first reply. */
const USAGE = {
  startedAt: 0,
  context: { tokens: 60_000, window: 200_000, percent: 30 },
  rateLimits: [],
  cost: { usd: 0.42 },
};

/** Everything the mod reads from its host, answered as a session would. */
function world(on: On, usage: unknown = USAGE) {
  const commands: string[] = [];
  mock.clock(on);
  mock.env(on, { HOME });
  on("session.cwd", () => ({ value: CWD }));
  on("session.model", () => ({ value: MODEL }));
  on("session.usage", () => ({ value: usage }));
  on("process.run", () => ({
    value: {
      exitCode: 0,
      stdout: gitStatus,
      stderr: "",
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }));
  on("command.run", (_$, e) => {
    commands.push(e.command);
    return { value: undefined };
  });
  on("session.start", () => ({ cwd: CWD }));
  return commands;
}

test("the row says the model, the effort and the checkout on the terminal", async ($, on) => {
  const commands = world(on);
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

test("a turn's own report names the effort, and the chip opens the effort control", async ($, on) => {
  const commands = world(on);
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
