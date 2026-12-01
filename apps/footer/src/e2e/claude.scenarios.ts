import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Region } from "@agents/drive/lib/screen.ts";
import { scenarios } from "@agents/drive/lib/scenario.ts";
import type { SetupContext } from "@agents/drive/lib/session.ts";
import { checkout, clickRow, dirty, longBranch } from "./claude-fixture.ts";
import { machine, withRemote } from "./fixture.ts";

/**
 * The engine's hint line and the footer's row under it, with the prompt above them: everything
 * else on the screen is the engine's.
 */
const footRows: Region = (grid) => ({
  x: 0,
  y: Math.max(0, grid.length - 4),
  w: grid[0]?.length ?? 0,
  h: 4,
});

/** The whole screen, where a picker or a pane the row opened is the point. */
const whole: Region = (grid) => ({ x: 0, y: 0, w: grid[0]?.length ?? 0, h: grid.length });

/** The model's word in the row; the same at every width, since it is the last thing to give way. */
const MODEL = "claude-sonnet-5-5";

/** One canned reply, so the readings a turn produces are real ones the host computed. */
const turn = { turns: [{ text: "ok" }] };

/**
 * A machine's own words, written where the session can read them: the document Claude's native
 * status line reads too, named by `$CLAUDE_FOOTER_CONFIG` in the session's environment — which a
 * machine exports where it starts Claude, so the row and the native line read one file.
 */
const machineConfig = (ctx: SetupContext, value: Record<string, unknown>) => {
  writeFileSync(join(ctx.runDir, "footer-plan.json"), `${JSON.stringify(value, null, 2)}\n`);
};

export default scenarios({
  plugin: "footer",
  harness: "claude",
  // Hermetic: its own config, this mod and the canonical `open` plugin, and no model turn but the
  // ones a scenario names. The apps `open` lists are stand-ins, so its menu is the same everywhere.
  start: { hermetic: true, plugins: ["footer", "open"], turns: [], ...machine },
  region: footRows,
  // The word the engine picks for a turn's duration line is its own, and changes from run to run;
  // the mask runs to the row's end, which the screen trims, so its length leaves nothing behind.
  mask: [{ pattern: /✻ .*$/gm, with: "✻ <turn>" }],
  scenarios: {
    plain: {
      about: "the engine's own hint line, with no mod loaded: the baseline the row replaces",
      setup: checkout,
      // The mod is not installed in this scenario at all, so the engine's row is what is drawn.
      start: { plugins: ["open"] },
    },
    row: {
      about:
        "the footer's row at full width: the model on the left, the checkout and its branch on the right; no reading the host has not made",
      setup: checkout,
      steps: [{ wait: MODEL }],
      extreme: true,
    },
    dirty: {
      about: "a checkout with an uncommitted change: the branch's dirty mark",
      setup: dirty,
      steps: [{ wait: /footer-row\*/ }],
    },
    configured: {
      about:
        "the machine's own words, from the document its environment names: the profile badge leads the row, and the plan's windows stay absent because this session reported none",
      setup: (ctx) => {
        machineConfig(ctx, { profile: "work", limits: { warn: 70 } });
        checkout(ctx);
      },
      start: { env: { CLAUDE_FOOTER_CONFIG: "{run}/footer-plan.json" } },
      steps: [{ wait: "work" }, { wait: MODEL }, { wait: "footer-row" }],
      extreme: true,
    },
    moved: {
      about: "a file changed after the session started: the poll redraws the branch with no turn",
      test: "steps",
      setup: checkout,
      steps: [
        { wait: MODEL },
        {
          run: async (session) => {
            writeFileSync(join(session.cwd, "README.md"), "# footer-row\n\nlater\n");
          },
        },
        { wait: /footer-row\*/, timeout: 15_000 },
      ],
    },
    long: {
      about:
        "a long, wide branch name at all four sizes: the row gives its words away, never wraps",
      setup: longBranch,
      steps: [{ wait: MODEL }],
      extreme: true,
    },
    draft: {
      about: "a draft in the prompt: the engine's hint gives way to it, the row stays",
      setup: checkout,
      steps: [{ wait: MODEL }, { type: "a draft" }],
    },
    readings: {
      about:
        "after one canned turn: the effort chip, the context share and window, and what the session has cost",
      setup: checkout,
      start: turn,
      steps: [
        { wait: MODEL },
        { type: "say ok" },
        { press: "Enter" },
        { wait: "ok" },
        { wait: "medium" },
      ],
    },
    cleared: {
      about:
        "a /clear ends the conversation: the effort it asked for goes with it, and the next conversation's row says nothing it cannot know",
      setup: checkout,
      start: turn,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "say ok" },
        { press: "Enter" },
        { wait: "medium" },
        // The engine starts a new conversation without a `session.start`; only a turn reports an
        // effort, so the level the old one asked for must not outlive it.
        { type: "/clear" },
        { press: "Enter" },
        { wait: "medium", gone: true },
        { wait: MODEL },
        { sleep: 700 },
      ],
    },
    hover: {
      about: "the pointer on the model: the kit's soft fill, the words bright",
      setup: checkout,
      steps: [{ wait: MODEL }, { hover: MODEL }],
    },
    modelOpen: {
      about: "a click on the model opens Claude's own model picker",
      setup: checkout,
      region: whole,
      steps: [{ wait: MODEL }, clickRow(MODEL), { wait: "Select model" }],
    },
    model: {
      about: "a click on the model opens Claude's own model picker, and the draft is kept",
      setup: checkout,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow(MODEL),
        { wait: "Select model" },
        { press: "Escape" },
        { wait: "keep me" },
      ],
    },
    effortOpen: {
      about: "a click on the effort chip opens Claude's own effort picker",
      setup: checkout,
      start: turn,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "say ok" },
        { press: "Enter" },
        { wait: "medium" },
        clickRow("medium"),
        { wait: "Effort" },
      ],
    },
    effort: {
      about: "a click on the effort chip opens Claude's own effort picker, and the draft is kept",
      setup: checkout,
      start: turn,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "say ok" },
        { press: "Enter" },
        { wait: "medium" },
        { type: "keep me" },
        clickRow("medium"),
        { wait: "Effort" },
        { press: "Escape" },
        { wait: "keep me" },
      ],
    },
    popover: {
      about:
        "a click on the checkout while a draft waits: the folder menu floats above the prompt on 2.1.331 and later, and takes the pane on 2.1.330, which has no cell beside the prompt — the same menu, and the draft kept either way",
      setup: checkout,
      region: whole,
      steps: [{ wait: MODEL }, { type: "keep me" }, clickRow("cwd"), { wait: "Open folder" }],
    },
    popoverGit: {
      about:
        "a click on the branch while a draft waits, in a checkout with a GitHub remote: the git menu in the same dropdown, its repository in the top rule, on 2.1.331 and later; on 2.1.330 the same click takes the pane — the draft kept either way",
      setup: withRemote,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("frame-extract"),
        { wait: "Open repository" },
      ],
    },
    openPane: {
      about:
        "a click on the checkout runs /open: its folder menu takes the pane the engine has no cell to float in, the draft stays",
      test: "steps",
      setup: checkout,
      region: whole,
      steps: [{ wait: MODEL }, { type: "keep me" }, clickRow("cwd"), { wait: "Open folder" }],
    },
    open: {
      about:
        "a click on the checkout runs /open: its folder menu takes the pane, the draft is kept",
      setup: checkout,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("cwd"),
        { wait: "Open folder" },
        { click: "Close ×" },
        { wait: "keep me" },
      ],
    },
    gitPane: {
      about: "a click on the branch runs /git: its menu takes the pane, the draft stays",
      setup: checkout,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("footer-row"),
        { wait: "Open repository" },
      ],
    },
    git: {
      about: "a click on the branch runs /git: its menu takes the pane, the draft is kept",
      setup: checkout,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("footer-row"),
        { wait: "Open repository" },
        { click: "Close ×" },
        { wait: "keep me" },
      ],
    },
  },
});
