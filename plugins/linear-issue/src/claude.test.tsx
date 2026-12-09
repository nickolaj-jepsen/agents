/* oxlint-disable react/forbid-elements -- the stand-in for the host's built-in "You should know" card */
import type { EngineState, On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine, MockClock, Mounted, Plugin } from "claude-code/testing";

import { expectNative } from "@agents/kit-core/paint/checks.tsx";

const BAND = {
  plugin: "linear-issue",
  component: "AbovePrompt",
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
  surface: "terminal",
} as const;

// Stands in for the built-in: a collapsed card, expanded by Learn more, drawn
// as the real one is (each button in a spaced Box, dismiss last).
const YSK: Plugin = {
  name: "cc-plugin-you-should-know",
  tier: "builtin",
  register(on) {
    let view: "collapsed" | "expanded" | "gone" = "collapsed";
    on("ui.render", { component: "AbovePrompt" }, async ($, e) => {
      const { Box, Text, Button } = $.ui.resolve(e);
      const anchor = (await $.env.get("FAKE_ANCHOR")) ?? "Chat in main session";
      // A button a newer card might add, on the digit the Linear button prefers.
      const extra = await $.env.get("FAKE_EXTRA");
      const go = (next: typeof view) => () => {
        view = next;
        $.ui.invalidate("ui.render");
      };
      if (view === "gone") return <Box />;
      if (view === "collapsed") {
        return (
          <Box flexDirection="column">
            <Text>Heads up · Prompt caching makes one-off /ask questions cost more.</Text>
            <Box>
              <Button
                key="Learn more"
                label="Learn more"
                hotkey="1"
                plain
                onPress={go("expanded")}
              />
              <Button
                key="Dismiss"
                label="Dismiss"
                hotkey="0"
                plain
                role="dismiss"
                onPress={go("gone")}
              />
            </Box>
          </Box>
        );
      }
      return (
        <Box flexDirection="column">
          <Text bold>One-off /ask questions now cost more</Text>
          <Text>Saving the cache costs 1.25x, so a question with no follow-up pays 25% more.</Text>
          <Box flexDirection="row">
            <Box marginRight={2}>
              <Button key="Understood" label="Understood" hotkey="1" plain onPress={go("gone")} />
            </Box>
            <Box marginRight={2}>
              <Button key={anchor} label={anchor} hotkey="2" plain onPress={go("gone")} />
            </Box>
            {extra && (
              <Box marginRight={2}>
                <Button key={extra} label={extra} hotkey="3" plain onPress={go("gone")} />
              </Box>
            )}
            <Box marginRight={2}>
              <Button
                key="Dismiss"
                label="Dismiss"
                hotkey="0"
                plain
                role="dismiss"
                onPress={go("collapsed")}
              />
            </Box>
          </Box>
        </Box>
      );
    });
  },
};

const PANE = {
  plugin: "linear-issue",
  component: "Pane",
  requestId: "linear-draft",
  props: {
    title: "Linear draft",
    isFocused: true,
    bodyColumns: 100,
    placement: "inline",
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
  surface: "terminal",
} as const;

type Server = NonNullable<EngineState["servers"]>[number];

const LINEAR_SERVERS: Server[] = [
  { name: "claude.ai Gmail", scope: "user", state: "connected" },
  { name: "claude.ai Linear", scope: "user", state: "connected" },
];
const NO_LINEAR: Server[] = [{ name: "claude.ai Gmail", scope: "user", state: "connected" }];

const DRAFT = {
  team: "MSC",
  title: "Cap get_rate outage latency",
  description: "During an outage one call blocks ~16.5 s.",
  priority: 4,
  labels: ["Bug"],
  search: ["exchange rates"],
};

type Call = { tool: string; args: Record<string, unknown> };
type World = {
  clock: MockClock;
  toasts: string[];
  calls: Call[];
  // Drafting prompts, and duplicate-check prompts.
  prompts: string[];
  checks: string[];
  runs: string[][];
  draft: Record<string, unknown>;
  verdict: Record<string, unknown>;
  servers: Server[];
  /** How many times the session's tool list was asked for. */
  toolLists: number;
  /** Whether the engine records the pane as holding the keyboard, as `ui.panes` would say. */
  isFocused: (id: string) => boolean;
};

const usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

/** Stands in for the engine beneath both plugins. */
function world(
  on: On,
  servers: Server[] = LINEAR_SERVERS,
  env: Record<string, string> = {},
  /** The engine records an open's focus this long after the open resolved; by default at once. */
  lateMs = 0,
): World {
  const w: World = {
    clock: mock.clock(on),
    toasts: [],
    calls: [],
    prompts: [],
    checks: [],
    runs: [],
    draft: DRAFT,
    verdict: { duplicate: null },
    servers,
    toolLists: 0,
    isFocused: (id) => focus.pane === id && w.clock.now() >= focus.from,
  };
  const focus = { pane: null as string | null, from: 0 };
  mock.store(on);
  mock.env(on, env);
  // The engine's own record of the session's MCP servers.
  on("state.get", { plugin: "engine", key: "servers" }, () => ({
    value: { value: w.servers, version: 1 },
  }));
  on("tool.list", () => {
    w.toolLists++;
    return { value: [] };
  });
  on("ui.toast", (_, e) => {
    w.toasts.push(e.text);
    return { value: undefined };
  });
  // The engine's record of the panes it has up.
  const up = new Set<string>();
  on("ui.open", (_$, e) => {
    up.add(e.id);
    if (e.focus) {
      focus.pane = e.id;
      focus.from = w.clock.now() + lateMs;
    }
    return { value: { isPlaced: true } };
  });
  on("ui.close", (_$, e) => {
    up.delete(e.id);
    return { value: undefined };
  });
  on("ui.panes", () => ({
    value: [...up].map((id) => ({
      id,
      title: id,
      isShown: true,
      isFocused: w.isFocused(id),
      isPlaced: true,
    })),
  }));
  on("ui.copy", () => ({ value: { isCopied: true } }));
  on("session.cwd", () => ({ value: "/repo" }));
  on("session.id", () => ({ value: "sess-1" }));
  on("session.repo", () => ({
    value: { root: "/repo", remote: "git@github.com:me/repo.git", internal: false, name: null },
  }));
  on("session.version", () => ({ value: { version: "9.9.9" } }));
  on("session.messages", () => ({
    value: [
      { role: "user", text: "make /ask take follow-ups", toolUses: [] },
      { role: "assistant", text: "Adding prompt caching to /ask.", toolUses: [] },
    ],
  }));
  on("process.run", (_, e) => {
    w.runs.push([...e.argv]);
    return {
      value: {
        exitCode: 0,
        stdout: "feat/ask\n",
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("model.complete", (_, e) => {
    const prompt = String(e.prompt);
    const isCheck = prompt.includes("<candidates>");
    (isCheck ? w.checks : w.prompts).push(prompt);
    const answer = isCheck ? w.verdict : w.draft;
    return { value: { isAnswered: true, text: JSON.stringify(answer), usage } };
  });
  on("mcp.call", (_, e) => {
    w.calls.push({ tool: e.tool, args: e.args });
    // The engine throws for a tool the server does not have.
    if (e.server === "linear-docs") return { deny: `Tool ${e.tool} not found` };
    const team = String(e.args.team ?? "");
    const answers: Record<string, unknown> = {
      get_user: {
        teams: [
          { name: "Misc", key: "MSC" },
          { name: "Webshop", key: "SHP" },
        ],
      },
      list_issues: {
        issues: [
          { id: "SHP-1", title: "Cache exchange rates", statusType: "backlog", team: "Webshop" },
          { id: "SHP-2", title: "Cache rates daily", statusType: "completed", team: "Webshop" },
        ],
      },
      list_issue_statuses: [
        { id: `${team}-backlog`, type: "backlog", name: "Backlog" },
        { id: `${team}-todo`, type: "unstarted", name: "Todo" },
      ],
      list_issue_labels: {
        // More than a Select holds, as real teams have.
        labels: [
          { id: `${team}-bug`, name: "Bug", parent: null, archivedAt: null },
          ...Array.from({ length: 70 }, (_, i) => ({
            id: `${team}-area${i}`,
            name: `area${i}`,
            parent: "Area",
            archivedAt: null,
          })),
        ],
      },
      list_projects: { projects: [{ id: `${team}-p`, name: `${team} project` }] },
      save_issue: { identifier: "MSC-900", url: "https://linear.app/x/issue/MSC-900/cap" },
      save_comment: { id: "c1", url: "https://linear.app/x/issue/SHP-1#comment-c1" },
    };
    return {
      value: {
        content: [{ type: "text", text: JSON.stringify(answers[e.tool] ?? {}) }],
        isError: false,
      },
    };
  });
  return w;
}

const RUN = {
  command: "linear",
  origin: { kind: "composer" },
  presentation: { isFullscreen: false, columns: 120 },
} as const;

async function startSession(
  $: Engine,
  on: On,
  surface: "terminal" | "desktop" | "vscode" = "terminal",
) {
  on("command.register", () => ({ value: { command: "linear" } }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  await $.session.start({ cwd: "/repo", surface, isInteractive: true });
}

async function expand(band: Pick<Mounted, "press">, w: World) {
  await band.press({ plugin: "cc-plugin-you-should-know", key: "Learn more" });
  await w.clock.settle();
}

const saved = (w: World, tool: string) => w.calls.find((c) => c.tool === tool)?.args;

/** Whether the terminal's drawing says `words` somewhere. */
/** The title, a heading: a Text, or the host's Markdown heading where it draws no Text sizes (its `_` escaped). */
const showsTitle = async (site: Pick<Mounted, "find">, title: string) =>
  (await site.find({ type: "Text", text: title })) !== undefined ||
  (await site.find({
    type: "Markdown",
    text: new RegExp(title.replace(/[_ ]/g, (c) => `\\\\?${c}`)),
  })) !== undefined;

const shows = async (site: Pick<Mounted, "find">, words: RegExp) =>
  (await site.find({ type: "Text", text: words })) !== undefined;

/**
 * Opens a field of the terminal's draft and presses the choice that reads `words`, or the one
 * at `index`: a kit choice list under the field's row, each row keyed `choice:<n>`.
 */
async function pick(
  pane: Pick<Mounted, "find" | "press">,
  w: World,
  field: string,
  words: RegExp,
  index?: number,
) {
  await pane.press({ key: `field:${field}` });
  // The choices are drawn by the redraw the press asks for.
  await w.clock.settle();
  for (let i = index ?? 0; i < 30; i++) {
    const row = await pane.find({ key: `choice:${i}` });
    if (!row) break;
    if (index !== undefined || words.test(String(row.props.label ?? ""))) {
      await pane.press({ key: `choice:${i}` });
      return;
    }
  }
  throw new Error(`no choice of ${field} reads ${String(words)}`);
}

test(
  "the button shows in the expanded card only, before Dismiss",
  { plugins: [YSK] },
  async ($, on) => {
    const w = world(on);
    const band = await $.ui.mount(BAND);
    expect(await band.find({ key: "linear-issue" })).toBeUndefined();

    await expand(band, w);
    const buttons = (await band.findAll({ type: "Button" })).map((b) => b.key);
    expect(buttons).toEqual(["Understood", "Chat in main session", "linear-issue", "Dismiss"]);
    await band.unmount();
  },
);

test("no Linear server, no button", { plugins: [YSK] }, async ($, on) => {
  const w = world(on, NO_LINEAR);
  const band = await $.ui.mount(BAND);
  await expand(band, w);
  expect(await band.find({ key: "linear-issue" })).toBeUndefined();
  expect(await band.find({ key: "Chat in main session" })).toBeDefined();
  await band.unmount();
});

test(
  "a renamed anchor leaves the card as drawn and warns once per version",
  { plugins: [YSK] },
  async ($, on) => {
    const w = world(on, LINEAR_SERVERS, { FAKE_ANCHOR: "Discuss in chat" });
    const band = await $.ui.mount(BAND);
    for (let i = 0; i < 2; i++) {
      await expand(band, w);
      const buttons = (await band.findAll({ type: "Button" })).map((b) => b.key);
      expect(buttons).toEqual(["Understood", "Discuss in chat", "Dismiss"]);
      await band.press({ plugin: "cc-plugin-you-should-know", key: "Dismiss" });
      await w.clock.settle();
    }
    await band.unmount();
    expect(w.toasts.filter((t) => t.includes("linear-issue:"))).toHaveLength(1);
  },
);

test(
  "pressing it hides the card, drafts into the pane, and Create files it and echoes the link",
  { plugins: [YSK] },
  async ($, on) => {
    const w = world(on);
    const band = await $.ui.mount(BAND);
    await expand(band, w);
    await band.press({ key: "linear-issue" });
    await w.clock.settle();
    expect(await band.find({ type: "Button" })).toBeUndefined();
    expect(w.prompts[0]).toContain("One-off /ask questions now cost more");

    const pane = await $.ui.mount(PANE);
    expect(await shows(pane, /Cap get_rate outage latency/)).toBe(true);
    expect(await shows(pane, /Status\s+Todo/)).toBe(true);
    expect(await shows(pane, /Labels\s+Bug/)).toBe(true);

    // A field's row opens its choices under it; one of them picks and closes them.
    await pick(pane, w, "priority", /High/);
    expect(await shows(pane, /Priority\s+High/)).toBe(true);
    await pane.press({ key: "title" });
    await pane.input({ key: "title-0", text: "Cap outage latency", kind: "submit" });
    // A press right after the screen changed is not taken: a moment passes first.
    await w.clock.advance(700);
    await pane.press({ key: "act:create" });
    await w.clock.settle();
    expect(saved(w, "save_issue")).toEqual({
      team: "MSC",
      title: "Cap outage latency",
      description:
        "During an outage one call blocks ~16.5 s.\n\n---\nSource: `me/repo` · feat/ask · session sess-1",
      assignee: "me",
      state: "MSC-todo",
      priority: 2,
      labels: ["MSC-bug"],
    });
    await pane.unmount();

    expect((await band.find({ type: "Text", text: /MSC-900/ }))?.text).toContain(
      "Cap outage latency",
    );
    await band.press({ key: "filed:open:MSC-900" });
    await w.clock.settle();
    expect(w.runs).toContainEqual(["xdg-open", "https://linear.app/x/issue/MSC-900/cap"]);
    await band.press({ key: "filed:dismiss:MSC-900" });
    expect(await band.find({ key: "filed:open:MSC-900" })).toBeUndefined();
    await band.unmount();
  },
);

test(
  "switching team reloads its statuses and keeps labels by name",
  { plugins: [YSK] },
  async ($, on) => {
    const w = world(on);
    await startSession($, on);
    await $.command.run({ ...RUN, args: "cache rates" });
    await w.clock.settle();

    const pane = await $.ui.mount(PANE);
    await pick(pane, w, "team", /SHP/);
    await w.clock.settle();
    expect(await shows(pane, /Labels\s+Bug/)).toBe(true);
    await pick(pane, w, "project", /./, 1);
    await w.clock.advance(700);
    await pane.press({ key: "act:create" });
    await w.clock.settle();
    expect(saved(w, "save_issue")).toMatchObject({
      team: "SHP",
      state: "SHP-todo",
      project: "SHP-p",
      labels: ["SHP-bug"],
    });
    await pane.unmount();
  },
);

test("/linear drafts from the typed note without a subagent", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  const { text } = await $.command.run({ ...RUN, args: " cache rates per day " });
  await w.clock.settle();
  expect(text).toContain("draft pane");
  expect(w.prompts[0]).toContain("<note>\ncache rates per day\n</note>");
  expect(w.prompts[0]).toContain("Adding prompt caching to /ask.");
});

test("an open issue the search finds can be commented on instead", async ($, on) => {
  const w = world(on);
  w.verdict = { duplicate: { issue: "SHP-1", comment: "Seen again in rates.py." } };
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  // With a duplicate found, the lit button goes to the page that decides on it: nothing is
  // filed before the comment is read, and the other answer there files the issue anyway.
  expect(await shows(pane, /Create…/)).toBe(true);
  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  expect(await pane.find({ key: "choice:1" })).toBeDefined();
  expect(saved(w, "save_comment")).toBeUndefined();
  expect(saved(w, "save_issue")).toBeUndefined();
  await w.clock.advance(700);
  await pane.press({ key: "act:send" });
  await w.clock.settle();
  expect(saved(w, "save_comment")).toEqual({ issueId: "SHP-1", body: "Seen again in rates.py." });
  expect(saved(w, "save_issue")).toBeUndefined();
  await pane.unmount();
});

test("/linear without a Linear server says so and drafts nothing", async ($, on) => {
  const w = world(on, NO_LINEAR);
  await startSession($, on);
  const { text } = await $.command.run({ ...RUN, args: "anything" });
  expect(text).toContain("No Linear MCP server");
  expect(w.prompts).toHaveLength(0);
});

test("/linear right after start waits for the Linear server to connect", async ($, on) => {
  const w = world(on, [{ name: "claude.ai Linear", scope: "user", state: "needs-auth" }]);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.advance(2000);
  w.servers = LINEAR_SERVERS;
  await w.clock.advance(2000);

  const pane = await $.ui.mount(PANE);
  expect(await shows(pane, /Cap get_rate outage latency/)).toBe(true);
  await pane.unmount();
});

test("an open draft is reopened by /linear until Discard drops it", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  await $.command.run({ ...RUN, args: "something else" });
  await w.clock.settle();
  expect(w.prompts).toHaveLength(1);

  const pane = await $.ui.mount(PANE);
  // Discard asks in the head before the draft goes.
  await pane.press({ key: "act:discard" });
  expect(await shows(pane, /Discard draft\?/)).toBe(true);
  await w.clock.advance(700);
  await pane.press({ key: "frame:discard" });
  await w.clock.settle();
  await pane.unmount();
  await $.command.run({ ...RUN, args: "something else" });
  await w.clock.settle();
  expect(w.prompts).toHaveLength(2);
  expect(w.prompts[1]).toContain("something else");
});

test("the engine records the pane's focus after the open resolved: the pane still holds the keys", async ($, on) => {
  const w = world(on, LINEAR_SERVERS, {}, 200);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  // Read as the open resolved, the pane does not hold them yet: the hint offers them.
  expect(w.isFocused("linear-draft")).toBe(false);
  expect(await shows(pane, /Keys here/)).toBe(true);
  // No `ui.focus` says so once the engine records it; read again, the pane holds them.
  await w.clock.advance(1000);
  expect(w.isFocused("linear-draft")).toBe(true);
  expect(await shows(pane, /Keys here/)).toBe(false);
  await pane.unmount();
});

test("a pasted multi-line title is filed as one line, without a removed label", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  await pane.press({ key: "title" });
  await pane.input({ key: "title-0", text: "Cap outage\nlatency", kind: "submit" });
  await pick(pane, w, "labels", /Bug/);
  await pane.press({ key: "act:done" });
  expect(await shows(pane, /Labels\s+None/)).toBe(true);
  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  expect(saved(w, "save_issue")).toMatchObject({ title: "Cap outage latency" });
  expect(saved(w, "save_issue")).not.toHaveProperty("labels");
  await pane.unmount();
});

test("a description taller than its room is given whole to the engine's scroll and filed whole", async ($, on) => {
  const w = world(on);
  const long = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n");
  w.draft = { ...DRAFT, description: long };
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  // All of it is drawn, in a box the engine scrolls: no marker rows of the drawing's own.
  expect(await shows(pane, /Line 59/)).toBe(true);
  expect(await shows(pane, /(↑|↓) \d+ more/)).toBe(false);
  expect(await pane.find({ key: "scroll:down" })).toBeUndefined();
  expect(await pane.find({ key: "act:create" })).toBeDefined();
  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  expect(String(saved(w, "save_issue")?.description)).toContain("Line 59");
  await pane.unmount();
});

test("the step being waited for is a Progress while drafting, and none once the draft settles", async ($, on) => {
  // Signed out: the draft stays drafting for the wait and then fails.
  const w = world(on, [{ name: "claude.ai Linear", scope: "user", state: "needs-auth" }]);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  const pane = await $.ui.mount(PANE);
  const moving = await pane.find({ type: "Progress" });
  expect(moving).toBeDefined();
  // It has a label and no value: the engine spins it.
  expect(moving?.props.label).toBe("Reading your teams and labels");
  expect(moving?.props.value).toBeUndefined();
  await w.clock.advance(11_000);
  expect(await shows(pane, /The draft was not written/)).toBe(true);
  expect(await pane.find({ type: "Progress" })).toBeUndefined();
  await pane.unmount();
});

test("no Progress once a draft has been written", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  expect(await pane.find({ type: "Progress" })).toBeUndefined();
  await pane.unmount();
});

test("the last filed team is the next draft's fallback", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  await pick(pane, w, "team", /SHP/);
  await w.clock.settle();
  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  await pane.unmount();

  w.draft = { ...DRAFT, team: "nope" };
  await $.command.run({ ...RUN, args: "again" });
  await w.clock.settle();
  const defaults = /<defaults>([\s\S]*?)<\/defaults>/.exec(w.prompts[1] ?? "")?.[1] ?? "";
  expect(defaults).toContain("team: SHP");
  expect(defaults).toContain("priority: Low");
  const again = await $.ui.mount(PANE);
  expect(await shows(again, /Team\s+.*SHP/)).toBe(true);
  await again.unmount();
});

test("Linear is found among the engine's servers, never in the tool list", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  w.servers = NO_LINEAR;
  expect((await $.command.run({ ...RUN, args: "more" })).text).toContain("No Linear MCP server");
  expect(w.toolLists).toBe(0);
});

test("with two Linear-named servers, the one that has the tool is called", async ($, on) => {
  const w = world(on, [
    { name: "linear-docs", scope: "user", state: "connected" },
    { name: "claude.ai Linear", scope: "user", state: "connected" },
  ]);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  expect(await shows(pane, /Cap get_rate outage latency/)).toBe(true);
  await pane.unmount();
  expect(w.calls.some((c) => c.tool === "get_user")).toBe(true);
});

test("a server the state lists as connected before it takes calls is asked again", async ($, on) => {
  let isRefused = false;
  // Before the world's hooks: the first call finds no client yet, as the engine can answer then.
  on("mcp.call", { server: "claude.ai Linear" }, (_$, e, next) => {
    if (isRefused) return next(e);
    isRefused = true;
    return { deny: `no connected MCP tool "${e.tool}" on a server named "claude.ai Linear"` };
  });
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  await w.clock.advance(1000);
  await w.clock.settle();
  expect(isRefused).toBe(true);
  expect(w.calls.some((c) => c.tool === "get_user")).toBe(true);
});

test("a connected server that lists no tool that files ends in the mod's own message", async ($, on) => {
  // Before the world's hooks: signed out, the server lists only the tool that signs in, and the
  // engine refuses every other call before the server is asked.
  on("mcp.call", { server: "claude.ai Linear" }, (_$, e) => ({
    deny: `no connected MCP tool "${e.tool}" on a server named "claude.ai Linear"`,
  }));
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  // The draft waits for a server that can file, as it does for one still connecting: the step
  // being waited for is the engine's Progress, not text.
  expect((await pane.find({ type: "Progress" }))?.props.label).toMatch(/Reading your teams/);
  await w.clock.advance(11_000);
  expect(await shows(pane, /Linear MCP unavailable or signed out/)).toBe(true);
  expect(await shows(pane, /no connected MCP tool/)).toBe(false);
  expect(w.calls).toEqual([]);
  await pane.unmount();
});

test("a Linear-named server's own error is not taken for a missing tool", async ($, on) => {
  // Before the world's hooks, so this answers for `linear-docs` first: it has the tool, and fails.
  on("mcp.call", { server: "linear-docs" }, () => ({
    value: { content: [{ type: "text", text: "Team MSC not found" }], isError: true },
  }));
  const w = world(on, [
    { name: "linear-docs", scope: "user", state: "connected" },
    { name: "claude.ai Linear", scope: "user", state: "connected" },
  ]);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  // The next server is never asked: its `save_issue` could file the issue a second time.
  expect(w.calls).toEqual([]);
});

test("a Linear server's own error that reads like a missing tool is not sent to the next server", async ($, on) => {
  const asked: string[] = [];
  on("mcp.call", { server: "linear-docs" }, () => {
    asked.push("linear-docs");
    return { value: { content: [{ type: "text", text: "unknown tool" }], isError: true } };
  });
  on("mcp.call", { server: "claude.ai Linear" }, (_$, e, next) => {
    asked.push("claude.ai Linear");
    return next(e);
  });
  const w = world(on, [
    { name: "linear-docs", scope: "user", state: "connected" },
    { name: "claude.ai Linear", scope: "user", state: "connected" },
  ]);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  await w.clock.advance(3000);
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  expect(await shows(pane, /unknown tool/)).toBe(true);
  await pane.unmount();
  expect(asked).toEqual(["linear-docs"]);
});

test("a write of the last filed team that another session beat is refused and retried", async ($, on) => {
  const writes: { isSet: boolean }[] = [];
  let isBeaten = false;
  // Another session writes between this one's read and its write, once: the version the write
  // was made on is stale by then.
  on("store.set", { key: "last" }, async (_$, e, next) => {
    if (e.ifVersion === undefined) return next(e);
    const stale = !isBeaten;
    isBeaten = true;
    const result = await next(stale ? { ...e, ifVersion: e.ifVersion + 1000 } : e);
    writes.push({ isSet: (result as unknown as { value: { isSet: boolean } }).value.isSet });
    return result;
  });
  // After the hooks above, so that the store's own answers beneath them.
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  await pane.unmount();

  expect(writes.map((x) => x.isSet)).toEqual([false, true]);
});

test("Enter in the title keeps its text", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  // The field is drawn only while the title is typed; Enter saves and closes it.
  expect(await pane.find({ key: "title-0" })).toBeUndefined();
  await pane.press({ key: "title" });
  await pane.input({ key: "title-0", text: "Cap outage latency", kind: "submit" });
  expect(await pane.find({ key: "title-0" })).toBeUndefined();
  expect(await shows(pane, /Cap outage latency/)).toBe(true);
  await pane.unmount();
});

test("the description is typed as its Markdown: Enter saves it, and Cancel leaves it as it was", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  // The field is drawn only while the description is typed; Enter saves and closes it.
  expect(await pane.find({ key: "body-0" })).toBeUndefined();
  await pane.press({ key: "act:edit" });
  await pane.input({ key: "body-0", text: "Cap it.\n\n- at the gateway\n- per tenant" });
  expect(await pane.find({ key: "body-0" })).toBeUndefined();
  expect(await shows(pane, /at the gateway/)).toBe(true);

  await pane.press({ key: "act:edit" });
  await pane.input({ key: "body-1", text: "Cap it per tenant." });
  expect(await pane.find({ key: "body-1" })).toBeUndefined();

  // Cancel leaves it as it was.
  await pane.press({ key: "act:edit" });
  await pane.input({ key: "body-2", text: "Thrown away.", kind: "change" });
  await pane.press({ key: "act:back" });

  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  expect(String(saved(w, "save_issue")?.description)).toMatch(/^Cap it per tenant\.\n\n---\n/);
  await pane.unmount();
});

test("a closed issue is never offered as the duplicate", async ($, on) => {
  const w = world(on);
  w.verdict = { duplicate: { issue: "SHP-2", comment: "Seen again." } };
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  expect(await pane.find({ key: "duplicate" })).toBeUndefined();
  expect(await shows(pane, /No open issue seems to cover this/)).toBe(true);
  expect(await pane.find({ key: "act:create" })).toBeDefined();
  await pane.unmount();
});

test("Create & open files the issue and opens it", async ($, on) => {
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount(PANE);
  // Whether it is opened after is a box to tick; only the lit button files.
  await pane.press({ key: "act:opens" });
  expect(saved(w, "save_issue")).toBeUndefined();
  await w.clock.advance(700);
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  expect(saved(w, "save_issue")).toMatchObject({ title: "Cap get_rate outage latency" });
  expect(w.runs).toContainEqual(["xdg-open", "https://linear.app/x/issue/MSC-900/cap"]);
  await pane.unmount();
});

test(
  "the button takes the next free digit when the card uses 3",
  { plugins: [YSK] },
  async ($, on) => {
    const w = world(on, LINEAR_SERVERS, { FAKE_EXTRA: "Show me" });
    const band = await $.ui.mount(BAND);
    await expand(band, w);
    expect((await band.find({ key: "Show me" }))?.props.hotkey).toBe("3");
    expect((await band.find({ key: "linear-issue" }))?.props.hotkey).toBe("4");
    await band.unmount();
  },
);

test("a Linear server added later shows the button", { plugins: [YSK] }, async ($, on) => {
  const w = world(on, NO_LINEAR);
  const band = await $.ui.mount(BAND);
  await expand(band, w);
  expect(await band.find({ key: "linear-issue" })).toBeUndefined();

  w.servers = LINEAR_SERVERS;
  await w.clock.advance(10_000);
  await band.press({ plugin: "cc-plugin-you-should-know", key: "Dismiss" });
  await expand(band, w);
  expect(await band.find({ key: "linear-issue" })).toBeDefined();
  await band.unmount();
});

// The graphical surfaces draw the pane and the band from the kit's functions. Every state is
// mounted, checked against the style's rules, and each action a key reaches in the terminal is
// pressed by its Button. The built-in card's own buttons are the engine's, so its hotkeys are
// allowed; the mod's button carries none.
const CARD_KEYS = ["Understood", "Chat in main session", "Dismiss"];

/** What a property of the pane is set to: its Select's value. */
const valueOf = async (ui: Pick<Mounted, "find">, id: string) =>
  (await ui.find({ key: `select:${id}` }))?.props.value;

/** The keys of the pane's keyed Buttons: a chip's Button is keyed by its option. */
const keyed = async (ui: Pick<Mounted, "findAll">) =>
  (await buttonKeys(ui)).filter((k) => k !== "undefined");

/** The keys of the pane's Buttons, top to bottom. */
const buttonKeys = async (ui: Pick<Mounted, "findAll">) =>
  (await ui.findAll({ type: "Button" })).map((b) => String(b.key));

for (const surface of ["desktop", "vscode"] as const) {
  test(
    `${surface}: the button shows in the expanded card, and a press drafts into the pane and files it`,
    { plugins: [YSK] },
    async ($, on) => {
      const w = world(on);
      await startSession($, on, surface);
      const band = await $.ui.mount({ ...BAND, surface });
      expect(await band.find({ key: "linear-issue" })).toBeUndefined();
      await expand(band, w);
      const buttons = (await band.findAll({ type: "Button" })).map((b) => b.key);
      expect(buttons).toEqual(["Understood", "Chat in main session", "linear-issue", "Dismiss"]);
      expect((await band.find({ key: "linear-issue" }))?.props.hotkey).toBeUndefined();
      await expectNative(band, { hotkeys: CARD_KEYS });
      await band.press({ key: "linear-issue" });
      await w.clock.settle();
      expect(w.prompts[0]).toContain("One-off /ask questions now cost more");

      // Read as the issue: the title, its properties and the description, with no field drawn
      // until one is pressed; the actions come after the description, Create filled.
      const pane = await $.ui.mount({ ...PANE, surface });
      await expectNative(pane);
      // The title is a heading: the host's Markdown one where it draws no Text sizes.
      expect(await showsTitle(pane, "Cap get_rate outage latency")).toBe(true);
      expect(await valueOf(pane, "status")).toBe("MSC-todo");
      expect(await valueOf(pane, "priority")).toBe("4");
      expect(await pane.find({ key: "chip:MSC-bug" })).toBeDefined();
      expect(await pane.find({ type: "Markdown", text: /blocks ~16.5 s/ })).toBeDefined();
      // Every property is its own control, always drawn: a Select each but the labels, whose cell
      // is chips and a search. The title is a heading until its Edit is pressed.
      expect(await pane.findAll({ type: "Input" })).toHaveLength(1);
      expect(await pane.findAll({ type: "Select" })).toHaveLength(4);
      expect(await keyed(pane)).toEqual([
        "act:title",
        "option:labels:MSC-bug",
        "act:create",
        "act:create-open",
        "act:discard",
      ]);
      const create = await pane.find({ key: "act:create" });
      expect(create?.props.variant).toBe("primary");
      expect(create?.props.dimColor).toBeUndefined();
      expect((await pane.find({ key: "act:title" }))?.props.label).toBe("Edit");

      // A pick sets the property in the Select it stands in; nothing opens or moves.
      await pane.select({ key: "select:priority", value: "2" });
      await expectNative(pane);
      expect(await valueOf(pane, "priority")).toBe("2");
      // The title is set live; Done closes it.
      await pane.press({ key: "act:title" });
      await expectNative(pane);
      expect((await pane.find({ key: "input:field:title:0" }))?.props.value).toBe(
        "Cap get_rate outage latency",
      );
      await pane.input({ key: "input:field:title:0", text: "Cap outage latency", kind: "change" });
      await pane.press({ key: "act:title" });
      expect(await showsTitle(pane, "Cap outage latency")).toBe(true);
      await pane.press({ key: "act:create" });
      await w.clock.settle();
      expect(saved(w, "save_issue")).toMatchObject({
        team: "MSC",
        title: "Cap outage latency",
        state: "MSC-todo",
        priority: 2,
        labels: ["MSC-bug"],
      });
      await pane.unmount();

      // Filed: a success line above the prompt, its link opened, copied and dismissed by a click.
      await expectNative(band, { hotkeys: CARD_KEYS });
      expect((await band.find({ type: "Text", text: /Filed MSC-900/ }))?.text).toContain(
        "Cap outage latency",
      );
      await band.press({ key: "open-MSC-900" });
      await w.clock.settle();
      expect(w.runs).toContainEqual(["xdg-open", "https://linear.app/x/issue/MSC-900/cap"]);
      await band.press({ key: "copy-MSC-900" });
      expect(w.toasts).toContain("Copied https://linear.app/x/issue/MSC-900/cap");
      await band.press({ key: "dismiss-MSC-900" });
      expect(await band.find({ key: "open-MSC-900" })).toBeUndefined();
      await band.unmount();
    },
  );

  test(`${surface}: Create is quiet until the draft can be filed`, async ($, on) => {
    const w = world(on);
    await startSession($, on, surface);
    await $.command.run({ ...RUN, args: "rates" });
    await w.clock.settle();

    const pane = await $.ui.mount({ ...PANE, surface });
    await pane.press({ key: "act:title" });
    await pane.input({ key: "input:field:title:0", text: "  ", kind: "change" });
    const create = await pane.find({ key: "act:create" });
    expect(create?.props.variant).toBeUndefined();
    expect(create?.props.dimColor).toBe(true);
    await expectNative(pane);
    // With no title there is only its field, and nothing to press Edit for.
    expect(await pane.find({ key: "act:title" })).toBeUndefined();
    expect(await pane.find({ key: "input:field:title:0" })).toBeDefined();
    await expectNative(pane);
    await pane.unmount();
  });

  test(`${surface}: a possible duplicate comes first, folded, and opens in place to comment on it instead; discard drops the draft`, async ($, on) => {
    const w = world(on);
    w.verdict = { duplicate: { issue: "SHP-1", comment: "Seen again in rates.py." } };
    await startSession($, on, surface);
    await $.command.run({ ...RUN, args: "rates" });
    await w.clock.settle();

    const pane = await $.ui.mount({ ...PANE, surface });
    // First in the pane, before the issue; folded it is a line and Open, in a panel.
    expect((await keyed(pane)).slice(0, 2)).toEqual(["duplicate", "act:title"]);
    expect((await pane.find({ key: "duplicate" }))?.props.label).toBe("Open");
    const line = await pane.findAll({ type: "Text", text: "SHP-1 may already cover this" });
    expect(line.some((t) => t.props.color === "#d4962a")).toBe(true);
    expect(await pane.find({ type: "Text", text: "Cache exchange rates" })).toBeUndefined();
    await expectNative(pane);

    await pane.press({ key: "duplicate" });
    expect(await pane.find({ type: "Text", text: "Cache exchange rates" })).toBeDefined();
    expect((await pane.find({ key: "duplicate" }))?.props.label).toBe("Close");
    expect(await pane.find({ type: "Markdown", text: /Seen again in rates.py/ })).toBeDefined();
    expect((await pane.find({ key: "act:comment" }))?.props.label).toBe("Comment instead");
    await expectNative(pane);
    await pane.press({ key: "act:comment" });
    await w.clock.settle();
    expect(saved(w, "save_comment")).toEqual({ issueId: "SHP-1", body: "Seen again in rates.py." });
    expect(saved(w, "save_issue")).toBeUndefined();
    await pane.unmount();

    // A new draft; while it is open a second /linear drafts nothing, until Discard drops it.
    await $.command.run({ ...RUN, args: "again" });
    await w.clock.settle();
    expect(w.prompts).toHaveLength(2);
    await $.command.run({ ...RUN, args: "once more" });
    await w.clock.settle();
    expect(w.prompts).toHaveLength(2);
    const again = await $.ui.mount({ ...PANE, surface });
    await again.press({ key: "act:discard" });
    await w.clock.settle();
    await again.unmount();
    await $.command.run({ ...RUN, args: "once more" });
    await w.clock.settle();
    expect(w.prompts).toHaveLength(3);
  });

  test(`${surface}: a long description is shown whole, and a team can be picked`, async ($, on) => {
    const w = world(on);
    const long = Array.from({ length: 60 }, (_, i) => `Line ${i}`).join("\n");
    w.draft = { ...DRAFT, description: long };
    await startSession($, on, surface);
    await $.command.run({ ...RUN, args: "rates" });
    await w.clock.settle();

    const pane = await $.ui.mount({ ...PANE, surface });
    // No clamp message: the surface scrolls.
    expect(await pane.find({ type: "Text", text: /continues/ })).toBeUndefined();
    expect(await pane.find({ type: "Markdown", text: /Line 59/ })).toBeDefined();
    await expectNative(pane);
    await pane.select({ key: "select:team", value: "SHP" });
    await w.clock.settle();
    expect(await valueOf(pane, "team")).toBe("SHP");
    expect(await valueOf(pane, "status")).toBe("SHP-todo");
    await pane.press({ key: "act:create-open" });
    await w.clock.settle();
    expect(saved(w, "save_issue")).toMatchObject({ team: "SHP", state: "SHP-todo" });
    expect(String(saved(w, "save_issue")?.description)).toContain("Line 59");
    expect(w.runs).toContainEqual(["xdg-open", "https://linear.app/x/issue/MSC-900/cap"]);
    await pane.unmount();
  });

  test(`${surface}: a label is turned off and on, and one is found and added`, async ($, on) => {
    const w = world(on);
    await startSession($, on, surface);
    await $.command.run({ ...RUN, args: "rates" });
    await w.clock.settle();
    const pane = await $.ui.mount({ ...PANE, surface });
    // Off, it stays offered, so it can be turned back on: its mark is the filled one while on.
    await pane.press({ key: "option:labels:MSC-bug" });
    expect(await pane.find({ key: "option:labels:MSC-bug" })).toBeDefined();
    await pane.press({ key: "option:labels:MSC-bug" });
    await pane.press({ key: "option:labels:MSC-bug" });

    // What is typed offers the labels it matches, a few at most; a press adds one and empties it.
    const search = async () => (await pane.find({ type: "Input" }))?.key;
    await pane.input({ key: String(await search()), text: "area1", kind: "change" });
    expect(await pane.find({ key: "option:labels:MSC-area1" })).toBeDefined();
    // The chosen label's chip and six matches, as chips.
    const offered = (await keyed(pane)).filter((k) => k.startsWith("option:labels:"));
    expect(offered).toHaveLength(7);
    await expectNative(pane);
    await pane.press({ key: "option:labels:MSC-area12" });
    expect(await pane.find({ key: "option:labels:MSC-area1" })).toBeUndefined();
    expect((await pane.find({ type: "Input" }))?.props.value).toBe("");
    expect(await pane.find({ key: "chip:MSC-area12" })).toBeDefined();
    // Enter adds the first match; a search that matches nothing says so.
    await pane.input({ key: String(await search()), text: "area3", kind: "change" });
    await pane.input({ key: String(await search()), text: "area3", kind: "submit" });
    await pane.input({ key: String(await search()), text: "nothing like it", kind: "change" });
    expect(await pane.find({ type: "Text", text: "No match" })).toBeDefined();
    await expectNative(pane);

    await pane.press({ key: "act:create" });
    await w.clock.settle();
    expect(saved(w, "save_issue")?.labels).toEqual(["MSC-area12", "MSC-area3"]);
    await pane.unmount();
  });

  test(`${surface}: the drafting and failed states`, async ($, on) => {
    // Signed out: only the auth stub is there.
    const w = world(on, [{ name: "claude.ai Linear", scope: "user", state: "needs-auth" }]);
    await startSession($, on, surface);
    // No server connects, so the draft stays drafting for the wait and then fails.
    await $.command.run({ ...RUN, args: "rates" });
    const pane = await $.ui.mount({ ...PANE, surface });
    await expectNative(pane);
    expect(await pane.find({ type: "Text", text: "Drafting the issue" })).toBeDefined();
    expect(await buttonKeys(pane)).toEqual(["act:discard"]);
    await w.clock.advance(11_000);
    await expectNative(pane);
    expect(await pane.find({ type: "Text", text: /Linear draft failed/ })).toBeDefined();
    expect(await buttonKeys(pane)).toEqual(["act:discard"]);
    await pane.unmount();
  });
}

// The mobile app may draw no Input or Select, so the draft is shown as written, still to create or
// discard.
test("mobile: the draft is shown as written, to create or discard", async ($, on) => {
  const w = world(on);
  await startSession($, on, "desktop");
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();

  const pane = await $.ui.mount({ ...PANE, surface: "mobile" });
  await expectNative(pane);
  expect(await pane.find({ type: "Input" })).toBeUndefined();
  expect(await pane.find({ type: "Select" })).toBeUndefined();
  // Nothing opens: a property is its value, not a control.
  expect(await buttonKeys(pane)).toEqual(["act:create", "act:create-open", "act:discard"]);
  expect(await showsTitle(pane, "Cap get_rate outage latency")).toBe(true);
  expect(await pane.find({ type: "Markdown", text: /blocks ~16.5 s/ })).toBeDefined();
  await pane.press({ key: "act:create" });
  await w.clock.settle();
  expect(saved(w, "save_issue")).toMatchObject({
    team: "MSC",
    title: "Cap get_rate outage latency",
  });
  await pane.unmount();
});

const ENGINE_NO_TOOL = (server: string) =>
  `no connected MCP tool "get_user" on a server named "${server}"`;

test("a connected Linear server without the tool waits, then says so in the mod's words", async ($, on) => {
  // Before the world's hooks: the engine refuses as it does for a signed-out server.
  on("mcp.call", { server: "claude.ai Linear" }, () => ({ deny: ENGINE_NO_TOOL("linear") }));
  const w = world(on);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.advance(3000);
  const pane = await $.ui.mount(PANE);
  // The step being waited for is the engine's Progress, not text.
  expect((await pane.find({ type: "Progress" }))?.props.label).toMatch(/Reading your teams/);
  await w.clock.advance(10_000);
  await w.clock.settle();
  expect(await shows(pane, /re-authenticate with \/mcp/)).toBe(true);
  expect(await shows(pane, /no connected MCP tool/)).toBe(false);
  await pane.unmount();
});

test("a Linear-named server without the tool is passed at once for the next one", async ($, on) => {
  on("mcp.call", { server: "linear-docs" }, () => ({ deny: ENGINE_NO_TOOL("linear-docs") }));
  const w = world(on, [
    { name: "linear-docs", scope: "user", state: "connected" },
    { name: "claude.ai Linear", scope: "user", state: "connected" },
  ]);
  await startSession($, on);
  await $.command.run({ ...RUN, args: "rates" });
  await w.clock.settle();
  const pane = await $.ui.mount(PANE);
  expect(await shows(pane, /Cap get_rate outage latency/)).toBe(true);
  await pane.unmount();
  // Each tool went to the second server once.
  expect(w.calls.filter((c) => c.tool === "get_user")).toHaveLength(1);
});
