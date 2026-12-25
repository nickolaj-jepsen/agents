import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Region } from "@agents/testkit/screen.ts";
import { scenarios, slashCommand } from "@agents/testkit/scenario.ts";
import type { SetupContext } from "@agents/testkit/setup.ts";
import { setupContext } from "@agents/testkit/setup.ts";
import {
  checkout,
  clickRow,
  dirty,
  HUNSPELL,
  longBranch,
  withNotesStore,
  withPet,
  withSuggestion,
} from "./claude-fixture.ts";
import {
  checkLine,
  GH_CHECKS,
  GH_CHECKS_FAILING,
  GH_NONE,
  machine,
  PR_VIEW,
  rebasing,
  withRemote,
} from "./fixture.ts";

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

/**
 * `gh pr checks --watch` that knows whether another of itself is running: it holds a lock with its
 * pid while it runs, and one started while that pid lives prints a failing check named
 * `duplicate-watch` and ends. The first run prints two passed checks, the next two pending ones;
 * each holds until it is closed, as a watch holds while its interval runs.
 */
const GH_WATCH_ONCE = `#!/bin/sh
${PR_VIEW}
[ "$1 $2 $3" = "pr checks --watch" ] || { echo "no pull requests found for branch" >&2; exit 1; }
dir="$(dirname "$0")/.."
if [ -e "$dir/gh-watch.lock" ] && kill -0 "$(cat "$dir/gh-watch.lock")" 2>/dev/null; then
  printf 'duplicate-watch\tfail\t0s\thttps://github.com/acme/orders-api/actions/runs/0\n'
  exit 1
fi
echo $$ > "$dir/gh-watch.lock"
runs=$(( $(cat "$dir/gh-watch.runs" 2>/dev/null || echo 0) + 1 ))
echo "$runs" > "$dir/gh-watch.runs"
if [ "$runs" = 1 ]; then
  printf '${[checkLine("build", "pass"), checkLine("lint", "pass")].join("\n")}\n'
else
  printf '${[checkLine("build", "pending"), checkLine("lint", "pending")].join("\n")}\n'
fi
while :; do sleep 0.1; done
`;

/** A checkout whose branch is pushed to a remote of its own in the run folder. */
const pushed = (ctx: SetupContext) => {
  checkout(ctx);
  const remote = join(ctx.runDir, "remote.git");
  ctx.git("init", "-q", "--bare", remote);
  ctx.git("remote", "add", "origin", remote);
  ctx.git("push", "-q", "-u", "origin", "footer-row");
};

/** The model's word in the row; the same at every width, since it is the last thing to give way. */
const MODEL = "claude-sonnet-5-6";

/** One canned reply, so the readings a turn produces are real ones the host computed. */
const turn = { turns: [{ text: "ok", usage: { cacheWrite: 1 } }] };

/**
 * A machine's own words, written where the session can read them: the document named by
 * `$CLAUDE_FOOTER_CONFIG` in the session's environment, which a machine exports where it starts
 * Claude.
 */
const machineConfig = (ctx: SetupContext, value: Record<string, unknown>) => {
  writeFileSync(join(ctx.runDir, "footer-plan.json"), `${JSON.stringify(value, null, 2)}\n`);
};

/** Two plugins with a notice for the row, beside it: hunspell's count alone, with no model call. */
const notifiers = {
  plugins: ["docfix", "spellfix", "footer"],
  args: [
    "--settings",
    JSON.stringify({
      pluginConfigs: {
        spellfix: { options: { prefetch: false } },
        "spellfix@inline": { options: { prefetch: false } },
      },
    }),
  ],
  bin: { ...machine.bin, gh: GH_NONE, hunspell: HUNSPELL },
};

/** A turn that writes a note in the store, which notes counts once the turn is done. */
const writeNote = [
  {
    text: "I'll write the plan down.",
    toolCall: {
      name: "Write",
      arguments: { file_path: ".agents/store/plans/backoff.md", content: "Doubles each try\n" },
    },
  },
  { text: "The plan is written." },
];

export default scenarios({
  plugin: "footer",
  harness: "claude",
  // Hermetic: its own config, this mod and the canonical `open` plugin, and no model turn but the
  // ones a scenario names. The apps `open` lists are stand-ins, so its menu is the same everywhere.
  start: {
    hermetic: true,
    plugins: ["footer", "open"],
    turns: [],
    ...machine,
    bin: { ...machine.bin, gh: GH_NONE },
  },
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
    pet: {
      about:
        "a pet beside the prompt takes columns from the footer: the row is laid out in what is left, on one line",
      setup: withPet(longBranch),
      start: { env: { CLAUDE_CODE_PLUGIN_DIRS: "{run}/pet" } },
      size: [100, 30],
      steps: [{ wait: MODEL }, { wait: "latin-tail" }, { wait: "Pet" }],
      // At 70 columns the engine leaves the pet out. Here the branch leaves no room for the
      // run folder's path, whose length is the machine's.
      sizes: [[100, 30]],
    },
    petToggled: {
      about: "the row gives a pet its columns, takes them back when it goes, and gives them again",
      test: "steps",
      setup: withPet(checkout),
      start: { env: { CLAUDE_CODE_PLUGIN_DIRS: "{run}/pet" } },
      steps: [
        { wait: /^ {2}claude-sonnet-5-6 .* footer-row {3,}Pet *$/m },
        slashCommand("pet", "Hide or show the pet"),
        { press: "Enter" },
        { wait: "The pet is gone." },
        // The row's last word is two cells from the screen's edge again.
        { wait: /^ {2}claude-sonnet-5-6 .{127} footer-row *$/m },
        slashCommand("pet", "Hide or show the pet"),
        { press: "Enter" },
        { wait: "The pet is back." },
        { wait: /^ {2}claude-sonnet-5-6 .* footer-row {3,}Pet *$/m },
      ],
    },
    petMenu: {
      about: "the branch's menu beside a pet has its left side: it is as wide as the pet leaves it",
      test: "steps",
      setup: withPet(checkout),
      start: { env: { CLAUDE_CODE_PLUGIN_DIRS: "{run}/pet" } },
      steps: [
        { wait: /^ {2}claude-sonnet-5-6 .* footer-row {3,}Pet *$/m },
        clickRow("footer-row"),
        { wait: /╭─ Git ─+╮/ },
        { wait: /│ {2}Create pull request .*│/ },
        { wait: /╰─+ Close ─╯/ },
      ],
    },
    checks: {
      about:
        "a pull request whose checks are running: the branch block ends with how many are done of how many",
      setup: pushed,
      start: { bin: { ...machine.bin, gh: GH_CHECKS } },
      steps: [{ wait: MODEL }, { wait: /footer-row \S+ 1\/3/ }],
    },
    checksFailing: {
      about:
        "a failed check among running ones: the mark leads with the cross and the failed count, then done over total",
      setup: pushed,
      start: { bin: { ...machine.bin, gh: GH_CHECKS_FAILING } },
      steps: [{ wait: MODEL }, { wait: /footer-row \S+ ✗1 2\/3/ }],
    },
    checksPassed: {
      about: "the same checks once all of them passed: the mark turns to a check mark",
      from: "checks",
      steps: [
        {
          run: async (session) => {
            writeFileSync(join(session.runDir, "release"), "");
          },
        },
        { wait: /footer-row \S+ ✓/, timeout: 15_000 },
      ],
    },
    checksPush: {
      about:
        "a commit pushed while the checks had passed: the held watch is closed before a new one starts, and the mark is back to running",
      setup: pushed,
      start: { bin: { ...machine.bin, gh: GH_WATCH_ONCE } },
      steps: [
        { wait: MODEL },
        { wait: /footer-row \S+ ✓/ },
        {
          run: async (session) => {
            const git = setupContext(session.runDir, session.cwd).git;
            writeFileSync(join(session.cwd, "README.md"), "# footer-row\n\npushed\n");
            git("commit", "-q", "-am", "push again");
            git("push", "-q");
          },
        },
        { wait: /footer-row \S+ 0\/2/, timeout: 15_000 },
        // Another poll or two: a second watch started beside the first would say so by now.
        { sleep: 4500 },
      ],
    },
    checksOpen: {
      about:
        "a click on the passed mark opens the pull request's checks page with the platform's opener, one argument",
      test: "steps",
      setup: pushed,
      start: { bin: { ...machine.bin, gh: GH_CHECKS } },
      steps: [
        { wait: /footer-row \S+ 1\/3/ },
        { run: async (session) => writeFileSync(join(session.runDir, "release"), "") },
        { wait: /footer-row \S+ ✓/, timeout: 15_000 },
        clickRow("✓"),
        {
          run: async (session) => {
            const opener = process.platform === "darwin" ? "open" : "xdg-open";
            const want = `${opener} https://github.com/acme/orders-api/pull/7/checks\n`;
            let log = "";
            for (let i = 0; i < 40 && log !== want; i++) {
              log = (() => {
                try {
                  return readFileSync(join(session.runDir, "launched.log"), "utf8");
                } catch {
                  return "";
                }
              })();
              if (log !== want) await new Promise((r) => setTimeout(r, 50));
            }
            if (log !== want)
              throw new Error(`the opener was not run with the checks page: ${log}`);
          },
        },
      ],
    },
    dirty: {
      about: "a checkout with an uncommitted change: the branch's dirty mark",
      setup: dirty,
      steps: [{ wait: /footer-row\*/ }],
    },
    rebasing: {
      about:
        "a rebase stopped on a conflict: the detached HEAD, the step it is on and the conflict it stopped at",
      setup: rebasing,
      mask: [
        { pattern: /\uf417 [0-9a-f]{7}/g, with: "\uf417 <sha>" },
        { pattern: /\d+\/\d+/g, with: "<step>" },
      ],
      steps: [{ wait: MODEL }, { wait: /rebase/ }],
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
    cold: {
      about:
        "plan mode after one canned turn, whose cache the host reports as no longer holding: `cache cold` warns beside the readings, and the mode is named by Claude's own line alone",
      setup: checkout,
      start: { turns: [{ text: "ok" }], args: ["--permission-mode", "plan"] },
      steps: [
        { wait: MODEL },
        { type: "say ok" },
        { press: "Enter" },
        { wait: "ok" },
        { wait: "cache cold" },
      ],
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
        "a click on the checkout while a draft waits: the folder menu floats above the prompt, and the draft is kept",
      setup: checkout,
      region: whole,
      steps: [{ wait: MODEL }, { type: "keep me" }, clickRow("cwd"), { wait: "Open folder" }],
    },
    popoverGit: {
      about:
        "a click on the branch while a draft waits, in a checkout with a GitHub remote: the git menu in the same dropdown, its repository in the top rule, and the draft kept",
      setup: withRemote,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("frame-extract"),
        { wait: "Open repository" },
      ],
    },
    open: {
      about:
        "a click on the checkout opens its folder menu above the prompt, and Close closes it with the draft kept",
      test: "steps",
      setup: checkout,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("cwd"),
        { wait: "Open folder" },
        { click: "Close" },
        { wait: "Open folder", gone: true },
        { wait: "keep me" },
      ],
    },
    git: {
      about:
        "a click on the branch opens its menu above the prompt, and Close closes it with the draft kept",
      test: "steps",
      setup: checkout,
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "keep me" },
        clickRow("footer-row"),
        { wait: "Open repository" },
        { click: "Close" },
        { wait: "Open repository", gone: true },
        { wait: "keep me" },
      ],
    },
    notices: {
      about:
        "docfix's count and spellfix's in the row, and no row of theirs above the prompt; where the row has no room they stand above it",
      setup: withSuggestion,
      start: notifiers,
      region: whole,
      steps: [{ wait: "docs 1" }, { type: "fix teh handler" }, { wait: "1 misspelled" }],
      extreme: true,
    },
    noticesNarrow: {
      about: "a terminal too narrow for both notices: the two rows stand above the prompt instead",
      test: "steps",
      setup: withSuggestion,
      start: notifiers,
      region: whole,
      size: [44, 40],
      steps: [
        { wait: "docs 1" },
        { type: "fix teh handler" },
        { wait: "misspelled review" },
        { wait: "docfix: docs 1 review" },
      ],
    },
    noticeNotes: {
      about: "a note the turn wrote is a notice in the row, and a click on it reads the note",
      test: "steps",
      setup: withNotesStore,
      // The store in the run's own folder, never the person's.
      start: {
        ...notifiers,
        plugins: ["notes", "footer"],
        env: { XDG_DATA_HOME: "{run}/data" },
        turns: writeNote,
      },
      region: whole,
      steps: [
        { wait: MODEL },
        { type: "write the plan" },
        { press: "Enter" },
        // The link leads outside the working folder, so Claude Code asks before the write.
        { wait: "Do you want to create backoff.md?", timeout: 30_000 },
        { press: "Enter" },
        { wait: "1 new note", timeout: 30_000 },
        { wait: "Note written:", gone: true },
        clickRow("1 new note"),
        { wait: "Doubles each try" },
        { wait: "1 new note", gone: true },
      ],
    },
    noticeDocfix: {
      about: "a click on the count opens docfix's pane, and the draft is kept",
      test: "steps",
      setup: withSuggestion,
      start: notifiers,
      region: whole,
      steps: [
        { wait: "docs 1" },
        { type: "keep me" },
        clickRow("docs 1"),
        { wait: "The script it names was removed" },
        { wait: "keep me" },
      ],
    },
    noticeSpellfix: {
      about: "a click on the misspelled count opens spellfix's review above the prompt",
      test: "steps",
      setup: withSuggestion,
      start: notifiers,
      region: whole,
      steps: [
        { wait: "docs 1" },
        { type: "fix teh handler" },
        { wait: "1 misspelled" },
        clickRow("1 misspelled"),
        { wait: "close ctrl+q" },
      ],
    },
    noticeKey: {
      about:
        "ctrl+q opens spellfix's review while its row above the prompt is left out, and closes it again",
      test: "steps",
      setup: withSuggestion,
      start: notifiers,
      region: whole,
      steps: [
        { wait: "docs 1" },
        { type: "fix teh handler" },
        { wait: "1 misspelled" },
        { press: "Ctrl+q" },
        { wait: "close ctrl+q" },
        { press: "Ctrl+q" },
        { wait: "close ctrl+q", gone: true },
        { wait: "1 misspelled" },
      ],
    },
  },
});
