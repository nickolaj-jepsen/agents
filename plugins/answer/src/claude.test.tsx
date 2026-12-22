/**
 * The mod over the form's core, whose parser and steps have their own tests (`core/forms.spec.ts`).
 */
import type { On, PromptEditInput, PromptEditResult } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine, Mounted } from "claude-code/testing";

import { expectNative } from "@agents/kit-core/paint/checks.tsx";

const GRILLING = `The bar and the funnel are independent, so this round asks both.

**Q1. Should every focus default to the same bar?**

- **A.** Yes, one default for every kind.
- **B.** Default by kind.
- **C.** Add the bar as a second pick.

> **Recommended:** A. A per-kind table is one more thing to keep in sync.

---

**Q2. Lower the per-generator target to 5–6?**

> **Recommended:** Yes. Four generators still give 20–24.

---

**Q3. What should happen to \`--quick\`?**

- **A.** Drop it.
- **B.** Keep it as an alias.
  Scripts may still call it.`;

const LONG = `**Q1. Keep the journal?**

${Array.from({ length: 12 }, (_, n) => `Line ${n + 1} of what it hangs on.`).join("\n")}

- **A.** Keep it.
- **B.** Drop it.`;

const MINE = `2 findings from 4 runs, saved to \`~/notes/FINDINGS.md\`

1. The default bar cuts the ideas you act on · 2/3 · S · build
2. The funnel is wide and slow for what survives · 3/3 · M · /grill-me

**Top pick: 1.** Make "worth doing" the default bar.`;

const PLAIN = `Done. What changed:

1. The parser takes \`Q\` labels and numbers.
2. The review screen fills the prompt.

Tests pass.`;

const BAND = {
  plugin: "answer",
  component: "AbovePrompt",
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 40,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const;

const RUN = {
  command: "answer",
  args: "",
  origin: { kind: "composer" },
  presentation: { isFullscreen: true, columns: 160 },
} as const;

type World = {
  box: string;
  submitted: string[];
  toasts: string[];
  /** Whether the engine refuses a submit, as it does when the prompt does not enter. */
  refuses: boolean;
  clock: ReturnType<typeof mock.clock>;
};

/** Stands in for the engine: the prompt box and the band beneath. */
function world(on: On, draft = ""): World {
  const w: World = {
    box: draft,
    submitted: [],
    toasts: [],
    refuses: false,
    clock: mock.clock(on),
  };
  on("prompt.read", () => ({ value: { text: w.box, cursor: w.box.length } }));
  on("prompt.fill", (_, e) => {
    w.box = e.text;
    return { isFilled: true };
  });
  on("prompt.submit", (_, e) => {
    if (w.refuses) return { drop: "the engine refused the submit" };
    w.submitted.push(e.text);
    return { text: e.text };
  });
  on("turn.complete", () => ({ text: "" }));
  on("command.register", () => ({ value: { command: "answer" } }));
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("ui.focus", () => ({}));
  on("ui.toast", (_$, e) => {
    w.toasts.push(e.text);
    return { value: undefined };
  });
  on("ui.log", () => ({ value: undefined }));
  on("ui.render", (_$, e) => ({
    type: "Text" as const,
    props: {},
    children: [e.component === "AssistantMessage" ? e.props.text : "engine"],
  }));
  return w;
}

type Surface = "terminal" | "desktop" | "vscode";

/** Where the form a band opens is drawn: only a graphical surface has one. */
const FORM: Surface = "desktop";

const start = ($: Engine, surface: Surface = "terminal") =>
  $.session.start({ cwd: "/", surface, isInteractive: true });

const ends = ($: Engine, answer: string) =>
  $.turn.complete({ answer, reason: "answer", turnId: "t", durationMs: 1, isAborted: false });

const band = ($: Engine, surface: Surface = "terminal") => $.ui.mount({ ...BAND, surface });

/** A press on an answer: it answers and the form goes on. */
const pick = (
  _w: World,
  drawn: { press: (target: { key: string }) => Promise<unknown> },
  key: string,
) => drawn.press({ key: `key:${key}` });

/** The form's one row, while it is folded: its words, beside its button. */
const hint = async ($: Engine, surface: Surface = FORM) => {
  const drawn = await band($, surface);
  const found = (await drawn.find({ key: "answer" })) ? await offerSays(drawn) : undefined;
  await drawn.unmount();
  return found;
};

/** The band with the form open in it, as `/answer` opens it. */
const form = async ($: Engine, surface: Surface = FORM) => {
  await $.command.run(RUN);
  return band($, surface);
};

test("Desktop draws the round in the transcript and keeps the submitted round visible", async ($, on) => {
  const w = world(on, "Already typed");
  let messages: Array<{ role: "assistant"; text: string; toolUses: []; uuid: string }> = [];
  on("session.messages", () => ({ value: messages }));
  on("session.surfaces", () => ({ value: ["desktop"] }));
  messages = [
    {
      role: "assistant",
      text: GRILLING,
      toolUses: [],
      uuid: "bc4b6cdd-4ccd-4e7c-92b4-b208e879b0ed",
    },
  ];
  await start($, "desktop");
  await ends($, GRILLING);
  const cards = await $.ui.mount({
    plugin: "answer",
    surface: "desktop",
    component: "AssistantMessage",
    requestId: "block-of-the-assistant-message",
    props: { text: GRILLING, isFirstOfReply: true },
  });
  expect(await cards.find({ type: "Text", text: /0 of 3 answered/ })).toBeDefined();
  expect(await hint($, "desktop")).toBeUndefined();
  await cards.press({ key: "key:question-0-choose-1" });
  expect(await cards.find({ type: "Text", text: /1 of 3 answered/ })).toBeDefined();
  expect(await cards.find({ type: "Text", text: /^Sent$/ })).toBeUndefined();
  expect(await cards.find({ key: "question-1-card" })).toBeDefined();
  expect(await cards.find({ key: "go:review-answer-0" })).toBeUndefined();
  await cards.press({ key: "review" });
  expect(await cards.find({ key: "go:review-answer-0" })).toBeDefined();
  await cards.press({ key: "go:review-answer-0" });
  expect(await cards.find({ key: "question-1-card" })).toBeDefined();
  expect(await cards.find({ key: "go:review-answer-0" })).toBeUndefined();
  await cards.press({ key: "review" });
  w.refuses = true;
  await cards.press({ key: "send" });
  expect(await cards.find({ type: "Text", text: /^Sent$/ })).toBeUndefined();
  expect(await cards.find({ key: "send" })).toBeDefined();
  w.refuses = false;
  await cards.press({ key: "send" });
  expect(w.submitted).toEqual(["Q1: B"]);
  expect(w.box).toBe("Already typed");
  expect(await cards.find({ type: "Text", text: /^Sent$/ })).toBeDefined();
  expect(await cards.find({ key: "key:question-0-choose-1" })).toBeUndefined();
  expect(await cards.find({ type: "Text", text: /1 of 3 answered/ })).toBeDefined();
  await cards.unmount();
});

// A round that ends on prose after a rule: the cards replace the message, so they must draw it.
const CLOSING = "Have we reached a shared understanding? Say so and I will write the plan.";
const WITH_CLOSING = `${GRILLING}\n\n---\n\n${CLOSING}`;

for (const surface of ["terminal", "desktop"] as const)
  test(`${surface}: what the message says after its last question is still drawn`, async ($, on) => {
    world(on);
    let messages: Array<{ role: "assistant"; text: string; toolUses: []; uuid: string }> = [];
    on("session.messages", () => ({ value: messages }));
    on("session.surfaces", () => ({ value: [surface] }));
    on("ui.place", () => ({ value: { isPlaced: false, reason: "no surface in the test" } }));
    await start($, surface);
    messages = [{ role: "assistant", text: WITH_CLOSING, toolUses: [], uuid: "closing-round" }];
    await ends($, WITH_CLOSING);
    const cards = await $.ui.mount({
      plugin: "answer",
      surface,
      component: "AssistantMessage",
      requestId: "closing-round",
      props: { text: WITH_CLOSING, isFirstOfReply: true },
    });
    expect(await cards.find({ type: "Markdown", text: CLOSING })).toBeDefined();
    await cards.unmount();
  });

// Alternatives with a closing choice, and one question with no number: one card each, the reply the answer alone.
const MENU = `Ways to close the gap:

1. **Accept it and label it:** the smallest change.
2. **Read the hourly report:** about an hour behind.
3. **Use the session logs:** real time.

I'd go with 1. Which do you want?`;

test("a list of alternatives is one card that fills the prompt with the number", async ($, on) => {
  const w = world(on);
  let messages: Array<{ role: "assistant"; text: string; toolUses: []; uuid: string }> = [];
  on("session.messages", () => ({ value: messages }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("ui.place", () => ({ value: { isPlaced: false, reason: "no surface in the test" } }));
  await start($);
  messages = [{ role: "assistant", text: MENU, toolUses: [], uuid: "menu-round" }];
  await ends($, MENU);
  const cards = await $.ui.mount({
    plugin: "answer",
    surface: "terminal",
    component: "AssistantMessage",
    requestId: "menu-round",
    props: { text: MENU, isFirstOfReply: true },
  });
  // The numbers the list printed are the row tags, and the row's words come without them.
  expect(await cards.find({ key: "question-0-choose-1" })).toBeDefined();
  await cards.press({ key: "question-0-choose-1" });
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("2");
  await cards.unmount();
});

test("Terminal cards can match a transcript row when the engine omits its UUID", async ($, on) => {
  world(on);
  let messages: Array<{ role: "assistant"; text: string; toolUses: [] }> = [];
  on("session.messages", () => ({ value: messages }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("ui.place", () => ({ value: { isPlaced: false, reason: "no surface in the test" } }));
  await start($);
  messages = [{ role: "assistant", text: GRILLING, toolUses: [] }];
  await ends($, GRILLING);
  const cards = await $.ui.mount({
    plugin: "answer",
    surface: "terminal",
    component: "AssistantMessage",
    requestId: "assistant-row",
    props: { text: GRILLING, isFirstOfReply: true },
  });
  const count = async () => (await cards.find({ key: "round-count" }))?.props.label;
  expect(await count()).toBe("0 of 3 answered");
  await cards.press({ key: "question-0-choose-1" });
  expect(await count()).toBe("1 of 3 answered");

  // Filling the prompt doesn't mark the round as sent.
  await cards.press({ key: "round-fill" });
  expect(await cards.find({ type: "Text", text: /✓ Sent/ })).toBeUndefined();
  await cards.press({ key: "question-0-choose-0" });
  await $.prompt.submit({ text: "Q1: B", origin: { kind: "composer" }, wait: false });
  // The sent round's row says so and offers nothing more: no count to press, no Fill.
  expect(await cards.find({ type: "Text", text: /✓ Sent/ })).toBeDefined();
  expect(await cards.find({ key: "round-count" })).toBeUndefined();
  expect(await cards.find({ key: "round-fill" })).toBeUndefined();
  await cards.unmount();
});

test("a turn that ends on questions offers the form; the person's next send drops it", async ($, on) => {
  world(on);
  await ends($, GRILLING);
  expect(await hint($)).toContain("Answer 3 questions");
  await $.prompt.submit({ text: "never mind", wait: false, origin: { kind: "composer" } });
  expect(await hint($)).toBeUndefined();
  await ends($, PLAIN);
  expect(await hint($)).toBeUndefined();
});

test("a background task's turn leaves the round and its answers alone", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await $.command.run(RUN);

  await $.prompt.submit({
    text: "<task-notification>build finished</task-notification>",
    wait: false,
    isMeta: true,
    origin: { kind: "task-notification" },
  });
  await ends($, PLAIN);
  expect(await hint($)).toContain("1 of 3");
  // The same round asked again keeps its answers too.
  await ends($, GRILLING);
  expect(await hint($)).toContain("1 of 3");
});

// The band as core hands it over once each plugin's row settled: this one's and another's.
const row = (plugin: string) => ({
  plugin,
  tree: { type: "Text" as const, props: {}, children: [`${plugin}'s row`] },
});
const LIST = {
  plugin: "answer",
  component: "AbovePromptList",
  props: { ...BAND.props, rows: [row("neighbour"), row("answer")] },
  surface: "terminal",
} as const;

test("send on the review submits the reply as a message and drops the round, keeping the draft", async ($, on) => {
  const w = world(on, "and keep it short");
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.press({ key: "tab:review" });
  await drawn.press({ key: "send" });
  await drawn.unmount();
  expect(w.submitted).toEqual(["Q1: B"]);
  expect(w.box).toBe("and keep it short");
  expect(await hint($)).toBeUndefined();
});

test("a pick list routes each item to its own next step", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, MINE);
  expect(await hint($)).toContain("Pick from 2 items");
  await $.command.run(RUN);
  const drawn = await $.ui.mount({ ...BAND, surface: "desktop" });
  await pick(w, drawn, "e0");
  await typeIn(drawn, "note", "");
  await pick(w, drawn, "e1");
  await typeIn(drawn, "note", "");
  await drawn.press({ key: "fill" });
  await drawn.unmount();
  expect(w.box).toBe("do 1\n2 → /grill-me");
});

test("a new round replaces the one before it, answers and all", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await ends($, MINE);
  // Nothing of the round before is carried over: the offer counts no answers.
  expect(await hint($)).toBe("Pick from 2 items");
});

/**
 * What the mod keeps with the conversation, as the transcript holds it: each value's last write
 * that said `lasts`, and the values written without it, which would stop one coming back.
 */
function kept(on: On) {
  const values = new Map<string, unknown>();
  const unkept: string[] = [];
  on("state.set", (_$, e, next) => {
    // The seated cards and what the prompt holds now belong to the process.
    if (e.plugin === "answer" && e.key !== "transcript" && e.key !== "live") {
      if (e.lasts === "transcript") values.set(e.key, e.value);
      else unkept.push(e.key);
    }
    return next(e);
  });
  return { values, unkept };
}

test("every write of the round and of a round set aside says it lasts with the conversation", async ($, on) => {
  const w = world(on);
  const k = kept(on);
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await $.prompt.submit({ text: "wait", wait: false, origin: { kind: "composer" } });
  const back = await form($);
  await back.press({ key: "tab:review" });
  await back.press({ key: "send" });
  await back.unmount();
  // One write without it would stop the value coming back on a resume, a fork or a rewind.
  expect(k.unkept).toEqual([]);
  expect([...k.values.keys()].sort()).toEqual(["aside", "current"]);
  // What a resume brings back: the round was sent, and nothing is set aside.
  expect(k.values.get("current")).toEqual({ shape: "current-11", value: null });
  expect(k.values.get("aside")).toEqual({ shape: "aside-1", value: null });
});

test("a send sets an answered round aside, and /answer brings it back with its answers", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await $.prompt.submit({
    text: "wait, one more thing",
    wait: false,
    origin: { kind: "composer" },
  });
  expect(await hint($)).toBeUndefined();
  expect(w.toasts).toHaveLength(1);
  expect(w.toasts[0]).toMatch(/^1 answer set aside/);
  // The round comes back as it was left: its answer marked, its first question showing.
  const back = await form($);
  expect(await chosen(back)).toBe(1);
  expect(await asking(back, /Should every focus default/)).toBeDefined();
  await back.unmount();
});

test("a round nothing was answered in is set aside too, without a word", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, GRILLING);
  await $.prompt.submit({
    text: "how would Q2 work?",
    wait: false,
    origin: { kind: "composer" },
  });
  expect(await hint($)).toBeUndefined();
  expect(w.toasts).toEqual([]);
  const back = await form($);
  expect(await asking(back, /Should every focus default/)).toBeDefined();
  await back.unmount();
});

test("an answered round a new one replaces is set aside until the new one is sent", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await ends($, MINE);
  expect(w.toasts).toEqual([
    "1 answer set aside for the new questions: once those are sent, /answer brings it back.",
  ]);
  const mine = await form($);
  await pick(w, mine, "e0");
  await mine.press({ key: "tab:review" });
  await mine.press({ key: "send" });
  await mine.unmount();
  const back = await form($);
  expect(await asking(back, /Should every focus default/)).toBeDefined();
  expect(await chosen(back)).toBe(1);
  await back.unmount();
});

test("a send with nothing in it leaves the round where it is", async ($, on) => {
  world(on);
  await start($);
  await ends($, GRILLING);
  await $.prompt.submit({ text: "   ", wait: false, origin: { kind: "composer" } });
  expect(await hint($)).toContain("Answer 3 questions");
});

test("sending the reply the form filled answers the round", async ($, on) => {
  const w = world(on, "and keep it short");
  await start($);
  await ends($, GRILLING);
  const drawn = await band($, FORM);
  await drawn.press({ key: "answer" });
  await pick(w, drawn, "e1");
  await drawn.press({ key: "tab:review" });
  await drawn.press({ key: "fill" });
  expect(w.box).toBe("Q1: B\n\nand keep it short");
  await drawn.unmount();
  // The reply, with the person's own draft under it, answers the round: nothing is set aside.
  await $.prompt.submit({ text: w.box, wait: false, origin: { kind: "composer" } });
  expect(w.toasts).toEqual([]);
  expect(await hint($)).toBeUndefined();
  await $.command.run(RUN);
  expect(await hint($)).toBeUndefined();
});

test("a fill over a draft of only spaces keeps the draft under the reply", async ($, on) => {
  const w = world(on, "   ");
  await start($);
  await ends($, GRILLING);
  const drawn = await band($, FORM);
  await drawn.press({ key: "answer" });
  await pick(w, drawn, "e1");
  await drawn.press({ key: "tab:review" });
  await drawn.press({ key: "fill" });
  expect(w.box).toBe("Q1: B\n\n   ");
  await drawn.unmount();
});

test("a command's send sets the round aside too", async ($, on) => {
  const w = world(on);
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await $.prompt.submit({ text: "/help", wait: false, origin: { kind: "composer" } });
  const back = await form($);
  expect(await chosen(back)).toBe(1);
  await back.unmount();
});

test("a send the engine refuses keeps the round and its answers", async ($, on) => {
  const w = world(on, "and keep it short");
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.press({ key: "tab:review" });
  // A refused submit resolves `{ drop }`, as a hook's or core's refusal does; it does not throw.
  w.refuses = true;
  await drawn.press({ key: "send" });
  expect(w.submitted).toEqual([]);
  expect(w.box).toBe("and keep it short");
  expect(w.toasts).toHaveLength(1);
  expect(w.toasts[0]).toMatch(/didn't send/);
  // The round the hook dropped before the refusal is back, its answer with it.
  await drawn.press({ key: "quit" });
  expect(await offerSays(drawn)).toContain("1 of 3");
  await drawn.unmount();
});

test("nothing runs or is read outside the session: the form needs no hub", async ($, on) => {
  const w = world(on);
  const reached: string[] = [];
  on("process.run", (_, e) => {
    reached.push(e.argv.join(" "));
    throw new Error("no process");
  });
  on("fs.stat", () => {
    reached.push("fs.stat");
    throw new Error("no file");
  });
  await start($);
  await ends($, GRILLING);
  const drawn = await form($);
  await pick(w, drawn, "e1");
  await drawn.unmount();
  await $.command.run(RUN);
  expect(await hint($)).toContain("1 of 3");
  expect(reached).toEqual([]);
});

/** The open field, a write-in or a note: each opening of one has a key of its own. */
const field = async (drawn: Pick<Mounted, "findAll">, name: "write" | "note") =>
  (await drawn.findAll({ type: "Input" })).find((e) => e.key?.startsWith(`${name}:${name}-field-`));

/** Types into the open field, as `input` does into a keyed one. */
const typeIn = async (
  drawn: Pick<Mounted, "findAll" | "input">,
  name: "write" | "note",
  text: string,
  kind?: "change",
) =>
  drawn.input({
    key: (await field(drawn, name))?.key ?? `${name}-field`,
    text,
    ...(kind ? { kind } : {}),
  });

/** The offer's words, which a graphical surface sets beside its button rather than in it. */
const offerSays = async (drawn: Pick<Mounted, "findAll">) =>
  (await drawn.findAll({ type: "Text" }))
    .map((e) => e.text)
    .find((t) => /^(Answer|Pick from) /.test(t));

/** The tick beside an answered question's tab. */
/** The marks that say an answer is chosen: an icon before its letter, not a filled Button. */
const chosen = async (drawn: Pick<Mounted, "findAll">) =>
  (await drawn.findAll({ type: "Svg" })).filter((e) => e.props.alt === "Chosen").length;

const ticked = async (drawn: Pick<Mounted, "findAll">) =>
  (await drawn.findAll({ type: "Svg" })).find((e) => e.props.alt === "Done");

/** The question shown: its title, as the form's markdown heading draws it. */
const asking = (drawn: Pick<Mounted, "find">, title: RegExp) =>
  drawn.find({ type: "Markdown", text: title });

test("in the round editor a digit answers the shown card's row, as its letter does", async ($, on) => {
  const w = world(on);
  let messages: Array<{ role: "assistant"; text: string; toolUses: [] }> = [];
  on("session.messages", () => ({ value: messages }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("ui.place", () => ({ value: { isPlaced: false, reason: "no surface in the test" } }));
  await start($);
  messages = [{ role: "assistant", text: GRILLING, toolUses: [] }];
  await ends($, GRILLING);
  const bar = await band($);
  // The bar binds the digits in the same hidden box as the letters.
  expect((await bar.find({ key: "kit-key-1" }))?.props.hotkey).toBe("1");
  expect((await bar.find({ key: "kit-key-3" }))?.props.hotkey).toBe("3");
  await bar.press({ key: "kit-key-2" });
  await bar.unmount();
  const cards = await $.ui.mount({
    plugin: "answer",
    surface: "terminal",
    component: "AssistantMessage",
    requestId: "assistant-row",
    props: { text: GRILLING, isFirstOfReply: true },
  });
  expect((await cards.find({ key: "round-count" }))?.props.label).toBe("1 of 3 answered");
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("Q1: B");
  await cards.unmount();
});

test("the closing row's count goes back to the first question and scrolls to the round's top", async ($, on) => {
  world(on);
  let messages: Array<{ role: "assistant"; text: string; toolUses: [] }> = [];
  on("session.messages", () => ({ value: messages }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("ui.place", () => ({ value: { isPlaced: false, reason: "no surface in the test" } }));
  await start($);
  messages = [{ role: "assistant", text: GRILLING, toolUses: [] }];
  await ends($, GRILLING);
  const bar = await band($);
  await bar.press({ key: "kit-key-r" });
  expect((await bar.find({ key: "round-current" }))?.props.label).toBe("Review  0/3 answered");
  await bar.unmount();
  const cards = await $.ui.mount({
    plugin: "answer",
    surface: "terminal",
    component: "AssistantMessage",
    requestId: "assistant-row",
    props: { text: GRILLING, isFirstOfReply: true },
  });
  // Its scroll to the round's top is the engine's, seen in a real session (`count-click`).
  await cards.press({ key: "round-count" });
  const again = await band($);
  expect(await again.find({ key: "round-current" })).toBeDefined();
  expect((((await again.find({ key: "round-current" }))?.props.label ?? "") as string).trim()).toBe(
    "Q1/3",
  );
  await again.unmount();
  await cards.unmount();
});

/** A terminal session whose transcript holds `text`, as the last reply; its round's cards. */
async function terminalRound($: Engine, on: On, text: string) {
  on("session.messages", () => ({ value: [{ role: "assistant", text, toolUses: [] }] }));
  on("session.surfaces", () => ({ value: ["terminal"] }));
  on("ui.place", () => ({ value: { isPlaced: false, reason: "no surface in the test" } }));
  await start($);
  await ends($, text);
  return $.ui.mount({
    plugin: "answer",
    surface: "terminal",
    component: "AssistantMessage",
    requestId: "assistant-row",
    props: { text, isFirstOfReply: true },
  });
}

test("a pick list is cards on a terminal: each row lettered, the write-in last", async ($, on) => {
  const w = world(on);
  const cards = await terminalRound($, on, MINE);
  // Its rows print no letter of their own; the card gives them one by their place.
  expect((await cards.find({ key: "question-0-choose-0" }))?.props.label).toMatch(
    /^\s*A ○ Build it/,
  );
  expect((await cards.find({ key: "question-0-write" }))?.props.label).toMatch(
    /^\s*B ○ Something else/,
  );
  expect((await cards.find({ key: "question-1-choose-1" }))?.props.label).toMatch(
    /^\s*B ○ Route to \/grill-me/,
  );
  await cards.press({ key: "question-0-choose-0" });
  await cards.press({ key: "question-1-choose-1" });
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("do 1\n2 → /grill-me");
  // Its letters are the band's keys too.
  const bar = await band($);
  await bar.press({ key: "kit-key-a" });
  await bar.unmount();
  expect((await cards.find({ key: "question-1-choose-0" }))?.props.label).toMatch(
    /^\s*A ● Build it/,
  );
  await cards.unmount();
});

const SEVERAL =
  "**Q1. Which checks should run?**\n\n- **A.** lint\n- **B.** types\n- **C.** tests\n\n> **Recommended:** A and C.";

test("a card whose recommendation names several takes several: a press adds a row or takes it out", async ($, on) => {
  const w = world(on);
  const cards = await terminalRound($, on, SEVERAL);
  const row = async (at: number) =>
    (await cards.find({ key: `question-0-choose-${at}` }))?.props.label as string;
  expect(await row(0)).toMatch(/^\s*A □ lint/);
  await cards.press({ key: "question-0-choose-0" });
  await cards.press({ key: "question-0-choose-1" });
  // Both stay taken, and the marks stay the several kind.
  expect(await row(0)).toMatch(/^\s*A ■ lint/);
  expect(await row(1)).toMatch(/^\s*B ■ types/);
  expect(await row(2)).toMatch(/^\s*C □ tests/);
  // The band's letters add and take out too.
  const bar = await band($);
  await bar.press({ key: "kit-key-c" });
  await bar.press({ key: "kit-key-a" });
  await bar.unmount();
  expect(await row(0)).toMatch(/^\s*A □ lint/);
  expect(await row(2)).toMatch(/^\s*C ■ tests/);
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("Q1: B, C");
  await cards.unmount();
});

/** The band's words, a hint per Text, as its row draws them. */
const bandSays = async (drawn: Pick<Mounted, "findAll">) =>
  (await drawn.findAll({ type: "Text" })).map((e) => e.text).join(" ");

/** The band, given the keys by the person's own move of the ring into it. */
async function bandWithKeys($: Engine) {
  const bar = await $.ui.mount({ ...BAND, surface: "terminal", requestId: "band" });
  await $.ui.focus({
    component: "AbovePrompt",
    requestId: "band",
    element: "round-current",
    origin: { kind: "person" },
  });
  return bar;
}

test("s on the review sends the reply, as its Send does", async ($, on) => {
  const w = world(on, "and keep it short");
  await (await terminalRound($, on, GRILLING)).unmount();
  const bar = await bandWithKeys($);
  await bar.press({ key: "kit-key-b" });
  await bar.press({ key: "kit-key-r" });
  expect(await bandSays(bar)).toContain("s send");
  const sending = bar.press({ key: "kit-key-s" });
  await w.clock.advance(100);
  await sending;
  await bar.unmount();
  expect(w.submitted).toEqual(["Q1: B"]);
  expect(w.box).toBe("and keep it short");
});

test("x clears the shown question's answer", async ($, on) => {
  world(on);
  const cards = await terminalRound($, on, GRILLING);
  const bar = await bandWithKeys($);
  await bar.press({ key: "kit-key-b" });
  expect((await cards.find({ key: "round-count" }))?.props.label).toBe("1 of 3 answered");
  expect(await bandSays(bar)).toContain("x clear");
  await bar.press({ key: "kit-key-x" });
  expect((await cards.find({ key: "round-count" }))?.props.label).toBe("0 of 3 answered");
  expect(await bandSays(bar)).not.toContain("x clear");
  await bar.unmount();
  await cards.unmount();
});

test("y takes a recommendation of several in one key", async ($, on) => {
  const w = world(on);
  const cards = await terminalRound($, on, SEVERAL);
  const row = async (at: number) =>
    (await cards.find({ key: `question-0-choose-${at}` }))?.props.label as string;
  const bar = await bandWithKeys($);
  expect(await bandSays(bar)).toContain("y take");
  await bar.press({ key: "kit-key-y" });
  await bar.unmount();
  expect(await row(0)).toMatch(/^\s*A ■ lint/);
  expect(await row(1)).toMatch(/^\s*B □ types/);
  expect(await row(2)).toMatch(/^\s*C ■ tests/);
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("Q1: A, C");
  await cards.unmount();
});

test("on a terminal the band is the cards' key guide, never a form", async ($, on) => {
  const w = world(on);
  const cards = await terminalRound($, on, GRILLING);
  await cards.unmount();
  const guide = await $.ui.mount({
    ...BAND,
    surface: "terminal",
    viewport: { columns: 100, rows: 40, isFullscreen: true },
  });
  expect((((await guide.find({ key: "round-current" }))?.props.label ?? "") as string).trim()).toBe(
    "Q1/3",
  );
  expect(await guide.find({ key: "answer" })).toBeUndefined();
  await guide.unmount();
  // `/answer` brings the shown card into view and leaves the band as it was.
  const run = $.command.run(RUN);
  await w.clock.advance(100);
  await run;
  const bar = await band($);
  expect(await bar.find({ key: "round-current" })).toBeDefined();
  expect(await bar.find({ key: "e0" })).toBeUndefined();
  await bar.unmount();
});

test("scrolled back, the band says a question waits below and a press jumps to it", async ($, on) => {
  world(on);
  await (await terminalRound($, on, GRILLING)).unmount();
  const words = async (props: object) => {
    const drawn = await $.ui.mount({
      ...BAND,
      surface: "terminal",
      props: { ...BAND.props, ...props },
      viewport: { columns: 100, rows: 40, isFullscreen: true },
    });
    return drawn;
  };
  // Not scrolled back, or no view at all: the band is what it always was.
  for (const props of [{ view: { isScrolledBack: false } }, { view: {} }]) {
    const quiet = await words(props);
    expect(await quiet.find({ key: "below" })).toBeUndefined();
    expect(await quiet.find({ key: "round-current" })).toBeDefined();
    await quiet.unmount();
  }
  const back = await words({ view: { isScrolledBack: true } });
  const below = await back.find({ key: "below" });
  expect(below?.props.label).toBe("A question waits below");
  // The test engine has no transcript to scroll: it refuses `$.ui.scroll`, and that refusal is
  // how the test sees the press reach it (a real session's jump is `scrolledBack`).
  const refused = await back.press({ key: "below" }).then(
    () => "",
    (error: Error) => String(error),
  );
  expect(refused).toContain("no implementation for ui.scroll");
  await back.unmount();
});

test("scrolled back in a round taller than the screen, the band keeps its key hints", async ($, on) => {
  world(on);
  await (await terminalRound($, on, GRILLING)).unmount();
  const mount = (rows: number) =>
    $.ui.mount({
      ...BAND,
      surface: "terminal",
      props: { ...BAND.props, view: { isScrolledBack: true } },
      viewport: { columns: 100, rows, isFullscreen: true },
    });
  // The mod's own reveal of such a round leaves the transcript off its foot with the question in
  // view, so the flag alone does not say the person scrolled away.
  const tall = await mount(12);
  expect(await tall.find({ key: "below" })).toBeUndefined();
  expect(await tall.find({ key: "round-current" })).toBeDefined();
  await tall.unmount();
  const fits = await mount(40);
  expect(await fits.find({ key: "below" })).toBeDefined();
  await fits.unmount();
});

/** What the person types into the prompt, as one edit at its end. The test's `$` has no type for it. */
const typeInPrompt = async ($: Engine, w: World, inputText: string) => {
  const at = w.box.length;
  const prompt = $.prompt as unknown as {
    edit: (e: PromptEditInput) => Promise<PromptEditResult>;
  };
  const edited = await prompt.edit({
    origin: { kind: "composer" },
    text: w.box,
    cursor: at,
    start: at,
    end: at,
    inputText,
  });
  w.box = edited.text;
};

/** The engine's side of an edit: the splice applied. */
const takesEdits = (on: On) =>
  on("prompt.edit", (_, e) => ({
    text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end),
    cursor: e.start + e.inputText.length,
  }));

/** Save or Cancel in the row above the prompt; Enter and Escape raise a `ui.key`, which no test can. */
const pressBar = async ($: Engine, key: "keep" | "cancel") => {
  const bar = await band($);
  await bar.press({ key });
  await bar.unmount();
};

test("the prompt writes a write-in: its row shows the words, Save keeps them and the draft comes back", async ($, on) => {
  const w = world(on, "Already typed");
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  const row = async () => (await cards.find({ key: "question-0-write" }))?.props.label as string;
  await cards.press({ key: "question-0-write" });
  expect(w.box).toBe("");
  expect(await row()).toMatch(/❯ D ○ Write your own answer/);
  await typeInPrompt($, w, "Default by");
  expect(await row()).toMatch(/❯ D ○ Default by$/);
  await typeInPrompt($, w, " team");
  expect(await row()).toMatch(/❯ D ○ Default by team$/);
  const bar = await band($);
  expect(await bandSays(bar)).toContain("Answer to Q1");
  await bar.unmount();
  await pressBar($, "keep");
  expect(await row()).toMatch(/D ● Default by team$/);
  expect(w.box).toBe("Already typed");
  expect(w.submitted).toEqual([]);
  await cards.unmount();
});

test("Cancel leaves the saved words and gives the draft back", async ($, on) => {
  const w = world(on, "Already typed");
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  const row = async () => (await cards.find({ key: "question-0-note" }))?.props.label as string;
  await cards.press({ key: "question-0-note" });
  await typeInPrompt($, w, "never mind");
  expect(await row()).toMatch(/❯ Note: never mind$/);
  await pressBar($, "cancel");
  expect(await row()).toMatch(/Note: Add a note$/);
  expect(w.box).toBe("Already typed");
  await cards.unmount();
});

test("a press on another control keeps what was typed, and an untouched field answers nothing", async ($, on) => {
  const w = world(on, "Already typed");
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  const label = async (key: string) => (await cards.find({ key }))?.props.label as string;
  await cards.press({ key: "question-0-note" });
  await typeInPrompt($, w, "mind the gap");
  // The row it is writing goes on being written.
  await cards.press({ key: "question-0-note" });
  expect(w.box).toBe("mind the gap");
  await cards.press({ key: "question-0-choose-1" });
  expect(await label("question-0-note")).toMatch(/Note: mind the gap$/);
  expect(await label("question-0-choose-1")).toMatch(/B ● /);
  expect(w.box).toBe("Already typed");
  await cards.press({ key: "question-0-write" });
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("Q1: B\n    Note: mind the gap\n\nAlready typed");
  await cards.unmount();
});

test("a send that carries the field's words saves them instead", async ($, on) => {
  const w = world(on, "Already typed");
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await cards.press({ key: "question-0-write" });
  const sent = await $.prompt.submit({
    text: "Default by team",
    origin: { kind: "composer" },
    wait: false,
  });
  expect("drop" in sent && sent.drop).toBe("it is saved on the question card instead");
  await w.clock.advance(100);
  expect(w.submitted).toEqual([]);
  expect((await cards.find({ key: "question-0-write" }))?.props.label).toMatch(
    /D ● Default by team$/,
  );
  expect(w.box).toBe("Already typed");
  await cards.unmount();
});

test("a new round while the prompt writes gets its cards; the words stay with the old one", async ($, on) => {
  const w = world(on, "Already typed");
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await cards.press({ key: "question-0-write" });
  await typeInPrompt($, w, "Default by team");
  // A turn a background task woke says its news: the field stays open.
  await ends($, PLAIN);
  expect(w.box).toBe("Default by team");
  await ends($, MINE);
  expect(w.box).toBe("Already typed");
  // The old round takes no more answers, and shows this one.
  expect(await cards.find({ key: "question-0-write" })).toBeUndefined();
  expect(await cards.find({ type: "Text", text: /● Default by team/ })).toBeDefined();
  await cards.unmount();
  expect(await hint($)).toBe("Pick from 2 items");
});

test("a ! that starts an answer stays in it", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await cards.press({ key: "question-0-write" });
  await typeInPrompt($, w, "!");
  await w.clock.advance(10);
  await typeInPrompt($, w, "important");
  expect(w.box).toBe("!important");
  expect((await cards.find({ key: "question-0-write" }))?.props.label).toMatch(/○ !important$/);
  await cards.unmount();
});

test("while the prompt writes a note its row has the band to itself", async ($, on) => {
  world(on);
  // What core is left to stack, once asked: the band's own mount stacks its rows too.
  let stacked: string[] | undefined;
  on("ui.render", { component: "AbovePromptList", plugin: "*" }, (_, e, next) => {
    if (!stacked) return next(e);
    stacked = e.props.rows.map((r) => r.plugin);
    return { type: "Box", props: {}, children: [] };
  });
  await (await terminalRound($, on, GRILLING)).unmount();
  const bar = await band($);
  await bar.press({ key: "kit-key-n" });
  await bar.unmount();
  stacked = [];
  await (await $.ui.mount(LIST)).unmount();
  expect(stacked).toEqual(["answer"]);
});

// A graphical surface draws the form from the kit's patterns, not the terminal's rows: the offer
// is a status band; the tabs and the way out a toolbar; each answer a one-line row led by a Button
// of its letter, the chosen one opened in place with its note and the way on; the write-in a field
// that is always there. Every state is held to the style's rules (`expectNative`).
for (const surface of ["desktop", "vscode"] as const) {
  test(`${surface}: the offer is a status band whose button opens the form`, async ($, on) => {
    world(on);
    await start($, surface);
    await ends($, GRILLING);
    const offer = await band($, surface);
    expect(await offerSays(offer)).toBe("Answer 3 questions");
    expect((await offer.find({ key: "answer" }))?.props.label).toBe("Answer");
    await expectNative(offer);
    await offer.press({ key: "answer" });
    expect(await asking(offer, /Should every focus default/)).toBeDefined();
    await offer.unmount();
  });

  test(`${surface}: each answer is a row led by its letter; the one chosen opens with its note and the way on`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, GRILLING);
    const drawn = await form($, surface);
    expect(await asking(drawn, /Should every focus default/)).toBeDefined();
    for (const [key, letter, words] of [
      ["e0", "A", "Yes, one default for every kind."],
      ["e1", "B", "Default by kind."],
      ["e2", "C", "Add the bar as a second pick."],
    ] as const) {
      expect((await drawn.find({ type: "Button", key: `key:${key}` }))?.props.label).toBe(letter);
      expect(await drawn.find({ type: "Markdown", text: words })).toBeDefined();
    }
    // The recommendation is marked on its row, and its reason is in the body's line.
    expect(await drawn.find({ type: "Text", text: /^Recommended$/ })).toBeDefined();
    expect(
      await drawn.find({ type: "Markdown", text: /Recommended:\*\* A\. A per-kind table/ }),
    ).toBeDefined();
    // The write-in is a field on its own row, ready for a click; no Button stands in for it.
    expect(await field(drawn, "write")).toBeDefined();
    expect(await drawn.find({ type: "Button", key: "key:e3" })).toBeUndefined();
    // One tab per question and the review, the current one filled; the way out at the far edge.
    for (const key of ["q1", "q2", "review"])
      expect(await drawn.find({ type: "Button", key: `tab:${key}` })).toBeDefined();
    // The current one is a label: where the person is, not a control.
    expect(await drawn.find({ key: "tab:q0" })).toBeUndefined();
    expect((await drawn.find({ key: "tab:q1" }))?.props.dimColor).toBe(true);
    expect((await drawn.find({ key: "quit" }))?.props.label).toBe("Close");
    // Nothing is chosen: no way on is drawn yet, and nothing is filled but the tab.
    expect(await drawn.find({ key: "next" })).toBeUndefined();
    expect(await drawn.find({ key: "accept" })).toBeUndefined();
    expect(await field(drawn, "note")).toBeUndefined();
    await expectNative(drawn);

    await pick(w, drawn, "e1");
    expect(await chosen(drawn)).toBe(1);
    // The chosen row has its note's field under the answers, and Next, filled, after them.
    expect(await field(drawn, "note")).toBeDefined();
    expect((await drawn.find({ key: "next" }))?.props.label).toBe("Next");
    expect((await drawn.find({ key: "next" }))?.props.variant).toBe("primary");
    // Once the form goes on, the tab says the question is answered: a tick beside it.
    expect(await ticked(drawn)).toBeUndefined();
    await drawn.press({ key: "next" });
    expect(await ticked(drawn)).toBeDefined();
    await drawn.press({ key: "tab:q0" });
    await expectNative(drawn);
    await drawn.unmount();
  });

  test(`${surface}: a press on an answer, next, the yes and the review fill the prompt`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, GRILLING);
    const drawn = await form($, surface);
    await pick(w, drawn, "e1");
    await drawn.press({ key: "next" });
    expect(await asking(drawn, /Lower the per-generator/)).toBeDefined();
    // A recommendation with no options is one row, its Button its letter, as on a terminal.
    expect((await drawn.find({ key: "key:e0" }))?.props.label).toBe("A");
    expect(
      await drawn.find({ type: "Markdown", text: /Four generators still give 20–24\./ }),
    ).toBeDefined();
    await expectNative(drawn);
    await drawn.press({ key: "key:e0" });
    await drawn.press({ key: "next" });
    expect(await asking(drawn, /What should happen to/)).toBeDefined();
    await drawn.press({ key: "tab:review" });
    // The review: each question with its answer under it, a Button of its label back to it; Send filled.
    expect(await drawn.find({ type: "Text", text: /^Not answered$/ })).toBeDefined();
    expect(await drawn.find({ type: "Text", text: /^B: Default by kind\.$/ })).toBeDefined();
    expect(await drawn.find({ type: "Text", text: "Q3" })).toBeDefined();
    expect(await drawn.find({ type: "Text", text: "Q1" })).toBeDefined();
    expect(await drawn.find({ key: "go:item2" })).toBeUndefined();
    expect((await drawn.find({ key: "send" }))?.props.variant).toBe("primary");
    expect((await drawn.find({ key: "fill" }))?.props.variant).toBeUndefined();
    await expectNative(drawn);
    await drawn.press({ key: "fill" });
    await drawn.unmount();
    expect(w.box).toBe("Q1: B\nQ2: yes");
  });

  test(`${surface}: a negative recommendation keeps its answer when filled`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends(
      $,
      "**Q1. Show a separate card?**\n\n> **Recommended:** No. A plain reply is enough.",
    );
    const drawn = await form($, surface);
    expect((await drawn.find({ type: "Button", key: "key:e0" }))?.props.label).toBe("A");
    expect(await drawn.find({ type: "Markdown", text: "A plain reply is enough." })).toBeDefined();
    await expectNative(drawn);
    await drawn.press({ key: "key:e0" });
    await drawn.press({ key: "tab:review" });
    expect(await drawn.find({ type: "Text", text: "No. A plain reply is enough." })).toBeDefined();
    await drawn.press({ key: "fill" });
    await drawn.unmount();
    expect(w.box).toBe("Q1: No. A plain reply is enough.");
  });

  test(`${surface}: the tabs, skip, the note and the review's rows are clicks too`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, GRILLING);
    const drawn = await form($, surface);
    // A note on a question with no answer: asked for, it is a field under the answers.
    await drawn.press({ key: "note" });
    expect(await field(drawn, "note")).toBeDefined();
    await drawn.press({ key: "tab:q2" });
    expect(await asking(drawn, /What should happen to/)).toBeDefined();
    await drawn.press({ key: "tab:q1" });
    expect(await asking(drawn, /Lower the per-generator/)).toBeDefined();
    await drawn.press({ key: "skip" });
    expect(await asking(drawn, /What should happen to/)).toBeDefined();
    // Picking B replaces A.
    await drawn.press({ key: "key:e0" });
    await drawn.press({ key: "key:e1" });
    expect(await chosen(drawn)).toBe(1);
    expect((await drawn.find({ key: "next" }))?.props.variant).toBe("primary");
    await expectNative(drawn);
    await typeIn(drawn, "note", "use B", "change");
    await drawn.press({ key: "tab:review" });
    expect(await drawn.find({ type: "Text", text: /^B: / })).toBeDefined();
    expect(await drawn.find({ type: "Text", text: "Note: use B" })).toBeDefined();
    // A review row goes back to its question.
    await drawn.press({ key: "tab:q0" });
    expect(await asking(drawn, /Should every focus default/)).toBeDefined();
    await drawn.press({ key: "tab:review" });
    await drawn.press({ key: "send" });
    await drawn.unmount();
    expect(w.submitted).toHaveLength(1);
    expect(w.submitted[0]).toContain("Q3: B");
  });

  test(`${surface}: the write-in is a field always there; Enter keeps it and goes on`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, GRILLING);
    const drawn = await form($, surface);
    await typeIn(drawn, "write", "A per-kind table, but generated.");
    expect(await asking(drawn, /Lower the per-generator/)).toBeDefined();
    await drawn.press({ key: "tab:q0" });
    // Written, it is the answer: the field holds the words, and the way on is filled.
    expect((await field(drawn, "write"))?.props.value).toBe("A per-kind table, but generated.");
    expect((await drawn.find({ key: "next" }))?.props.variant).toBe("primary");
    await expectNative(drawn);
    await drawn.press({ key: "tab:review" });
    await drawn.press({ key: "fill" });
    await drawn.unmount();
    expect(w.box).toBe("Q1: A per-kind table, but generated.");
  });

  test(`${surface}: the review's send submits the reply, and the way out folds the form`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, GRILLING);
    const drawn = await form($, surface);
    await pick(w, drawn, "e1");
    await drawn.press({ key: "tab:review" });
    await drawn.press({ key: "send" });
    await drawn.unmount();
    expect(w.submitted).toEqual(["Q1: B"]);

    await ends($, GRILLING);
    const again = await form($, surface);
    await again.press({ key: "quit" });
    expect(await offerSays(again)).toBe("Answer 3 questions");
    await expectNative(again);
    await again.unmount();
  });

  test(`${surface}: an option of any length wraps beside its letter, whole`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    const words = "an option that runs on well past what one button holds";
    await ends($, `**Q1. Which one?**\n\n- **A.** ${words}\n- **B.** Short`);
    const drawn = await form($, surface);
    expect((await drawn.find({ key: "key:e0" }))?.props.label).toBe("A");
    expect(await drawn.find({ type: "Markdown", text: words })).toBeDefined();
    expect((await drawn.find({ key: "key:e1" }))?.props.label).toBe("B");
    await expectNative(drawn);
    await pick(w, drawn, "e0");
    expect(await chosen(drawn)).toBe(1);
    // The only question's way on is the review.
    expect((await drawn.find({ key: "next" }))?.props.label).toBe("Review");
    await expectNative(drawn);
    await drawn.unmount();
  });

  test(`${surface}: a recommendation of several options is one press`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends(
      $,
      "**Q1. Which checks should run?**\n\n- **A.** lint\n- **B.** types\n- **C.** tests\n\n> **Recommended:** A, B and C.",
    );
    const drawn = await form($, surface);
    expect((await drawn.find({ key: "accept" }))?.props.label).toBe("Take A, B, C");
    // It takes them all and goes on, here to the review.
    await drawn.press({ key: "accept" });
    expect(await drawn.find({ type: "Text", text: "A, B, C: lint; types; tests" })).toBeDefined();
    await expectNative(drawn);
    await drawn.press({ key: "fill" });
    await drawn.unmount();
    // Every answer is spelt out: "yes" for the whole round is one to type, not one to write.
    expect(w.box).toBe("Q1: A, B, C");
  });

  test(`${surface}: where the recommendation names several, each press adds an option or takes it out`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, SEVERAL);
    const drawn = await form($, surface);
    await pick(w, drawn, "e0");
    await pick(w, drawn, "e1");
    // Both are taken and the question is still the one shown: Next is the way on.
    expect(await chosen(drawn)).toBe(2);
    expect(await asking(drawn, /Which checks should run/)).toBeDefined();
    await expectNative(drawn);
    await pick(w, drawn, "e0");
    expect(await chosen(drawn)).toBe(1);
    await pick(w, drawn, "e2");
    await drawn.press({ key: "next" });
    expect(await drawn.find({ type: "Text", text: "B, C: types; tests" })).toBeDefined();
    await drawn.press({ key: "fill" });
    await drawn.unmount();
    expect(w.box).toBe("Q1: B, C");
  });

  test(`${surface}: a pick list and a long body keep every entry, the whole body and the style`, async ($, on) => {
    const w = world(on);
    await start($, surface);
    await ends($, MINE);
    expect(await offerSays(await band($, surface))).toBe("Pick from 2 items");
    const list = await form($, surface);
    // A pick's routes are lettered by their place, as the transcript's cards are.
    expect((await list.find({ key: "key:e0" }))?.props.label).toBe("A");
    expect(await list.find({ type: "Markdown", text: "Build it" })).toBeDefined();
    await expectNative(list);
    await pick(w, list, "e0");
    await list.press({ key: "tab:review" });
    await expectNative(list);
    await list.unmount();

    // A long body is drawn whole; its options follow it.
    await ends($, `${LONG}\n  It is cheap to keep.`);
    await $.command.run(RUN);
    const long = await $.ui.mount({
      ...BAND,
      props: { ...BAND.props, maxRows: 16 },
      surface,
    });
    // The body is whole, never cut behind a More: the band scrolls.
    expect(
      await long.find({ type: "Markdown", text: /Line 12 of what it hangs on/ }),
    ).toBeDefined();
    expect(await long.find({ key: "more" })).toBeUndefined();
    // An option's detail is under its words, not part of its Button.
    expect((await long.find({ key: "key:e1" }))?.props.label).toBe("B");
    expect(await long.find({ type: "Markdown", text: /^It is cheap to keep\.$/ })).toBeDefined();
    await expectNative(long);
    await long.unmount();
  });
}

// The transcript's cards on a graphical surface: the kit's card, held to the style's rules, with
// the write-in and the note opening in place.
for (const surface of ["desktop", "vscode"] as const) {
  test(`${surface}: the transcript's cards keep the style; a write-in and a note open in place`, async ($, on) => {
    const w = world(on, "Already typed");
    on("session.messages", () => ({
      value: [{ role: "assistant", text: GRILLING, toolUses: [], uuid: "round-uuid" }],
    }));
    on("session.surfaces", () => ({ value: [surface] }));
    await start($, surface);
    await ends($, GRILLING);
    const cards = await $.ui.mount({
      plugin: "answer",
      surface,
      component: "AssistantMessage",
      requestId: "block-of-the-assistant-message",
      props: { text: GRILLING, isFirstOfReply: true },
    });
    await expectNative(cards);
    // An answer is a letter's Button; the chosen one has its mark filled and takes a Clear answer.
    await cards.press({ key: "key:question-0-choose-1" });
    expect(await chosen(cards)).toBe(1);
    expect(await cards.find({ key: "question-0-clear" })).toBeDefined();
    await expectNative(cards);

    // The write-in opens in place with Save and Cancel; Enter saves it without the draft.
    await cards.press({ key: "key:question-1-write" });
    const write = await field(cards, "write");
    expect(write).toBeDefined();
    expect(await cards.find({ key: "keep" })).toBeDefined();
    expect((await cards.find({ key: "add-line" })) !== undefined).toBe(surface === "vscode");
    await expectNative(cards);
    await cards.input({ key: write?.key ?? "", text: "Use the existing schema.", kind: "change" });
    await cards.press({ key: "keep" });
    expect(await field(cards, "write")).toBeUndefined();
    expect(
      await cards.find({ type: "Text", text: /^Answer: Use the existing schema\.$/ }),
    ).toBeDefined();
    expect(w.box).toBe("Already typed");

    // A note opens the same way, and Cancel leaves what was saved.
    await cards.press({ key: "question-0-note" });
    const note = await field(cards, "note");
    expect(note).toBeDefined();
    await cards.input({ key: note?.key ?? "", text: "Use the managed instance.", kind: "change" });
    await cards.press({ key: "keep" });
    expect(
      await cards.find({ type: "Text", text: "Note: Use the managed instance." }),
    ).toBeDefined();
    await cards.press({ key: "question-0-note" });
    await cards.press({ key: "cancel" });
    expect(await field(cards, "note")).toBeUndefined();
    expect(
      await cards.find({ type: "Text", text: "Note: Use the managed instance." }),
    ).toBeDefined();
    await expectNative(cards);

    // Sending leaves the round in the transcript, marked Sent, with nothing to press.
    if (surface === "desktop") await cards.press({ key: "review" });
    await cards.press({ key: "send" });
    expect(w.submitted).toHaveLength(1);
    expect(await cards.find({ type: "Text", text: /^Sent$/ })).toBeDefined();
    expect(await cards.find({ key: "key:question-0-choose-1" })).toBeUndefined();
    await expectNative(cards);
    await cards.unmount();
  });
}

/** The labels of a card's rows, by their key's end. */
const rowOf = async (cards: Pick<Mounted, "find">, key: string) =>
  (await cards.find({ key }))?.props.label as string | undefined;
const sends = ($: Engine, text: string) =>
  $.prompt.submit({ text, wait: false, origin: { kind: "composer" } });

test("answers typed in the prompt show on the cards, and the send carries them as the reply", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b");
  expect(await rowOf(cards, "question-0-choose-1")).toMatch(/B ● /);
  expect(await rowOf(cards, "round-count")).toContain("1 of 3 answered");
  await typeInPrompt($, w, " 2 yes, but only on main");
  const bar = await band($);
  expect(await bandSays(bar)).toContain("Enter sends 2 of 3 answers");
  await bar.unmount();
  const sent = await sends($, w.box);
  expect("text" in sent && sent.text).toBe("Q1: B\nQ2: yes, but only on main");
  expect(w.submitted).toEqual(["Q1: B\nQ2: yes, but only on main"]);
  // Sent, with the answers it was sent with.
  expect(await cards.find({ type: "Text", text: /✓ Sent/ })).toBeDefined();
  expect(await cards.find({ type: "Text", text: /● yes, but only on main/ })).toBeDefined();
  expect(w.toasts).toEqual([]);
  await cards.unmount();
});

test("typed answers taken out again leave the cards as they were, and a message is left alone", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b");
  w.box = "";
  await typeInPrompt($, w, "1 more thing");
  expect(await rowOf(cards, "question-0-choose-1")).toMatch(/B ○ /);
  await sends($, w.box);
  expect(w.submitted).toEqual(["1 more thing"]);
  await cards.unmount();
});

test("a press on a card takes the typed answers there first", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b\n\nthen push");
  await cards.press({ key: "question-2-choose-0" });
  expect(w.box).toBe("then push");
  expect(await rowOf(cards, "question-0-choose-1")).toMatch(/B ● /);
  expect(await rowOf(cards, "question-2-choose-0")).toMatch(/A ● /);
  await cards.unmount();
});

test("a key on the cards leaves the typed answers in the prompt, whose Enter sends the cards'", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b 3a\n\nthen push");
  const bar = await band($);
  // Emptying the prompt would hand it the keyboard in the middle of the keys.
  await bar.press({ key: "kit-key-c" });
  await bar.unmount();
  expect(w.box).toBe("1b 3a\n\nthen push");
  expect(await rowOf(cards, "question-0-choose-2")).toMatch(/C ● /);
  expect(await rowOf(cards, "question-2-choose-0")).toMatch(/A ● /);
  await sends($, w.box);
  expect(w.submitted).toEqual(["Q1: C\nQ3: A\n\nthen push"]);
  expect(await cards.find({ type: "Text", text: /✓ Sent/ })).toBeDefined();
  await cards.unmount();
});

test("typed answers the engine refuses leave the round as it was", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b");
  w.refuses = true;
  await sends($, w.box);
  expect(await cards.find({ type: "Text", text: /✓ Sent/ })).toBeUndefined();
  expect(await rowOf(cards, "round-count")).toContain("of 3 answered");
  await cards.unmount();
});

test("typed answers go to the round they were typed for when a new one arrives", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b");
  await ends($, MINE);
  expect(w.box).toBe("");
  expect(w.toasts[0]).toMatch(/^1 answer set aside/);
  await cards.unmount();
  expect(await hint($)).toBe("Pick from 2 items");
});

test("? asks about a question: the words go out as a message and the round stays open", async ($, on) => {
  const w = world(on, "Already typed");
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await cards.press({ key: "question-0-choose-1" });
  await cards.press({ key: "question-1-ask" }).catch(async () => {
    // Only the keyboard's card offers it: the second one once it has the keys.
    await cards.press({ key: "question-1-note" });
    await pressBar($, "cancel");
    await cards.press({ key: "question-1-ask" });
  });
  expect(w.box).toBe("");
  await typeInPrompt($, w, "what would six cost?");
  expect(await cards.find({ type: "Text", text: /Ask: what would six cost\?/ })).toBeDefined();
  await pressBar($, "keep");
  await w.clock.advance(100);
  expect(w.submitted).toEqual(["About Q2: what would six cost?"]);
  expect(w.box).toBe("Already typed");
  expect(w.toasts).toEqual([]);
  expect(await rowOf(cards, "question-0-choose-1")).toMatch(/B ● /);
  // The turn it starts asks nothing new: the round still waits.
  await ends($, PLAIN);
  expect(await rowOf(cards, "round-count")).toContain("1 of 3 answered");
  await cards.unmount();
});

test("a question typed with its label keeps the round, and a filled one is still the reply", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const cards = await terminalRound($, on, GRILLING);
  await sends($, "Q2: what would six cost?");
  expect(w.submitted).toEqual(["Q2: what would six cost?"]);
  await cards.press({ key: "question-0-write" });
  await typeInPrompt($, w, "is it needed?");
  await pressBar($, "keep");
  await cards.press({ key: "round-fill" });
  expect(w.box).toBe("Q1: is it needed?");
  await sends($, w.box);
  expect(await cards.find({ type: "Text", text: /✓ Sent/ })).toBeDefined();
  await cards.unmount();
});

test("one press takes the recommendations left, over nothing already answered", async ($, on) => {
  world(on);
  const cards = await terminalRound($, on, GRILLING);
  await cards.press({ key: "question-0-choose-1" });
  expect(await rowOf(cards, "round-take")).toBe("Take 1 recommended");
  await cards.press({ key: "round-take" });
  expect(await rowOf(cards, "round-count")).toContain("2 of 3 answered");
  expect(await rowOf(cards, "question-0-choose-1")).toMatch(/B ● /);
  expect(await cards.find({ key: "round-take" })).toBeUndefined();
  await cards.unmount();
});

for (const surface of ["desktop", "vscode"] as const)
  test(`${surface}: the cards offer the recommendations left and a question back, in native parts`, async ($, on) => {
    const w = world(on, "Already typed");
    on("session.messages", () => ({
      value: [{ role: "assistant", text: GRILLING, toolUses: [], uuid: "native-round" }],
    }));
    on("session.surfaces", () => ({ value: [surface] }));
    await start($, surface);
    await ends($, GRILLING);
    const cards = await $.ui.mount({
      plugin: "answer",
      surface,
      component: "AssistantMessage",
      requestId: "native-round",
      props: { text: GRILLING, isFirstOfReply: true },
    });
    await expectNative(cards);
    await cards.press({ key: "take" });
    expect(await cards.find({ type: "Text", text: /2 of 3 answered/ })).toBeDefined();
    expect(await cards.find({ key: "take" })).toBeUndefined();
    await cards.press({ key: "question-1-ask" });
    await expectNative(cards);
    const asking = (await cards.findAll({ type: "Input" })).find((e) =>
      e.key?.includes("ask-field-"),
    );
    expect(asking).toBeDefined();
    await cards.input({ key: asking?.key ?? "", text: "what would six cost?", kind: "change" });
    await cards.press({ key: "keep" });
    expect(w.submitted).toEqual(["About Q2: what would six cost?"]);
    expect(w.box).toBe("Already typed");
    expect(await cards.find({ type: "Text", text: /2 of 3 answered/ })).toBeDefined();
    await cards.unmount();
  });

test("a sent round is kept with the conversation, and only its answers are", async ($, on) => {
  const w = world(on);
  takesEdits(on);
  const k = kept(on);
  const cards = await terminalRound($, on, GRILLING);
  await typeInPrompt($, w, "1b");
  await sends($, w.box);
  await cards.unmount();
  const sent = k.values.get("sent") as { shape: string; value: Record<string, unknown> };
  expect(sent.shape).toBe("sent-1");
  const [entry] = Object.values(sent.value) as { form: string; draft: { answers: unknown[] } }[];
  expect(entry?.draft.answers).toEqual([{ kind: "option", index: 1 }, null, null]);
  // The message is not kept twice: its cards are read from it again.
  expect(JSON.stringify(sent)).not.toContain("Scripts may still call it");
  expect(k.unkept).toEqual([]);
});
