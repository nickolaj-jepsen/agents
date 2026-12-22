import type { Turn } from "@agents/testkit/harness.ts";
import type { Step } from "@agents/testkit/scenario.ts";
import { poster, site, slow } from "@agents/testkit/site.ts";

const DRAFT = "Can you teh quick brwon fox jump form the fence and fix the recieve handler";

/** An earlier exchange, so the screen is a conversation and not an empty page. */
const EARLIER: Turn = {
  text: "The retry logic is in `src/sync.ts`, in `backoff()`: it doubles the delay after each `429` and gives up after five tries.",
};
/**
 * Haiku's one answer for the draft whatever request it comes with: hunspell flags `teh`, `brwon`
 * and `recieve`; `form` for `from` only the model catches. Claude Code's half asks for JSON, pi's
 * for lines.
 */
const turns: Turn[] = [
  EARLIER,
  {
    match: "You check spelling",
    text: JSON.stringify({
      words: [
        { text: "teh", verdict: "fix", fix: "the" },
        { text: "brwon", verdict: "fix", fix: "brown" },
        { text: "recieve", verdict: "fix", fix: "receive" },
      ],
      extras: [{ word: "form", nth: 1, fix: "from" }],
    }),
  },
];
const piTurns: Turn[] = [
  EARLIER,
  {
    match: "You check spelling",
    text: [
      '<word text="teh" verdict="fix">the</word>',
      '<word text="brwon" verdict="fix">brown</word>',
      '<word text="recieve" verdict="fix">receive</word>',
      '<extra word="form" nth="1">from</extra>',
    ].join("\n"),
  },
];

const start = { hermetic: true, plugins: ["spellfix"], turns };
const EXCHANGE: Step[] = [
  { type: "Where does the sync worker retry?" },
  { press: "Enter" },
  { wait: "gives up after five tries", timeout: 20_000 },
];
/**
 * The same in pi, whose replay gives the turns in order: the exchange, then the review's side
 * call, which is pointed at the replay provider so no real model is asked.
 */
const piStart = {
  hermetic: true,
  plugins: ["spellfix"],
  turns: piTurns,
  env: {
    PI_SPELLFIX_MODEL: "fixture/replay",
    PI_SPELLFIX_DICTS: "en_US",
    PI_SPELLFIX_PERSONAL: "",
  },
};
/** pi's review, drawn once the model's answer has landed. */
const REVIEW = { wait: /spellfix · \d+ to apply · [1-9]\d* found/ } as const;
/** The band once the prefetched batch has landed: hunspell's three words and the model's one. */
const READY = { wait: "4 fixes ready" } as const;
/** Claude Code's review, with every fix checked. */
const PICKER = { wait: "4 to apply · 4 found" } as const;

export default site({
  plugin: "spellfix",
  demo: [
    {
      caption:
        "Typos in the draft are counted above the prompt, and Haiku's fixes are fetched when the typing pauses. ctrl+q lists them all checked, a real-word slip among them, and Enter applies them.",
      project: "app",
      start,
      prepare: EXCHANGE,
      steps: [
        { sleep: 400 },
        slow(DRAFT),
        READY,
        { sleep: 1800 },
        { press: "Ctrl+q" },
        PICKER,
        { sleep: 3200 },
        poster,
        { press: "Up" },
        { sleep: 1100 },
        { press: "Up" },
        { sleep: 2000 },
        { press: "Enter" },
        { wait: "Fixed teh → the" },
        { sleep: 5000 },
      ],
    },
    {
      harness: "pi",
      caption:
        "In pi, ctrl+q opens the draft as a review standing on the prompt: a row per word with its fix in green, the model's real-word catch among them. The arrows move between the rows, and Enter writes every checked fix into the draft.",
      project: "app",
      start: piStart,
      prepare: EXCHANGE,
      steps: [
        { sleep: 400 },
        slow(DRAFT),
        { sleep: 1800 },
        { press: "Ctrl+q" },
        REVIEW,
        { sleep: 3200 },
        poster,
        { press: "Up" },
        { sleep: 1100 },
        { press: "Up" },
        { sleep: 2000 },
        { press: "Enter" },
        { wait: /spellfix ·/, gone: true },
        { sleep: 4500 },
      ],
    },
  ],
  stills: {
    counted: {
      caption:
        "hunspell counts the misspelled words above the prompt as you type. When you pause, Haiku's fixes are fetched, and the count says how many are ready.",
      project: "app",
      start,
      steps: [...EXCHANGE, slow(DRAFT, 5, 0), READY],
    },
    picker: {
      caption:
        "The review lists each word with its fix and the text around it. Clear fixes start checked; Space leaves one out, and Enter applies the rest.",
      project: "app",
      start,
      steps: [...EXCHANGE, slow(DRAFT, 5, 0), READY, { press: "Ctrl+q" }, PICKER],
    },
    pi: {
      caption:
        "pi's review lists every finding at once, hunspell's and the model's, over a draft that stays in sight.",
      harness: "pi",
      project: "app",
      start: piStart,
      steps: [...EXCHANGE, { type: DRAFT }, { press: "Ctrl+q" }, REVIEW],
    },
  },
  vscode: {
    picker: {
      caption:
        "In VS Code, Review opens the fixes as a checklist: skip or include each one, then apply them together.",
      scenario: "picker",
      // The scenario ends at the typed draft. VS Code raises no prompt event, so the band reads the
      // draft only when it is drawn again, which a change to the prompt box's width brings about.
      // The prefetched fix draws the band once more, so Review is clicked after it has landed.
      steps: [
        { resize: [560, 720] },
        { resize: [1280, 720] },
        { wait: "1 fix ready", timeout: 30_000 },
        { click: "Review" },
        { wait: "1 to apply" },
      ],
    },
  },
});
