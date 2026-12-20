import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Turn } from "@agents/testkit/harness.ts";
import type { SetupContext } from "@agents/testkit/setup.ts";
import { gridLines, type Region } from "@agents/testkit/screen.ts";
import { scenarios, type Step } from "@agents/testkit/scenario.ts";
import { HUNSPELL } from "./hunspell.ts";

const ONE = "Please fix teh handler before it breaks";
const TWO = "Please fix teh handler, it should seperate the orders";
const LONG =
  "Before the release we need to go through every handler in the sync worker and check that each " +
  "one still retries after a 429, and in particular that teh backoff doubles the delay each time " +
  "and gives up after five tries, because the old behaviour silently dropped the job";

const MANY =
  "Before the release we need to go through every handler in the worker and check that each one " +
  "still retries after a 429, and in particular that teh delay doubles each time and gives up " +
  "after five tries, because the old code silently dropped the job, and seperate the orders, and " +
  "recieve the patch, and occured yesterday, and wierd output, and goverment rules, and tommorow " +
  "morning";

/** One stubbed reply, so the session starts. */
const reply: Turn = { text: "Hello from the stub." };
/** Haiku's answer to the batch call, whichever request it comes with. */
const haiku = (...words: string[]): Turn => ({
  match: "You check spelling",
  text: `{"words":[${words.join(",")}],"extras":[]}`,
});

const FIX_TEH = '{"text":"teh","verdict":"fix","fix":"the"}';
const FIX_SEPARATE = '{"text":"seperate","verdict":"fix","fix":"separate"}';
const FIX_MANY = [
  FIX_TEH,
  FIX_SEPARATE,
  '{"text":"recieve","verdict":"fix","fix":"receive"}',
  '{"text":"occured","verdict":"fix","fix":"occurred"}',
  '{"text":"wierd","verdict":"fix","fix":"weird"}',
  '{"text":"goverment","verdict":"fix","fix":"government"}',
  '{"text":"tommorow","verdict":"fix","fix":"tomorrow"}',
];

/** The mod's options through `--settings`: a personal dictionary in the run's folder. */
const personal = {
  args: [
    "--settings",
    JSON.stringify({
      pluginConfigs: {
        spellfix: { options: { personalDictionary: "personal.dic" } },
        "spellfix@inline": { options: { personalDictionary: "personal.dic" } },
      },
    }),
  ],
};

const greet: Step[] = [
  { type: "hello" },
  { press: "Enter" },
  { wait: "Hello from the stub", timeout: 30_000 },
];
const draft = (text: string): Step[] => [
  ...greet,
  { type: text },
  { wait: /\d+ (?:misspelled|fix(?:es)? ready)/ },
];
const open: Step[] = [{ press: "Ctrl+q" }, { wait: /Apply|apply when ready/i }];

/** A git checkout named to a notes store that is there and empty, as notes' own fixture makes it. */
function checkout(ctx: SetupContext) {
  ctx.write("README.md", "# shop-api\n");
  ctx.initRepo();
  ctx.write(".git/agents-store-id", "shop-api-1a2b3c4d\n");
  mkdirSync(join(ctx.runDir, "data/agents/store/shop-api-1a2b3c4d"), { recursive: true });
}

/** A turn that writes a note under `.agents/store`, so notes' band names it after the turn. */
const writeNote: Turn[] = [
  {
    text: "I'll write the plan down.",
    toolCall: {
      name: "Write",
      arguments: { file_path: ".agents/store/plans/backoff.md", content: "# Back off\n" },
    },
  },
  { text: "The plan is written." },
];

/** Everything under the turn's "done" line: the band, the prompt and the footer. The line's verb is random. */
const belowTurn: Region = (grid) => {
  const done = gridLines(grid).findIndex((row) => row.includes(" · done "));
  const y = done < 0 ? 0 : done + 1;
  return { x: 0, y, w: grid[0]?.length ?? 0, h: Math.max(1, grid.length - y) };
};

export default scenarios({
  plugin: "spellfix",
  harness: "claude",
  // The stand-in first on the session's PATH, so the count, the findings and the picker's
  // suggestions are the same on a machine with hunspell and on CI without one (see hunspell.ts).
  start: { hermetic: true, plugins: ["spellfix"], turns: [reply], bin: { hunspell: HUNSPELL } },
  region: belowTurn,
  scenarios: {
    band: {
      about: "two words flagged in the draft: the count above the prompt",
      steps: draft(TWO),
    },
    picker: {
      about: "ctrl+q batch review with Haiku's fix pre-checked and lit Apply 1",
      start: { turns: [reply, haiku(FIX_TEH)] },
      steps: [...draft(ONE), ...open],
      extreme: true,
    },
    many: {
      about: "seven findings in a long draft: compact windowed rows above the prompt",
      start: { turns: [reply, haiku(...FIX_MANY)] },
      steps: [...draft(MANY), ...open],
      extreme: true,
    },
    ready: {
      about: "prefetched fixes ready in the closed band",
      start: { turns: [reply, haiku(FIX_TEH, FIX_SEPARATE)] },
      steps: [...greet, { type: TWO }, { wait: /2 fixes ready/, timeout: 10_000 }],
    },
    tabEnter: {
      about: "Tab and Enter read at once in the band: Enter presses Toggle instead of Apply",
      from: "picker",
      steps: [
        { press: "Alt+a" },
        { run: (s) => s.term.write("\t\r") },
        { wait: /0 to apply · 1 found/ },
      ],
    },
    reEnter: {
      about: "into the band, Tab, Escape and into the band again: Enter presses Apply 1",
      from: "picker",
      test: "steps",
      steps: [
        { press: ["Alt+a", "Tab"] },
        { press: "Escape" },
        { press: "Alt+a" },
        { press: "Enter" },
        { wait: "Please fix the handler" },
      ],
    },
    nomodel: {
      about: "the review when Haiku has no suggestion for the word",
      start: { turns: [reply, haiku('{"text":"teh","verdict":"unsure","fix":""}')] },
      steps: [...draft(ONE), ...open],
    },
    add: {
      about: "the review with a personal dictionary: Keep word joins the actions",
      start: { turns: [reply, haiku(FIX_TEH)], ...personal },
      setup: (ctx) => ctx.write("personal.dic", "1\nkeepme\n"),
      steps: [...draft(ONE), ...open],
    },
    long: {
      about: "a long context line round the word",
      start: { turns: [reply, haiku(FIX_TEH)] },
      steps: [...draft(LONG), { press: "Ctrl+q" }, { wait: /Apply/i, narrow: false }],
    },
    beside: {
      about:
        "notes' band above spellfix's, after an Enter at the prompt submitted with both loaded",
      setup: checkout,
      start: {
        plugins: ["spellfix", "notes"],
        env: { XDG_DATA_HOME: "{run}/data" },
        turns: [...writeNote, haiku(FIX_TEH)],
      },
      steps: [
        { type: "write the plan down" },
        { press: "Enter" },
        // The link leads outside the working folder, so Claude Code asks before the write.
        { wait: "Do you want to create backoff.md?", timeout: 30_000 },
        { press: "Enter" },
        { wait: "Note written: plans/backoff.md", timeout: 30_000 },
        { type: ONE },
        { wait: /\d+ (?:misspelled|fix(?:es)? ready)/ },
      ],
    },
    besideKeys: {
      about:
        "the keys move from spellfix's row to notes' below it: notes' row takes Enter and is dismissed, spellfix's stays shut",
      from: "beside",
      steps: [
        // Into the band, on spellfix's row: it holds the keys and takes Tab.
        { press: ["Alt+a", "Tab"] },
        // Passed on by both, `k` lands the engine's ring on notes' last control, Dismiss.
        { press: "k" },
        { press: "Enter" },
        { wait: "Note written", gone: true },
      ],
    },
    fixed: {
      about: "after Enter: the apply report with Undo and Dismiss",
      start: { turns: [reply, haiku(FIX_TEH, FIX_SEPARATE)] },
      steps: [...draft(TWO), ...open, { press: "Enter" }, { wait: /Fixed teh/ }],
    },
  },
});
