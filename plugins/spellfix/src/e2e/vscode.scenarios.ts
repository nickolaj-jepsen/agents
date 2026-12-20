import type { Turn } from "@agents/testkit/harness.ts";
import { vscodeScenarios } from "@agents/testkit/vscode.ts";
import type { VscodeStep } from "@agents/testkit/vscode.ts";

/**
 * Each scenario ends with the draft typed. VS Code raises no prompt events; the mod reads the draft
 * on each redraw, and the host redraws the band only when its props change, which typing does not
 * (e2e README, "VS Code", Traps), so nothing here waits for it. Look at the state with the driver's
 * verbs afterwards: `resize 560 720` and `resize 1280 720` to redraw it, then `wait "2 misspelled"`,
 * `click Review`, `shot`.
 */

/** hunspell flags `teh` and `seperate`; the real hunspell on PATH answers, with five suggestions for `teh`. */
const ONE = "Please fix teh handler before it breaks";
const TWO = "Please fix teh handler, it should seperate the orders";
const LONG =
  "Before the release we need to go through every handler in the sync worker and check that each " +
  "one still retries after a 429, and in particular that teh backoff doubles the delay each time " +
  "and gives up after five tries, because the old behaviour silently dropped the job";

/** One stubbed reply, so the session starts: it starts on the first prompt or slash command. */
const reply: Turn = { text: "Hello from the stub." };
/** Haiku's answer to the batch call, whichever request it comes with. */
const haiku = (...words: string[]): Turn => ({
  match: "You check spelling",
  text: `{"words":[${words.join(",")}],"extras":[]}`,
});

const FIX_TEH = '{"text":"teh","verdict":"fix","fix":"the"}';
const FIX_SEPARATE = '{"text":"seperate","verdict":"fix","fix":"separate"}';

const draft = (text: string): VscodeStep[] => [
  { type: "hello" },
  { press: "Enter" },
  { wait: "Hello from the stub", timeout: 30_000 },
  { type: text },
];

/** The mod's options: a personal dictionary in the run's folder (a relative path). */
const personal = {
  settings: {
    pluginConfigs: {
      spellfix: { options: { personalDictionary: "personal.dic" } },
      "spellfix@inline": { options: { personalDictionary: "personal.dic" } },
    },
  },
};

export default vscodeScenarios({
  plugin: "spellfix",
  harness: "vscode",
  scenarios: {
    band: {
      about: "the count above the prompt: two words flagged in the draft",
      start: { turns: [reply], plugins: ["spellfix"] },
      steps: draft(TWO),
    },
    clean: {
      about: "a draft with nothing flagged: the band draws nothing",
      start: { turns: [reply], plugins: ["spellfix"] },
      steps: draft("Please fix the handler"),
    },
    picker: {
      about: "the batch review checklist on `teh`, once `click Review`: one lit Apply 1 button",
      start: { turns: [reply, haiku(FIX_TEH)], plugins: ["spellfix"] },
      steps: draft(ONE),
    },
    nomodel: {
      about: "after `click Review`, the review when Haiku has no suggestion for the word",
      start: {
        turns: [reply, haiku('{"text":"teh","verdict":"unsure","fix":""}')],
        plugins: ["spellfix"],
      },
      steps: draft(ONE),
    },
    add: {
      about:
        "after `click Review`, the review with a personal dictionary: Add word joins unsure rows",
      start: {
        turns: [reply, haiku('{"text":"teh","verdict":"unsure","fix":""}')],
        plugins: ["spellfix"],
        ...personal,
      },
      setup: (ctx) => ctx.write("personal.dic", "1\nkeepme\n"),
      steps: draft(ONE),
    },
    fixed: {
      about: 'after `click Review` and `click "Apply 2"`: the report with Undo and Dismiss',
      start: { turns: [reply, haiku(FIX_TEH, FIX_SEPARATE)], plugins: ["spellfix"] },
      steps: draft(TWO),
    },
    long: {
      about: "after `click Review`, a long context line round the word in a narrow pane",
      start: { turns: [reply, haiku(FIX_TEH)], plugins: ["spellfix"] },
      steps: draft(LONG),
    },
  },
});
