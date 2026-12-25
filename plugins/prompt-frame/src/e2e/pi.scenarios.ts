import { fileURLToPath } from "node:url";
import {
  findText,
  gridLines,
  matches,
  region,
  type Pattern,
  type Region,
} from "@agents/testkit/screen.ts";
import { scenarios, type Step } from "@agents/testkit/scenario.ts";
import type { Session } from "@agents/testkit/session.ts";
import { sleep } from "@agents/testkit/session.ts";
import { checkout, dirty, start } from "./fixture.ts";
import { HUNSPELL } from "./hunspell.ts";

/**
 * The frame alone: the editor's top border with the session's label, the draft and the editor's
 * bottom rule. What pi draws under it is pi's own footer, which this app does not replace — the
 * line under the prompt belongs to `plugins/footer`.
 */
const frame: Region = (grid) => {
  const lines = gridLines(grid);
  const top = lines.findIndex((line) => line.startsWith("── "));
  if (top < 0) return undefined;
  let bottom = top + 1;
  while (bottom < lines.length && !/^─{10,}$/.test(lines[bottom] ?? "")) bottom++;
  return { x: 0, y: top, w: grid[0]?.length ?? 0, h: Math.min(bottom, lines.length - 1) - top + 1 };
};

/** The frame over pi's own footer, which is what a session with this app and no other looks like. */
const withStockFooter: Region = (grid) => {
  const lines = gridLines(grid);
  const top = lines.findIndex((line) => line.startsWith("── "));
  if (top < 0) return undefined;
  let bottom = lines.length - 1;
  while (bottom > top && lines[bottom] === "") bottom--;
  return { x: 0, y: top, w: grid[0]?.length ?? 0, h: bottom - top + 1 };
};

/** Names the session: the label on the top border, and the first thing in the title. */
const name: Step[] = [{ type: "/name Release cleanup" }, { press: "Enter" }];

/** A half-written prompt, the thing a control beside it must leave where it found it. */
const DRAFT = "Summarise the retry work";

/** Past pi's 1000-character threshold, so the draft holds a `[paste #1 …]` marker instead of it. */
const PASTED = Array.from(
  { length: 40 },
  (_, i) => `line ${i + 1}: the worker honours Retry-After and doubles the delay.`,
).join("\n");

/** One fix for the review's side call, as spellfix's own scenarios answer it. */
const FIX = { text: '<word text="teh" verdict="fix">the</word>' };

/** A draft with one word the stand-in hunspell rejects, so spellfix underlines it. */
const TYPO = "Please fix teh handler before the release";

/**
 * Throws unless a word of the draft is underlined on screen: a text read cannot see a style, and
 * the underlines are the whole of what the bridge draws.
 */
const underlined: Step = {
  run: async (s: Session) => {
    const deadline = Date.now() + 8000;
    for (;;) {
      const grid = await s.term.grid();
      const drawn = grid.some((row) => row.some((cell) => cell.underline_style !== "none"));
      if (drawn) return;
      if (Date.now() > deadline)
        throw new Error(`nothing is underlined; screen:\n${gridLines(grid).join("\n")}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  },
};

/**
 * The stand-ins this package's scenarios load beside the frame: another extension's footer
 * statuses, and a tool that asks the person a question while it runs.
 */
const STAND_IN = fileURLToPath(new URL("./stand-in.ts", import.meta.url));

const withStandIn = () => ({ ...start, plugins: ["prompt-frame"], args: ["-e", STAND_IN] });

/**
 * The context share pi estimates is a property of the prompt, so it moves between machines: the
 * snapshot keeps its cells and loses its digits, as the built-in context meter's is. pi animates
 * its working spinner in the border, so the frame it caught is masked to one glyph, which is the
 * one cell the spinner takes.
 */
const contextMask = [
  { pattern: /\d+(?:\.\d+)?%(?= \/ \d+k)/g },
  { pattern: /(?<=ctx )\d+(?:\.\d+)?%/g },
  { pattern: /[\u2800-\u28ff]/g, with: "•" },
];

/**
 * Throws unless the pointer lights `what` while it rests on it. The frame lets a hover lapse, since
 * pi sends nothing when the pointer rests or leaves, so a photographed screen shows the state after
 * it; the light itself is read from the cells under the pointer.
 */
const litByHover = (what: Pattern, text: string): Step => ({
  run: async (s: Session) => {
    const at = findText(await s.term.grid(), what)[0];
    if (!at) throw new Error(`${text} is not on screen to point at`);
    const before = (await s.term.grid())[at.y]?.[at.x]?.fg;
    await s.term.move(at.x, at.y);
    await sleep(150);
    const after = (await s.term.grid())[at.y]?.[at.x]?.fg;
    if (after === before)
      throw new Error(`the pointer on ${text} changed nothing; it is still ${String(before)}`);
  },
});

/**
 * Throws when the screen shows `what`: for a reading that must be absent rather than zero, or a
 * state word the frame must not claim while a dialog the person opened is up.
 */
const absent = (what: Pattern, why: string): Step => ({
  run: async (s: Session) => {
    await sleep(300);
    const lines = gridLines(await s.term.grid());
    const hit = lines.find((line) => matches(line, what));
    if (hit) throw new Error(`${why}: the screen still says "${hit.trim()}"`);
  },
});

/**
 * Throws unless the editor's top border says `what`: the border is the frame's own row, so a
 * reading only pi's stock footer could carry does not count as the frame's.
 */
const borderSays = (what: Pattern, why: string): Step => ({
  run: async (s: Session) => {
    await sleep(300);
    const lines = gridLines(await s.term.grid());
    const border = [...lines].reverse().find((line) => line.startsWith("── "));
    if (!border) throw new Error(`no border on screen ${why}`);
    if (!matches(border, what)) throw new Error(`${why}: the border says "${border.trim()}"`);
  },
});

/**
 * Throws when any cell of the screen holds a C0, DEL or C1 control: a label the frame did not
 * write must not reach a terminal as anything but text, on the wide row or the squeezed one.
 */
const noControls: Step = {
  run: async (s: Session) => {
    const grid = await s.term.grid();
    const row = grid.findIndex((cells) =>
      cells.some((cell) => /[\u0000-\u001f\u007f-\u009f]/.test(cell.char)),
    );
    if (row >= 0)
      throw new Error(
        `a control character reached the screen on row ${row}: ${String(
          gridLines(grid)[row],
        ).trim()}`,
      );
  },
};

/**
 * A frame with spellfix beside it. `spellfix`'s dictionary is the stand-in's, so which words are
 * underlined is the same on a machine with hunspell and on CI; its personal dictionary is the
 * run's, so a developer's learned words change nothing.
 */
const withSpellfix = (before: boolean) => ({
  ...start,
  plugins: before ? ["spellfix", "prompt-frame"] : ["prompt-frame", "spellfix"],
  bin: { hunspell: HUNSPELL },
  env: {
    PI_SPELLFIX_HUNSPELL: "hunspell",
    PI_SPELLFIX_DICTS: "en_US",
    PI_SPELLFIX_PERSONAL: "",
    PI_SPELLFIX_MODEL: "fixture/replay",
  },
});

export default scenarios({
  plugin: "prompt-frame",
  harness: "pi",
  // Hermetic: its own config with this plugin alone, so nothing of the person's setup shows. The
  // line under the editor is another plugin's (`plugins/footer`), so these screens are the frame's,
  // over pi's own footer.
  start: { ...start, plugins: ["prompt-frame"] },
  region: frame,
  mask: contextMask,
  scenarios: {
    frame: {
      about:
        "the frame around an empty prompt, with no other plugin: the session's name on the top border and the editor's own rules",
      setup: checkout,
      steps: [...name, { wait: "Release cleanup" }, noControls],
      extreme: true,
    },
    alone: {
      about:
        "the frame over pi's own footer: this app replaces no line, so a session with it alone keeps pi's, with the checkout and the model where pi draws them",
      setup: checkout,
      region: withStockFooter,
      steps: [
        ...name,
        { wait: "Release cleanup" },
        { wait: "feature/frame-extract" },
        { sleep: 500 },
      ],
    },
    draft: {
      about:
        "a half-written prompt with a pasted block: the frame keeps both, and the border its label",
      setup: checkout,
      steps: [...name, { type: DRAFT }, { paste: PASTED }, { wait: /\[paste #1 \+\d+ lines\]/ }],
    },
    failed: {
      about: "a turn that ended on an error: the border says failed beside the label",
      setup: checkout,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        turns: [{ error: "upstream refused the request" }],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: /failed/ },
      ],
    },
    metrics: {
      about:
        "a finished turn with no footer installed: the border carries the share of the window, the one reading an editor takes itself",
      test: "steps",
      setup: checkout,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        turns: [
          {
            text: "The frame is drawn by the prompt-frame plugin.",
            usage: { input: 12000, output: 250, cost: 0.4213 },
          },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The frame is drawn by the prompt-frame plugin." },
        borderSays(/\d+% \/ 200k/, "the frame's own reading of the window"),
      ],
    },
    chips: {
      about:
        "a click on each condense chip: the reasoning stops showing when the thinking chip is pressed, and the chip itself goes quiet",
      setup: checkout,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        turns: [
          {
            thinking: "Weighing the branch name.",
            text: "The frame is drawn by the prompt-frame plugin.",
          },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "Weighing the branch name." },
        { click: "\uf489" },
        { sleep: 300 },
        { click: "\uf0eb" },
        { wait: "Weighing the branch name.", gone: true },
        { sleep: 300 },
      ],
    },
    "chips-keys": {
      about:
        "the same two states reached with ctrl+o and ctrl+t, the keys pi already binds them to",
      test: "steps",
      setup: checkout,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        turns: [
          {
            thinking: "Weighing the branch name.",
            text: "The frame is drawn by the prompt-frame plugin.",
          },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "Weighing the branch name." },
        { press: "Ctrl+o" },
        { press: "Ctrl+t" },
        { wait: "Weighing the branch name.", gone: true },
      ],
    },
    "chips-hover": {
      about: "the pointer on a chip brightens it; the keyboard stays in the prompt",
      setup: checkout,
      steps: [...name, litByHover("\uf489", "the tools chip"), { sleep: 300 }],
    },
    "chips-draft": {
      about:
        "the same chips pressed under a half-written prompt: the draft is where it was, ready for the next word",
      test: "steps",
      setup: checkout,
      mask: [{ pattern: /\d+(?:\.\d+)?%(?= \/ \d+k)/g }],
      steps: [
        ...name,
        { type: DRAFT },
        { click: "\uf489" },
        { sleep: 300 },
        { click: "\uf0eb" },
        { sleep: 300 },
        { type: " for the release" },
        { wait: `${DRAFT} for the release` },
      ],
    },
    "tree-draft": {
      about:
        "the context reading opens the session tree over a draft, and closing it leaves the draft whole",
      setup: checkout,
      region: region.full,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        turns: [
          {
            text: "The frame is drawn by the prompt-frame plugin.",
            usage: { input: 12000, cost: 0.42 },
          },
        ],
      },
      sizes: [[160, 45]],
      steps: [
        ...name,
        { type: DRAFT },
        { press: "Enter" },
        { wait: "The frame is drawn by the prompt-frame plugin." },
        { type: DRAFT },
        { click: /\d+% \/ 200k/ },
        { wait: /Session Tree/i },
        { sleep: 300 },
      ],
    },
    tree: {
      about:
        "a click on the context reading opens pi's session tree, which is where a full window is navigated",
      setup: checkout,
      region: region.full,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        turns: [
          {
            text: "The frame is drawn by the prompt-frame plugin.",
            usage: { input: 12000, output: 250, cost: 0.4213 },
          },
        ],
      },
      sizes: [[160, 45]],
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The frame is drawn by the prompt-frame plugin." },
        { click: /\d+% \/ 200k/ },
        { wait: /Session tree|tree/i },
      ],
    },
    "tree-navigated": {
      about:
        "a move through the session tree: pi rewinds the conversation, and the frame comes back with its reading after the move",
      from: "tree",
      region: region.full,
      sizes: [[160, 45]],
      steps: [
        { press: "Up" },
        { press: "Enter" },
        { wait: /Session Tree/, gone: true },
        { sleep: 700 },
      ],
    },
    waiting: {
      about:
        "a tool that asks the person a question: the border says waiting while the run is blocked on the dialog",
      setup: checkout,
      start: {
        ...withStandIn(),
        turns: [
          { toolCall: { name: "ask_user", arguments: { question: "Send the release?" } } },
          { text: "The release is sent." },
        ],
      },
      sizes: [[160, 45]],
      steps: [
        ...name,
        { type: "Ship it" },
        { press: "Enter" },
        { wait: "Send the release?" },
        { wait: "waiting" },
        { sleep: 300 },
      ],
    },
    "waiting-peer": {
      about:
        "a peer's inbound approval, opened by another plugin while no tool call runs: the border says waiting, on the signal that plugin publishes",
      test: "steps",
      setup: checkout,
      start: withStandIn(),
      steps: [
        ...name,
        { type: "/stand-in-approval" },
        { press: "Enter" },
        { wait: "Approve the peer's message?" },
        { wait: "waiting" },
        borderSays(/waiting/, "the frame under a peer's approval"),
      ],
    },
    "waiting-dialog": {
      about:
        "the same dialog with nobody's agent behind it: the frame draws it and says nothing about waiting, because the person was asked, not the run",
      setup: checkout,
      start: withStandIn(),
      region: region.full,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { type: "/stand-in-dialog" },
        { press: "Enter" },
        { wait: "Choose a destination?" },
        absent("waiting", "a dialog opened for the person"),
      ],
    },
    replace: {
      about:
        "spellfix's review writes a fix back through the frame's editor, and the pasted block keeps its marker",
      test: "steps",
      setup: checkout,
      start: { ...withSpellfix(false), turns: [FIX] },
      steps: [
        ...name,
        { type: TYPO },
        { paste: PASTED },
        { wait: /\[paste #1 \+\d+ lines\]/ },
        { press: "Ctrl+q" },
        { wait: /spellfix · \d+ to apply · 1 found/ },
        { press: "Enter" },
        { wait: /Please fix the handler before the release\[paste #1 \+\d+ lines\]/ },
      ],
    },
    underlines: {
      about:
        "spellfix underlines a misspelling in the draft through the frame's editor, loaded after it",
      setup: checkout,
      start: withSpellfix(false),
      steps: [...name, { type: TYPO }, { wait: TYPO }, underlined],
    },
    "underlines-first": {
      about:
        "the same underlines with spellfix loaded before the frame, so load order alone decides nothing",
      test: "steps",
      setup: checkout,
      start: withSpellfix(true),
      steps: [...name, { type: TYPO }, { wait: TYPO }, underlined],
    },
    dirty: {
      about:
        "a checkout with a modified and an untracked file, and no row to say so: the frame draws anyway",
      test: "steps",
      setup: dirty,
      region: withStockFooter,
      steps: [
        ...name,
        { wait: "Release cleanup" },
        borderSays(/Release cleanup/, "the frame in a dirty checkout"),
      ],
    },
    "herdr-absent": {
      about:
        "no Herdr, and nothing from it: the frame is drawn anyway, since no part of it needs one",
      test: "steps",
      setup: checkout,
      start: { ...start, plugins: ["prompt-frame"], hide: ["hc"] },
      steps: [
        ...name,
        { wait: "Release cleanup" },
        borderSays(/Release cleanup/, "the frame with no Herdr"),
      ],
    },
    "herdr-failing": {
      about:
        "a Herdr terminal whose `hc` client answers with an error: the frame still starts and draws, and nothing waits on it",
      test: "steps",
      setup: checkout,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        env: { HC_TERMINAL_ID: "e2e-terminal" },
        bin: { hc: '#!/bin/sh\necho "core unavailable" >&2\nexit 1\n' },
      },
      steps: [
        ...name,
        { wait: "Release cleanup" },
        borderSays(/Release cleanup/, "the frame beside a failing hc"),
      ],
    },
    "herdr-enabled": {
      about:
        "the same frame inside a Herdr terminal whose client answers: the terminal's marker changes nothing",
      test: "steps",
      setup: checkout,
      start: {
        ...start,
        plugins: ["prompt-frame"],
        env: { HC_TERMINAL_ID: "e2e-terminal" },
        bin: { hc: '#!/bin/sh\necho "hc 1.0.0"\n' },
      },
      steps: [
        ...name,
        { wait: "Release cleanup" },
        borderSays(/Release cleanup/, "the frame inside a Herdr terminal"),
      ],
    },
    reload: {
      about:
        "after /reload the new editor is the one spellfix decorates: a fresh typo is underlined again",
      test: "steps",
      setup: checkout,
      start: withSpellfix(false),
      steps: [
        ...name,
        { type: TYPO },
        { press: "Enter" },
        { wait: "The frame is drawn by the prompt-frame plugin." },
        { type: "/reload" },
        { press: "Enter" },
        { wait: "Release cleanup" },
        { type: "Then seperate the orders" },
        { wait: "Then seperate the orders" },
        underlined,
      ],
    },
  },
});
