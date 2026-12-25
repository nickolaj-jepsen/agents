import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const INVOKE_ACTION = fileURLToPath(import.meta.resolve("@agents/actions/assets/invoke-action.ts"));
import {
  findText,
  gridLines,
  matches,
  region,
  type Pattern,
  type Region,
} from "@agents/testkit/screen.ts";
import { logged, scenarios, type Step } from "@agents/testkit/scenario.ts";
import type { Session } from "@agents/testkit/session.ts";
import type { SetupContext } from "@agents/testkit/setup.ts";
import { sleep } from "@agents/testkit/session.ts";
import { HUNSPELL } from "./hunspell.ts";
import {
  BRANCH,
  checkout,
  cherryPicking,
  CONFIG_ENV,
  crowd,
  detached,
  dirty,
  GH_CHECKS,
  GH_CHECKS_FAILING,
  GH_NONE,
  GIT_ENV,
  LEGACY_CONFIG_ENV,
  LONG_BRANCH,
  machine,
  merging,
  plain,
  rebasing,
  reverting,
  staged,
  start,
  wideBranch,
  withConfig,
  withRemote,
} from "./fixture.ts";

/**
 * The prompt and the line under it: the editor's top border when a frame draws one, the prompt
 * and, below both, the row. What fills the screen above is the transcript and not this app's.
 */
const promptAndRow: Region = (grid) => {
  const lines = gridLines(grid);
  let top = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? "";
    if (line.startsWith("❯") || line.startsWith("── ")) {
      top = i;
      // A frame's border sits directly above the prompt; pi's own editor draws one too, and
      // either way it is part of the screen this app keeps.
      if (line.startsWith("❯") && (lines[i - 1] ?? "").startsWith("── ")) top = i - 1;
      break;
    }
  }
  if (top < 0) return undefined;
  let bottom = lines.length - 1;
  while (bottom > top && lines[bottom] === "") bottom--;
  return { x: 0, y: top, w: grid[0]?.length ?? 0, h: bottom - top + 1 };
};

/**
 * pi's own editor and the row under it, for a session with no frame: the editor draws two rules of
 * its own, and the row is what is below them.
 */
const stockEditorAndRow: Region = (grid) => {
  const lines = gridLines(grid);
  const rules = lines.flatMap((line, at) => (/^─{10,}$/.test(line) ? [at] : []));
  const top =
    rules.length >= 2
      ? (rules[rules.length - 2] ?? 0)
      : (rules[0] ?? Math.max(0, lines.length - 3));
  let bottom = lines.length - 1;
  while (bottom > top && lines[bottom] === "") bottom--;
  return { x: 0, y: top, w: grid[0]?.length ?? 0, h: bottom - top + 1 };
};

/** A sheet or a panel a press opened: it is the surface then, and the prompt when none is up. */
const surface = region.any(region.standing, region.sidebar, promptAndRow);

/**
 * The popover a click on the checkout opens: the rows from its top edge down to the screen's last
 * one, so a snapshot keeps the menu and the footer row it stands on in one picture.
 */
const overTheFooter = region.rows(/╭─ Open folder|╭─ Git/);

/**
 * Throws unless the open dropdown stands where the frame's did: its last row on the row right above
 * the footer's, and — when `control` is given — its left edge over the control that was clicked,
 * four cells right of the click unless an edge of the screen clamps it. A cropped picture of the menu
 * alone cannot say this; the whole screen can, which is why this reads the screen, not a snapshot.
 *
 * The click lands on the middle of the control's words, as `drive`'s do, so that is the column the
 * menu is measured against: a branch name is long, and its first cell is not where the press was.
 *
 * `control` is left out where the click's column and the control's can no longer agree: a resize
 * keeps the column the click happened at, so at a narrower width the box holds that column and the
 * control's words may have moved under it.
 */
const aboveTheFooter = (control?: string): Step => ({
  run: async (s: Session) => {
    const grid = await s.term.grid();
    const lines = gridLines(grid);
    const footer = lines.reduce((last, line, y) => (line.trim() ? y : last), -1);
    if (footer < 0) throw new Error("the screen is empty");
    const top = lines.findIndex((line) => /╭─ Open folder|╭─ Git/.test(line));
    if (top < 0) throw new Error("no dropdown is on screen");
    const head = lines[top] ?? "";
    const left = head.indexOf("╭");
    const right = head.lastIndexOf("╮");
    let bottom = -1;
    for (let y = top + 1; y < lines.length; y++)
      if (grid[y]?.[left]?.char === "╰") {
        bottom = y;
        break;
      }
    if (bottom < 0) throw new Error("the dropdown has no bottom edge under its top one");
    if (bottom + 1 !== footer)
      throw new Error(
        `the dropdown's bottom edge is on row ${bottom} and the footer on row ${footer}: ${footer - bottom - 1} row(s) between them, and the footer is not above the menu`,
      );
    if (control === undefined) return;
    const row = lines[footer] ?? "";
    const found = row.indexOf(control);
    if (found < 0) throw new Error(`the footer row does not show ${control}: ${row}`);
    // Where the pointer landed: the middle of the control's words, as `drive` clicks them.
    const at = found + Math.floor(control.length / 2);
    if (at < left || at > right)
      throw new Error(`the click at column ${at} is outside the dropdown's ${left}..${right}`);
    // Four cells right of the click, as the frame had it, unless the box is against a screen edge.
    const off = at - left;
    const atEdge = left <= 1 || right >= (grid[0]?.length ?? 0) - 2;
    if (off > 4 && !atEdge)
      throw new Error(
        `the dropdown starts ${off} cells left of the click at column ${at}, and no screen edge explains it`,
      );
  },
});

/** pi's model picker, which is full width and has no frame of its own: its rows and its detail. */
const picker: Region = (grid) => {
  const lines = gridLines(grid);
  const at = lines.findIndex((line) => line.startsWith("Scope: all"));
  if (at < 0) return undefined;
  let top = at;
  while (top > 0 && !/^─{10,}$/.test(lines[top] ?? "")) top--;
  const to = lines.findIndex((line, i) => i > at && line.startsWith("Model Name:"));
  const bottom = to < 0 ? lines.length - 1 : to;
  return { x: 0, y: top, w: grid[0]?.length ?? 0, h: bottom - top + 1 };
};

/** Names the session: the label a frame draws on the top border. */
const name: Step[] = [{ type: "/name Release cleanup" }, { press: "Enter" }];

/** A half-written prompt, the thing a control beside it must leave where it found it. */
const DRAFT = "Summarise the retry work";

/** Past pi's 1000-character threshold, so the draft holds a `[paste #1 …]` marker instead of it. */
const PASTED = Array.from(
  { length: 40 },
  (_, i) => `line ${i + 1}: the worker honours Retry-After and doubles the delay.`,
).join("\n");

/** A reply big enough that pi's compaction has history to cut: it keeps 20k tokens by default. */
const LONG_REPLY = Array.from(
  { length: 4000 },
  (_, i) => `line ${i + 1}: the worker honours Retry-After and doubles the delay between attempts.`,
).join(" ");

/** The stand-in that puts another extension's statuses in pi's footer. */
const STAND_IN = fileURLToPath(new URL("./stand-in.ts", import.meta.url));

/** A checkout whose branch is pushed to a remote of its own in the run folder. */
const pushed = (ctx: SetupContext) => {
  checkout(ctx);
  const remote = join(ctx.runDir, "remote.git");
  ctx.git("init", "-q", "--bare", remote);
  ctx.git("remote", "add", "origin", remote);
  ctx.git("push", "-q", "-u", "origin", BRANCH);
};

/** Lets the stand-in's watch print its second table: all three checks passed. */
const releaseChecks: Step = {
  run: async (session) => writeFileSync(join(session.runDir, "release"), ""),
};

/**
 * The row with the frame beside it, which is the pair a person installs: the frame draws the
 * editor's top border and the row the line under it.
 */
const both = { ...start, plugins: ["prompt-frame", "footer"] };

/** Waits until the opener has been run `times` times with the failed check's own page. */
const openedFailing = (times: number): Step => ({
  run: async (session) => {
    const opener = process.platform === "darwin" ? "open" : "xdg-open";
    const want = `${opener} https://github.com/acme/orders-api/actions/runs/1/job/lint`;
    let lines: string[] = [];
    for (let i = 0; i < 100; i++) {
      try {
        lines = readFileSync(join(session.runDir, "launched.log"), "utf8")
          .split("\n")
          .filter(Boolean);
      } catch {
        lines = [];
      }
      if (lines.length === times && lines.every((l) => l === want)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(
      `the opener was not run ${times} times with the failed check: ${lines.join(" | ")}`,
    );
  },
});

/** The pull request's checks, with `gh` and the opener as stand-ins: the same table Claude's reads. */
const withChecks = { ...both, bin: { ...machine.bin, gh: GH_CHECKS }, hide: machine.hide };

/**
 * The row with the three companions a person installs with it: open, notes and spellfix. The
 * testkit's `invoke-action` stands beside them to count the plugins that registered each action,
 * which is how a second `/open` would show.
 */
const companions = {
  ...both,
  plugins: ["prompt-frame", "footer", "open", "notes", "spellfix"],
  args: ["-e", INVOKE_ACTION],
  bin: {
    ...machine.bin,
    gh: GH_NONE,
    hunspell: HUNSPELL,
    "wl-copy": '#!/bin/sh\ncat > "$(dirname "$0")/../copied.log"\n',
    pbcopy: '#!/bin/sh\ncat > "$(dirname "$0")/../copied.log"\n',
  },
  hide: machine.hide,
  env: {
    // Copy path must use the run's clipboard, even on a headless CI runner.
    WAYLAND_DISPLAY: "e2e-fixture",
    DISPLAY: "",
    INVOKED_ACTION: "open",
    INVOKED_LOG: "{run}/invoked.log",
    // spellfix's dictionary is the stand-in's, so which words are underlined is the same on a
    // machine with hunspell and on CI; its personal dictionary is the run's.
    PI_SPELLFIX_HUNSPELL: "hunspell",
    PI_SPELLFIX_DICTS: "en_US",
    PI_SPELLFIX_PERSONAL: "",
    PI_SPELLFIX_MODEL: "fixture/replay",
    // notes' store lives in the run's own folder, never in the person's.
    XDG_DATA_HOME: "{run}/data",
  },
};

/**
 * The context share pi estimates is a property of the prompt, so it moves between machines: the
 * snapshot keeps its cells and loses its digits. pi animates its working spinner in the border,
 * so the frame it caught is masked to one glyph, which is the one cell the spinner takes.
 */
const contextMask = [
  { pattern: /\d+(?:\.\d+)?%(?= \/ \d+k)/g },
  { pattern: /(?<=ctx )\d+(?:\.\d+)?%/g },
  { pattern: /[\u2800-\u28ff]/g, with: "•" },
];

/**
 * Throws unless the pointer lights `what` while it rests on it. The footer row lets a hover lapse,
 * since pi sends nothing when the pointer rests or leaves, so a photographed screen shows the state
 * after it; the light itself is read from the cell under the pointer, which a row brightens by
 * colour in the row and by weight in a list.
 */
const litByHover = (what: Pattern, text: string): Step => ({
  run: async (s: Session) => {
    const at = findText(await s.term.grid(), what)[0];
    if (!at) throw new Error(`${text} is not on screen to point at`);
    const look = async () => {
      const cell = (await s.term.grid())[at.y]?.[at.x];
      return `${String(cell?.fg)}${cell?.bold ? " bold" : ""}`;
    };
    const before = await look();
    await s.term.move(at.x, at.y);
    await sleep(150);
    const after = await look();
    if (after === before)
      throw new Error(`the pointer on ${text} changed nothing; it is still ${before}`);
  },
});

/**
 * Throws when the screen shows `what`: for a reading that must be absent rather than zero, or one
 * drawn twice because both halves thought the other had it.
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
 * Throws unless the row itself says `what`: the bottom line of the screen is the row's, and a
 * reading that only a border could carry does not count as one the row kept.
 */
const rowSays = (what: Pattern, why: string): Step => ({
  run: async (s: Session) => {
    await sleep(300);
    const lines = gridLines(await s.term.grid()).filter((line) => line.trim() !== "");
    const row = lines.at(-1) ?? "";
    if (!matches(row, what)) throw new Error(`${why}: the row says "${row.trim()}"`);
  },
});

/**
 * Throws when any cell of the screen holds a C0, DEL or C1 control: a label the row did not write
 * must not reach a terminal as anything but text.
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

export default scenarios({
  plugin: "footer",
  harness: "pi",
  // Hermetic: its own config with this plugin and the frame beside it, so nothing of the person's
  // setup shows.
  start: both,
  region: promptAndRow,
  mask: contextMask,
  scenarios: {
    row: {
      about:
        "the row at full width, under the frame's border: the model on the left, the checkout and its branch on the right; no reading the host has not made",
      setup: checkout,
      steps: [...name, { wait: BRANCH }],
      extreme: true,
    },
    checks: {
      about:
        "a pull request whose checks are running: the branch block ends with how many are done of how many",
      setup: pushed,
      start: withChecks,
      steps: [...name, { wait: /1\/3/ }],
    },
    checksFailing: {
      about:
        "a failed check among running ones: the mark leads with the cross and the failed count, then done over total",
      setup: pushed,
      start: { ...withChecks, bin: { ...machine.bin, gh: GH_CHECKS_FAILING } },
      steps: [...name, { wait: /✗1 2\/3/ }],
    },
    checksFailingOpen: {
      about:
        "a click on either part of the failing mark, the done over total or the cross, opens the first failing check",
      test: "steps",
      setup: pushed,
      start: { ...withChecks, bin: { ...machine.bin, gh: GH_CHECKS_FAILING } },
      steps: [
        ...name,
        { wait: /✗1 2\/3/ },
        { click: "2/3" },
        openedFailing(1),
        { click: "✗1" },
        openedFailing(2),
      ],
    },
    checksPassed: {
      about: "the same checks once all of them passed: the mark turns to a check mark",
      setup: pushed,
      start: withChecks,
      steps: [...name, { wait: /1\/3/ }, releaseChecks, { wait: /✓/, timeout: 15_000 }],
    },
    checksOpen: {
      about:
        "a click on the passed mark opens the pull request's checks page with the platform's opener, one argument",
      test: "steps",
      setup: pushed,
      start: withChecks,
      steps: [
        ...name,
        { wait: /1\/3/ },
        releaseChecks,
        { wait: /✓/, timeout: 15_000 },
        { click: "✓" },
        {
          run: async (session) => {
            const want = "xdg-open https://github.com/acme/orders-api/pull/7/checks\n";
            let log = "";
            for (let i = 0; i < 60 && log !== want; i++) {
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
    alone: {
      about:
        "the row with no frame installed: pi's own editor above it, and a prompt that still works",
      setup: checkout,
      start: { ...start, plugins: ["footer"] },
      region: stockEditorAndRow,
      steps: [{ wait: BRANCH }],
      extreme: true,
    },
    "alone-readings": {
      about:
        "one turn with no frame installed: the row carries the share of the window with its window, and the cost, since no border drew them",
      setup: checkout,
      start: {
        ...start,
        plugins: ["footer"],
        turns: [
          { text: "The row is drawn by the footer plugin.", usage: { input: 12000, cost: 0.42 } },
        ],
      },
      region: stockEditorAndRow,
      steps: [
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The row is drawn by the footer plugin." },
        // No border drew them, so the row carries the share and its window, and the cost.
        rowSays(/\d+% \/ 200k/, "the share of the window in the row"),
        { wait: "$0.42" },
        { sleep: 500 },
      ],
      extreme: true,
    },
    "alone-controls": {
      about:
        "a click on the model with no frame installed: pi's own handler, taken from the stock editor, opens the picker over a draft that stays whole",
      setup: checkout,
      start: { ...start, plugins: ["footer"] },
      region: picker,
      steps: [
        { wait: BRANCH },
        { type: DRAFT },
        { click: "Replay (fixture)" },
        { wait: "Model Name:" },
      ],
    },
    "order-frame-first": {
      about:
        "the frame loaded before the row: the same screen, with the readings on the border and out of the row",
      setup: checkout,
      start: { ...start, plugins: ["prompt-frame", "footer"] },
      steps: [...name, { wait: BRANCH }, { wait: /\d+% \/ 200k/ }],
      sizes: [[160, 45]],
    },
    "order-footer-first": {
      about:
        "the row loaded before the frame: the same screen, so load order alone decides nothing",
      test: "steps",
      setup: checkout,
      start: { ...start, plugins: ["footer", "prompt-frame"] },
      steps: [
        ...name,
        { wait: BRANCH },
        { wait: /\d+% \/ 200k/ },
        rowSays(BRANCH, "the row loaded before the frame"),
      ],
    },
    reload: {
      about:
        "after /reload: the row and the frame come back, with the readings where they were and no git call left behind",
      setup: checkout,
      steps: [
        ...name,
        { wait: BRANCH },
        { type: "/reload" },
        { press: "Enter" },
        { wait: BRANCH, timeout: 30_000 },
        { wait: "Replay (fixture)" },
        { sleep: 700 },
      ],
      sizes: [[160, 45]],
    },
    draft: {
      about: "a draft in the prompt with a pasted block: the engine keeps both, the row stays",
      test: "steps",
      setup: checkout,
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { paste: PASTED },
        { wait: /\[paste #1 \+\d+ lines\]/ },
        rowSays(BRANCH, "the row under a draft"),
      ],
    },
    model: {
      about:
        "a click on the model opens pi's own picker over the frame; the draft under it is whole",
      test: "steps",
      setup: checkout,
      region: picker,
      steps: [...name, { type: DRAFT }, { click: "Replay (fixture)" }, { wait: "Model Name:" }],
    },
    "model-closed": {
      about: "Escape closes the picker and the draft is where it was, ready for more",
      test: "steps",
      from: "model",
      region: promptAndRow,
      steps: [
        { press: "Escape" },
        { wait: "Summarise the retry work" },
        { type: " for the release" },
        { wait: `${DRAFT} for the release` },
      ],
    },
    "model-hover": {
      about:
        "the pointer on the model brightens it and the pointer is no focus: the keyboard stays in the prompt",
      test: "steps",
      setup: checkout,
      steps: [...name, litByHover("Replay (fixture)", "the model")],
    },
    "plain-folder": {
      about: "a folder that is no repository: the row keeps its words and draws no branch",
      setup: plain,
      steps: [...name, { wait: "Replay (fixture)" }, { sleep: 700 }],
    },
    dirty: {
      about: "a checkout with a modified and an untracked file: the branch carries its marks",
      test: "steps",
      setup: dirty,
      steps: [...name, { wait: /feature\/frame-extract\*/ }, { wait: "?" }],
    },
    "narrow-branch": {
      about:
        "a branch name too long for 70 columns: the name goes before the checkout's path and the model",
      setup: (ctx) => checkout(ctx, LONG_BRANCH),
      size: [70, 24],
      sizes: [[70, 24]],
      steps: [...name, { wait: "Replay (fixture)" }, { sleep: 700 }],
    },
    "no-owner": {
      about:
        "a click on the branch with no /git plugin installed: the transcript says so and the row stays",
      setup: checkout,
      region: region.full,
      size: [70, 24],
      sizes: [[70, 24]],
      steps: [
        ...name,
        { type: DRAFT },
        { click: BRANCH },
        { wait: "footer: no /git plugin is installed" },
      ],
    },
    "readings-on-border": {
      about:
        "one turn with the frame installed: the readings sit on the border and the row leaves them out, so nothing is drawn twice",
      setup: checkout,
      start: {
        ...both,
        turns: [
          {
            text: "The row is drawn by the footer plugin.",
            usage: { input: 12000, output: 250, cost: 0.4213 },
          },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The row is drawn by the footer plugin." },
        { wait: /\d+% \/ 200k/ },
        { wait: "$0.42" },
        { sleep: 500 },
      ],
      extreme: true,
    },
    "readings-covered": {
      about:
        "a dialog over the editor takes the border with it, so the row carries the share of the window and the cost itself",
      from: "readings-on-border",
      region: picker,
      sizes: [[160, 45]],
      steps: [
        { press: "Ctrl+l" },
        { wait: "Model Name:" },
        // The border is gone, so the row carries the reading — with the window, not a bare share.
        rowSays(/\d+% \/ 200k/, "the reading under the dialog"),
        { wait: "$0.42" },
        { sleep: 500 },
      ],
    },
    "invoked-open": {
      about:
        "a click on the checkout invokes /open as a popover standing under the click, over the draft, and one plugin owning each action",
      setup: withRemote,
      start: companions,
      region: overTheFooter,
      // A dropdown follows a resize, but the click that anchored it was made at one size: the size
      // the steps run at is the size the picture is taken at.
      sizes: [[160, 45]],
      steps: [
        ...name,
        // The branch is the last part of the row to arrive, and it moves the path left: click the
        // checkout only once the row is the one that stays.
        { wait: BRANCH },
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Open folder" },
        { sleep: 700 },
        // Its bottom edge is the row above the footer's, its left edge over the control clicked.
        aboveTheFooter("cwd"),
        logged("invoked.log", () => "open=1 git=1 notes=1"),
      ],
    },
    "invoked-open-narrow": {
      about:
        "the popover at 70 columns: it stands under the click and is kept inside the screen's right edge",
      setup: withRemote,
      start: companions,
      size: [70, 24],
      region: overTheFooter,
      sizes: [[70, 24]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Open folder" },
        { sleep: 700 },
        aboveTheFooter("cwd"),
      ],
    },
    "invoked-open-resized": {
      about:
        "the dropdown stays on the row above the footer through a resize, narrow and back: it is placed again as the screen is, not where it opened, and the column it was clicked at is kept",
      test: "steps",
      setup: withRemote,
      start: companions,
      region: overTheFooter,
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Open folder" },
        { sleep: 700 },
        aboveTheFooter("cwd"),
        { resize: [70, 24] },
        { sleep: 500 },
        aboveTheFooter(),
        { resize: [160, 45] },
        { sleep: 500 },
        aboveTheFooter("cwd"),
      ],
    },
    "invoked-open-multiline": {
      about:
        "a two-line draft under the dropdown: the menu stands on the footer row, over the editor's lower rows, and both lines of the draft stay in sight above it",
      setup: withRemote,
      start: companions,
      region: overTheFooter,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { press: "Ctrl+j" },
        { type: "and the retry policy" },
        { wait: "and the retry policy" },
        { click: "cwd" },
        { wait: "Open folder" },
        { sleep: 700 },
        aboveTheFooter("cwd"),
        // The menu overlays the editor's lower rows; the draft is left of it and whole.
        { wait: DRAFT },
        { wait: "and the retry policy" },
      ],
    },
    "invoked-open-closed": {
      about: "Escape closes the popover and the draft it opened over is whole, ready for more",
      test: "steps",
      from: "invoked-open",
      region: promptAndRow,
      steps: [
        { press: "Escape" },
        { wait: "Open Folder", gone: true },
        { wait: "Open folder", gone: true },
        { type: " for the release" },
        { wait: `${DRAFT} for the release` },
      ],
    },
    "invoked-open-toggle": {
      about:
        "the checkout clicked again while its popover is open closes it, as its Escape does, and the draft is where it was",
      test: "steps",
      from: "invoked-open",
      region: promptAndRow,
      steps: [
        { click: "cwd" },
        { wait: "Open folder", gone: true },
        { type: " for the release" },
        { wait: `${DRAFT} for the release` },
      ],
    },
    "invoked-open-copy": {
      about:
        "a press on the popover's Copy path row copies the path, closes it, and the draft under it is untouched",
      from: "invoked-open",
      region: region.full,
      sizes: [[160, 45]],
      steps: [
        { click: "Copy path" },
        { wait: "Copied the path" },
        logged("copied.log", (s) => s.cwd),
        { wait: "Open folder", gone: true },
        { sleep: 300 },
      ],
    },
    "invoked-open-hover": {
      about:
        "the pointer on a row lights its label and leaves the keyboard where it was: the pointer's row is not the row Enter would press",
      from: "invoked-open",
      region: overTheFooter,
      sizes: [[160, 45]],
      steps: [litByHover(/Copy path/, "Copy path"), { sleep: 200 }],
    },
    "invoked-crowd": {
      about:
        "a folder menu with more apps than the popover holds, long labels and wide characters, every other one missing: the rows keep one label and one note column, and a row that cannot run says why",
      setup: (ctx) => {
        withRemote(ctx);
        crowd(ctx);
      },
      start: companions,
      region: region.box(/Open folder/),
      extreme: true,
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Copy path" },
        { sleep: 700 },
        aboveTheFooter("cwd"),
      ],
    },
    "invoked-crowd-scrolled": {
      about:
        "the same menu in a short terminal: the window follows the arrow keys, keeping the row they are on in sight",
      setup: (ctx) => {
        withRemote(ctx);
        crowd(ctx);
      },
      start: companions,
      size: [70, 20],
      region: region.box(/Open folder/),
      sizes: [[70, 20]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Neovim in the terminal" },
        { sleep: 700 },
        // Past the rows the window holds: it moves on and keeps the pointer's row in sight, which
        // is how a row the window did not show — the last one here — comes into it.
        { press: Array<string>(15).fill("Down") },
        { wait: "Copy path" },
        { sleep: 300 },
      ],
    },
    "invoked-git": {
      about:
        "a click on the branch invokes /git as the same dropdown the checkout gets, standing under the branch's own cell over the draft, its rows the canonical menu's",
      setup: withRemote,
      start: companions,
      region: overTheFooter,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: BRANCH },
        { wait: "Open repository" },
        { wait: "Create pull request" },
        { sleep: 700 },
        // Under the branch's cell, not the checkout's: the press is at the middle of the branch.
        aboveTheFooter(BRANCH),
        logged("invoked.log", () => "open=1 git=1 notes=1"),
      ],
    },
    "invoked-git-narrow": {
      about:
        "the branch's dropdown at 70 columns: still on the branch's cell, clamped inside the screen, with the row that cannot run saying why",
      setup: withRemote,
      start: companions,
      size: [70, 24],
      region: overTheFooter,
      sizes: [[70, 24]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: BRANCH },
        { wait: "Open repository" },
        { wait: "push the branch first" },
        { sleep: 700 },
        aboveTheFooter(BRANCH),
      ],
    },
    "invoked-git-disabled": {
      about:
        "the branch's dropdown by keyboard: the arrows reach the row that cannot run, Enter presses it, and it closes saying why in the transcript while the draft stays",
      test: "steps",
      setup: withRemote,
      start: companions,
      region: region.full,
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: BRANCH },
        { wait: "Open repository" },
        { sleep: 700 },
        // The keyboard starts on the branch's row; one below it is the pull request's, which needs
        // the branch pushed first.
        { press: "Down" },
        { press: "Enter" },
        { wait: /Create pull request: push the branch first/ },
        { wait: DRAFT },
      ],
    },
    "invoked-switch": {
      about:
        "one control at a time: the checkout's menu is replaced by the branch's when the branch is clicked, and back again; a click on the control already open closes it",
      test: "steps",
      setup: withRemote,
      start: companions,
      region: overTheFooter,
      steps: [
        ...name,
        { wait: BRANCH },
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Open folder" },
        { sleep: 700 },
        aboveTheFooter("cwd"),
        // The branch's click swaps the menu rather than stacking a second one.
        { click: BRANCH },
        { wait: "Open repository" },
        { wait: "Open folder", gone: true },
        { sleep: 700 },
        aboveTheFooter(BRANCH),
        { click: "cwd" },
        { wait: "Open folder" },
        { wait: "Open repository", gone: true },
        { sleep: 700 },
        aboveTheFooter("cwd"),
        // And the control whose menu is up closes it, leaving the draft whole.
        { click: "cwd" },
        { wait: "Open folder", gone: true },
        { type: " for the release" },
        { wait: `${DRAFT} for the release` },
        // Open once more, so the picture is the menu the round trip ends on.
        { click: "cwd" },
        { wait: "Open folder" },
        { sleep: 700 },
        aboveTheFooter("cwd"),
      ],
    },
    "typed-open": {
      about:
        "a typed /open keeps the sheet in the middle of the screen, with its Close, while the controls' clicks draw the dropdown",
      setup: withRemote,
      start: companions,
      region: surface,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: "/open" },
        { press: "Enter" },
        { wait: /╭─ Open folder .*Close ×/ },
        { sleep: 700 },
      ],
    },
    "typed-git-sheet": {
      about:
        "a typed /git keeps the sheet with its Close and its caption, the same rows the branch's dropdown carries",
      setup: withRemote,
      start: companions,
      region: surface,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: "/git" },
        { press: "Enter" },
        { wait: /╭─ Git .*Close ×/ },
        { wait: "Create pull request" },
        { sleep: 700 },
      ],
    },
    "invoked-empty": {
      about:
        "the checkout and then the branch pressed with nothing in the prompt: each opens its own dropdown over the row, and closing one leaves the row",
      test: "steps",
      setup: withRemote,
      start: companions,
      region: overTheFooter,
      steps: [
        ...name,
        { click: "cwd" },
        { wait: "Open folder" },
        { press: "Escape" },
        { wait: "Open folder", gone: true },
        { click: BRANCH },
        { wait: "Open repository" },
        { sleep: 500 },
        aboveTheFooter(BRANCH),
      ],
    },
    notes: {
      about: "the notes plugin's own panel over the row, with no second command registered here",
      setup: withRemote,
      start: { ...companions, plugins: ["prompt-frame", "footer", "open", "notes"] },
      region: surface,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { type: "/notes" },
        { press: "Enter" },
        { wait: /Notes/ },
        { sleep: 700 },
        logged("invoked.log", () => "open=1 git=1 notes=1"),
      ],
    },
    "notes-row": {
      about:
        "a click on the checkout opens the folder menu as a popover, whose Notes row runs /notes: the notes plugin's own sidebar over the draft",
      test: "steps",
      setup: withRemote,
      start: { ...companions, plugins: ["prompt-frame", "footer", "open", "notes"] },
      region: surface,
      steps: [
        ...name,
        { type: DRAFT },
        { click: "cwd" },
        { wait: "Open folder" },
        // A press within 600 ms of the rows arriving is ignored, so the click is meant.
        { sleep: 700 },
        { click: "Notes" },
        { wait: /─ Notes ─/ },
        { sleep: 700 },
        logged("invoked.log", () => "open=1 git=1 notes=1"),
      ],
    },
    "notes-row-closed": {
      about: "Escape closes the notes the row opened, and the draft under it is where it was",
      test: "steps",
      from: "notes-row",
      region: promptAndRow,
      steps: [
        { press: "Escape" },
        { wait: /─ Notes ─/, gone: true },
        { type: " for the release" },
        { wait: `${DRAFT} for the release` },
      ],
    },
    "open-plan": {
      about:
        "/open plan, which the personal frame offered before /open owned the name: the checkout's notes, through their own plugin",
      test: "steps",
      setup: withRemote,
      start: { ...companions, plugins: ["prompt-frame", "footer", "open", "notes"] },
      region: surface,
      steps: [
        ...name,
        { type: "/open plan" },
        // Escape closes the argument completion with the text intact; Enter then submits it. A
        // first Enter would take the completion instead, which is not the same prompt twice.
        { press: ["Escape", "Enter"] },
        { wait: /─ Notes ─/ },
        { sleep: 700 },
        logged("invoked.log", () => "open=1 git=1 notes=1"),
      ],
    },
    "open-plan-closed": {
      about:
        "Escape closes the notes /open plan opened, and the prompt is ready for the next thing",
      from: "open-plan",
      region: promptAndRow,
      sizes: [[160, 45]],
      steps: [
        { press: "Escape" },
        { wait: /─ Notes ─/, gone: true },
        { type: DRAFT },
        { wait: DRAFT },
      ],
    },
    cursor: {
      about:
        "the cursor is where it was after a control invoked /open over the draft: the next word lands there",
      test: "steps",
      setup: withRemote,
      start: companions,
      steps: [
        ...name,
        { type: DRAFT },
        { press: ["Home", ...Array<string>(10).fill("Right")] },
        { click: "cwd" },
        { wait: "Open folder" },
        { press: "Escape" },
        { wait: "Open folder", gone: true },
        { type: "ZZ " },
        { wait: "Summarise ZZ the retry work" },
      ],
    },
    cache: {
      about:
        "a provider's cache that stopped holding: the row says so in the alarm colour, beside a session that has cost something",
      setup: checkout,
      start: {
        ...both,
        turns: [
          { text: "First reply.", usage: { input: 0, cacheRead: 3000, cost: 0.01 } },
          { text: "Second reply.", usage: { input: 3000, cacheRead: 0, cost: 0.02 } },
        ],
      },
      steps: [
        ...name,
        { type: "One" },
        { press: "Enter" },
        { wait: "First reply." },
        { type: "Two" },
        { press: "Enter" },
        { wait: "Second reply." },
        { sleep: 500 },
      ],
    },
    status: {
      about:
        "another extension's footer statuses, one carrying a colour and a newline: drawn as plain words, and the first to go when the row is narrow",
      test: "steps",
      setup: checkout,
      start: { ...both, args: ["-e", STAND_IN] },
      steps: [...name, { wait: "build one two 一斉" }, { wait: "lint ok" }],
    },
    "cost-zero": {
      about:
        "a model that charges and a session that has spent nothing: the row says $0.00, which is the reading, not a substitute for a missing one",
      setup: checkout,
      start: {
        ...both,
        turns: [
          { text: "The row is drawn by the footer plugin.", usage: { input: 400, output: 20 } },
        ],
        env: {
          FIXTURE_MODEL: JSON.stringify({
            cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
          }),
        },
      },
      sizes: [[160, 45]],
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The row is drawn by the footer plugin." },
        { wait: "$0.00" },
        { sleep: 500 },
      ],
    },
    "cost-absent": {
      about:
        "a model that charges nothing: the row draws no cost at all, since a zero there would read as a measurement of free",
      test: "steps",
      setup: checkout,
      start: {
        ...both,
        turns: [
          { text: "The row is drawn by the footer plugin.", usage: { input: 400, output: 20 } },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The row is drawn by the footer plugin." },
        absent(/\$\d/, "a session on a model with no price"),
      ],
    },
    routed: {
      about:
        "a router model whose reply came back from a physical provider: the row names both, because the model's own name hides where it went",
      test: "steps",
      setup: withConfig('{"routed": ["auto/replay"]}'),
      start: {
        ...both,
        args: ["--provider", "auto", "--model", "replay", "--models", "auto/replay"],
        env: {
          ...CONFIG_ENV,
          FIXTURE_PROVIDER: "auto",
          FIXTURE_ANSWER_PROVIDER: "fixture",
        },
        turns: [
          { text: "The row is drawn by the footer plugin.", usage: { input: 400, output: 20 } },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The row is drawn by the footer plugin." },
        { wait: /Replay \(fixture\) \(/ },
      ],
    },
    compacting: {
      about:
        "a compaction rewrites the context: the cache reading it had is dropped, since a rate across a rewritten context is not a rate",
      test: "steps",
      setup: checkout,
      region: promptAndRow,
      start: {
        ...both,
        turns: [
          { text: "First reply.", usage: { input: 0, cacheRead: 3000, cost: 0.01 } },
          { text: LONG_REPLY, usage: { input: 3000, cacheRead: 0, cost: 0.02, output: 60000 } },
          // The compaction asks for the turn's prefix and then for the history, one request each.
          { text: "The turn in brief." },
          { text: "The session in brief." },
          { text: "The session in brief, again." },
        ],
      },
      steps: [
        ...name,
        { type: "One" },
        { press: "Enter" },
        { wait: "First reply." },
        { type: "Two" },
        { press: "Enter" },
        { wait: "cache 0%" },
        { type: "/compact" },
        { press: ["Enter", "Enter"] },
        { sleep: 3000 },
        absent("cache ", "a compaction, which resets the cache reading"),
      ],
    },
    detached: {
      about:
        "a detached HEAD: the commit stands in for the branch, with the glyph that says there is none",
      setup: detached,
      // The fixture's commit is made when the run starts, so its hash is the run's, not the screen's.
      mask: [{ pattern: /\uf417 [0-9a-f]{7}/g, with: "\uf417 <sha>" }],
      steps: [...name, { wait: "Replay (fixture)" }, { sleep: 700 }],
    },
    merging: {
      about:
        "a merge stopped on a conflict: the branch, its conflict count and the operation it is in the middle of",
      setup: merging,
      steps: [...name, { wait: /feature\/frame-extract/ }, { wait: /merge/ }, { sleep: 700 }],
    },
    staged: {
      about:
        "a staged change: the branch's mark is the warning colour, quieter than an unstaged one",
      setup: staged,
      steps: [...name, { wait: /feature\/frame-extract\*/ }, { sleep: 700 }],
    },
    "wide-branch": {
      about:
        "a branch whose name is wide characters: the row measures cells, so the name cannot push the line past its width",
      setup: wideBranch,
      steps: [...name, { wait: "Replay (fixture)" }, { sleep: 700 }],
      sizes: [
        [70, 24],
        [160, 45],
      ],
    },
    rebasing: {
      about:
        "a rebase stopped on a conflict: the detached HEAD, the step it is on and the conflict it stopped at",
      setup: rebasing,
      mask: [
        { pattern: /\uf417 [0-9a-f]{7}/g, with: "\uf417 <sha>" },
        { pattern: /\d+\/\d+/g, with: "<step>" },
      ],
      sizes: [[160, 45]],
      steps: [...name, { wait: /rebase/ }, { sleep: 700 }],
    },
    "cherry-picking": {
      about:
        "a cherry-pick stopped on a conflict: the branch, the operation and the conflict count",
      setup: cherryPicking,
      sizes: [[160, 45]],
      steps: [...name, { wait: /cherry-pick/ }, { sleep: 700 }],
    },
    reverting: {
      about: "a revert stopped on a conflict: the branch, the operation and the conflict count",
      setup: reverting,
      sizes: [[160, 45]],
      steps: [...name, { wait: /revert/ }, { sleep: 700 }],
    },
    "unsafe-name": {
      about:
        "a catalogue model name carrying a colour and a bell, long enough that 70 columns squeeze it to its short form: the row draws both as plain words",
      setup: checkout,
      start: {
        ...both,
        env: {
          FIXTURE_MODEL: JSON.stringify({
            name: "MiniMax\u009b2J M2 retry worker fixture model with a long tail\u0007",
          }),
        },
        ready: /fixture model/,
      },
      sizes: [
        [70, 24],
        [160, 45],
      ],
      steps: [...name, { wait: BRANCH }, noControls, { sleep: 300 }],
    },
    "model-change": {
      about:
        "pi's model cycle: the row names the model that is answering now, and its effort with it",
      setup: checkout,
      start: {
        ...both,
        args: ["--models", "fixture/replay,fixture/replay-two"],
        env: {
          FIXTURE_MODELS: JSON.stringify([
            { id: "replay-two", name: "Replay the second", reasoning: true },
          ]),
          FIXTURE_MODEL: JSON.stringify({ reasoning: true }),
        },
      },
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: "Replay (fixture)" },
        { press: "Ctrl+p" },
        { wait: "Replay the second" },
        // The effort chip is pi's thinking cycle: pressing it moves the level it names, and pi
        // says so in the transcript, which is what a person reads back.
        { click: "\uf0e7 medium" },
        { wait: "Thinking level: high" },
        { sleep: 300 },
      ],
    },
    "checkout-change": {
      about:
        "a tool call that moves the checkout to another branch: the row follows it as soon as the command returns",
      test: "steps",
      setup: checkout,
      start: {
        ...both,
        turns: [
          {
            text: "The row is drawn by the footer plugin.",
            toolCall: { name: "bash", arguments: { command: "git checkout -q -b feature/later" } },
          },
          { text: "The branch is feature/later." },
        ],
        env: GIT_ENV,
      },
      steps: [
        ...name,
        { wait: BRANCH },
        { type: "Move the branch" },
        { press: "Enter" },
        { wait: "The branch is feature/later." },
        // The reply names the branch too, so the wait is for the row's own line.
        { wait: /Replay \(fixture\).*feature\/later/ },
      ],
    },
    "typed-git": {
      about:
        "a `!command` typed into the prompt that moves the branch: the row is refreshed when it returns",
      setup: checkout,
      start: { ...both, env: GIT_ENV },
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: BRANCH },
        { type: "!git checkout -q -b feature/typed" },
        { press: "Enter" },
        { wait: "feature/typed" },
      ],
    },
    configured: {
      about:
        "a host's own configuration file: the watched provider's model in the alarm colour, the provider accented, the path as text, and the model's short name when the row is narrow",
      setup: withConfig(
        JSON.stringify({
          roles: { provider: "accent", model: "dim", effort: "warning", path: "dim" },
          watched: ["fixture"],
          routed: ["fixture/replay"],
          names: { replay: "RPL" },
        }),
      ),
      start: {
        ...both,
        // A model name long enough that 70 columns has to shorten it to the configured one.
        env: {
          ...CONFIG_ENV,
          FIXTURE_MODEL: JSON.stringify({ name: "Replay (fixture), long name" }),
        },
      },
      // The configured short name at 70 columns.
      steps: [...name, { wait: /Replay \(fixture\), long name|RPL/ }, { sleep: 500 }],
    },
    "configured-legacy": {
      about:
        "the same file named by `PI_CHROME_CONFIG`, the variable the row was configured with while it was the frame's footer: its roles are applied all the same",
      setup: withConfig(JSON.stringify({ roles: { path: "warning", model: "accent" } })),
      start: { ...both, env: LEGACY_CONFIG_ENV },
      sizes: [[70, 24]],
      steps: [...name, { wait: BRANCH }, { sleep: 700 }],
    },
    "configured-invalid": {
      about:
        "a configuration file that does not parse: the row says what it refused and draws with the neutral values",
      setup: withConfig(JSON.stringify({ roles: { effort: "bright" }, colour: "red" })),
      start: { ...both, env: CONFIG_ENV },
      region: region.full,
      sizes: [[160, 45]],
      steps: [
        ...name,
        { wait: /footer: .*roles\.effort: expected one of/ },
        { wait: /footer: .*colour: unknown setting, ignored/ },
        { sleep: 300 },
      ],
    },
    speed: {
      about:
        "a reply that took long enough to measure, shown while the next one streams: the speed belongs to the reply that finished, so it says nothing once the session is idle",
      test: "steps",
      setup: checkout,
      start: {
        ...both,
        turns: [
          {
            text: "The row is drawn by the footer plugin.",
            usage: { input: 4000, output: 250, cost: 0.02 },
            delayMs: 1200,
          },
          { text: "The second reply.", delayMs: 1500 },
        ],
      },
      steps: [
        ...name,
        { type: "Summarise the retry work" },
        { press: "Enter" },
        { wait: "The row is drawn by the footer plugin." },
        { type: "And the next one" },
        { press: "Enter" },
        { wait: /\d+ t\/s/ },
        // The meter is only there while a reply runs: once the session is idle it is gone.
        { wait: "The second reply." },
        { wait: /\d+ t\/s/, gone: true },
      ],
    },
    "herdr-absent": {
      about:
        "no Herdr, and nothing from it: the row is drawn anyway, since no part of it needs one",
      test: "steps",
      setup: checkout,
      start: { ...both, hide: ["hc"] },
      steps: [...name, { wait: BRANCH }, rowSays(BRANCH, "the row with no Herdr")],
    },
  },
});
