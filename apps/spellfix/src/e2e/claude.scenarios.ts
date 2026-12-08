import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Turn } from "@agents/drive/lib/harness.ts";
import type { SetupContext } from "@agents/drive/lib/setup.ts";
import { gridLines, type Region } from "@agents/drive/lib/screen.ts";
import { scenarios, type Step } from "@agents/drive/lib/scenario.ts";
import { HUNSPELL } from "./hunspell.ts";

const ONE = "Please fix teh handler before it breaks";
const TWO = "Please fix teh handler, it should seperate the orders";
const LONG =
  "Before the release we need to go through every handler in the sync worker and check that each " +
  "one still retries after a 429, and in particular that teh backoff doubles the delay each time " +
  "and gives up after five tries, because the old behaviour silently dropped the job";

/** One stubbed reply, so the session starts. */
const reply: Turn = { text: "Hello from the stub." };
/** Haiku's answer to the batch call, whichever request it comes with. */
const haiku = (...words: string[]): Turn => ({
  match: "You check spelling",
  text: `{"words":[${words.join(",")}],"extras":[]}`,
});

const FIX_TEH = '{"text":"teh","verdict":"fix","fix":"the"}';
const FIX_SEPARATE = '{"text":"seperate","verdict":"fix","fix":"separate"}';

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
const draft = (text: string): Step[] => [...greet, { type: text }, { wait: /\d misspelled/ }];
const open: Step[] = [{ press: "Ctrl+q" }, { wait: /fix all/ }];

/**
 * Enter once more when the one pressed with the Tabs was dropped. Keys the engine reads in one
 * chunk raise no `ui.key`: a Tab among them still lands the engine's ring on the band, which the
 * band reads as a step, but Enter presses what that ring rests on, and the band keeps it on
 * nothing. A busy machine reads the second Tab and Enter together about as often as not. The
 * band's focus is on the fix by then, so this Enter picks what the first one should have; an
 * Enter that pressed the control from before the Tabs still fails the `wait` that follows.
 */
const enterIfDropped: Step = {
  run: async (s) => {
    await s.settle(1000);
    const shows = (pattern: string | RegExp) =>
      s.wait(pattern, { timeout: 1000 }).then(
        () => true,
        () => false,
      );
    if (await shows("Please fix eh handler")) return;
    // Only while the draft is as it was: after any pick the keys are the prompt's again.
    if (await shows(/❯\sPlease fix teh handler/)) await s.press(["Enter"], { settle: false });
  },
};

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
      about: "ctrl+q on `teh`: hunspell's suggestions and Haiku's fix, the keys beside them",
      start: { turns: [reply, haiku(FIX_TEH)] },
      steps: [...draft(ONE), ...open],
      extreme: true,
    },
    tabEnter: {
      about:
        "Tab, Tab and Enter pressed at once in the band: Enter picks the fix the second Tab moved to, `eh`",
      from: "picker",
      steps: [
        { press: "Alt+a" },
        { press: ["Tab", "Tab", "Enter"] },
        enterIfDropped,
        { wait: "Please fix eh handler" },
      ],
    },
    reEnter: {
      about:
        "into the band, Tab, Escape and into the band again: Enter presses the first control, Haiku's fix `the`",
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
      about: "the picker when Haiku has no suggestion for the word",
      start: { turns: [reply, haiku('{"text":"teh","verdict":"unsure","fix":""}')] },
      steps: [...draft(ONE), ...open],
    },
    add: {
      about: "the picker with a personal dictionary: add to the dictionary joins the keys",
      start: { turns: [reply, haiku(FIX_TEH)], ...personal },
      setup: (ctx) => ctx.write("personal.dic", "1\nkeepme\n"),
      steps: [...draft(ONE), ...open],
    },
    long: {
      about: "a long context line round the word",
      start: { turns: [reply, haiku(FIX_TEH)] },
      // The keys' row: with the draft's five lines under it, 24 rows leave the band `↓ 2 more`.
      steps: [...draft(LONG), { press: "Ctrl+q" }, { wait: /fix all/, narrow: false }],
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
        { wait: /\d misspelled/ },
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
      about: "after `a`: the fix-all report with undo and dismiss",
      start: { turns: [reply, haiku(FIX_TEH, FIX_SEPARATE)] },
      steps: [...draft(TWO), ...open, { press: "a" }, { wait: /Fixed teh/ }],
    },
  },
});
